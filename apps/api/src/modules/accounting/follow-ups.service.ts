import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { DunningLevelDto, FollowUpInvoiceDto, FollowUpLogDto, FollowUpPartnerDto } from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { MailService } from '../../common/mail/mail.service';
import { PdfService } from '../../common/pdf/pdf.service';
import { CompanyProfileService } from '../../core/companies/company-profile.service';
import type { AccountingActor } from './accounts.service';
import type { SendFollowUpDto, UpdateDunningLevelDto } from './dto/analytic.dto';

const DAY_MS = 86_400_000;
const letterName = (sequence: number, partner: string) => `Surat-Pengingat-${sequence}-${partner.replace(/[^A-Za-z0-9]+/g, '-').slice(0, 40)}.pdf`;
const idr = (n: number) => `Rp ${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(n)}`;
const idDate = (d: Date) => d.toLocaleDateString('id-ID', { year: 'numeric', month: 'long', day: 'numeric' });

/** Printed and emailed reminders stay Indonesian; placeholders: {{partner}} {{company}} {{amount}} {{invoices}} */
const DEFAULT_LEVELS = [
  {
    sequence: 1,
    name: 'Reminder',
    delayDays: 1,
    subject: 'Pengingat pembayaran faktur jatuh tempo',
    body: 'Yth. {{partner}},\n\nKami mengingatkan bahwa faktur berikut telah melewati jatuh tempo dengan total {{amount}}:\n\n{{invoices}}\n\nBila pembayaran sudah dilakukan, mohon abaikan pesan ini. Terima kasih.\n\nHormat kami,\n{{company}}',
  },
  {
    sequence: 2,
    name: 'Urgent',
    delayDays: 15,
    subject: 'PENTING: Faktur belum dibayar melewati jatuh tempo',
    body: 'Yth. {{partner}},\n\nHingga hari ini kami belum menerima pembayaran atas faktur berikut dengan total {{amount}}:\n\n{{invoices}}\n\nMohon segera lakukan pembayaran atau hubungi kami bila ada kendala.\n\nHormat kami,\n{{company}}',
  },
  {
    sequence: 3,
    name: 'Final Notice',
    delayDays: 30,
    subject: 'PERINGATAN TERAKHIR: Tunggakan pembayaran faktur',
    body: 'Yth. {{partner}},\n\nIni adalah peringatan terakhir. Faktur berikut dengan total {{amount}} masih belum dilunasi:\n\n{{invoices}}\n\nBila tidak ada pembayaran dalam waktu dekat, kami akan menempuh langkah penagihan lebih lanjut.\n\nHormat kami,\n{{company}}',
  },
];

/** Customer payment follow-ups: overdue invoices per customer, three reminder levels, a log of what was sent. */
@Injectable()
export class FollowUpsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
    private readonly pdf: PdfService,
    private readonly companyProfile: CompanyProfileService,
  ) {}

  // ---------------------------------------------------------------
  // LEVELS
  // ---------------------------------------------------------------

  async listLevels(actor: AccountingActor): Promise<DunningLevelDto[]> {
    const count = await this.prisma.dunningLevel.count({ where: { companyId: actor.companyId } });
    if (count === 0) {
      await this.prisma.dunningLevel.createMany({
        data: DEFAULT_LEVELS.map((l) => ({ ...l, tenantId: actor.tenantId, companyId: actor.companyId })),
        skipDuplicates: true,
      });
    }
    const levels = await this.prisma.dunningLevel.findMany({ where: { companyId: actor.companyId }, orderBy: { sequence: 'asc' } });
    return levels.map(toLevelDto);
  }

  async updateLevel(actor: AccountingActor, id: string, dto: UpdateDunningLevelDto): Promise<DunningLevelDto> {
    const levels = await this.listLevels(actor);
    const current = levels.find((l) => l.id === id);
    if (!current) throw new NotFoundException('Follow-up level not found');
    const delay = dto.delayDays ?? current.delayDays;
    // Levels escalate: each one needs a longer delay than the previous
    const before = levels.find((l) => l.sequence === current.sequence - 1);
    const after = levels.find((l) => l.sequence === current.sequence + 1);
    if ((before && delay <= before.delayDays) || (after && delay >= after.delayDays)) {
      throw new BadRequestException('The delay must be longer than the previous level and shorter than the next one');
    }
    const updated = await this.prisma.dunningLevel.update({ where: { id }, data: { ...dto } });
    await this.audit.log({ tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId, action: 'accounting.follow-up-level.updated', entity: 'DunningLevel', entityId: id, payload: { ...dto } });
    return toLevelDto(updated);
  }

  // ---------------------------------------------------------------
  // OVERDUE CUSTOMERS
  // ---------------------------------------------------------------

  async list(actor: AccountingActor, search?: string): Promise<FollowUpPartnerDto[]> {
    const [levels, invoices] = await Promise.all([this.listLevels(actor), this.overdueInvoices(actor)]);
    const active = levels.filter((l) => l.isActive);
    const byPartner = new Map<string, typeof invoices>();
    for (const inv of invoices) byPartner.set(inv.partnerId, [...(byPartner.get(inv.partnerId) ?? []), inv]);

    const partnerIds = Array.from(byPartner.keys());
    const [partners, logs] = await Promise.all([
      this.prisma.contact.findMany({ where: { id: { in: partnerIds } }, select: { id: true, name: true, email: true } }),
      this.prisma.dunningLog.findMany({ where: { companyId: actor.companyId, partnerId: { in: partnerIds } }, orderBy: { sentAt: 'desc' } }),
    ]);
    const partnerOf = new Map(partners.map((p) => [p.id, p]));
    // A customer whose open credit (a payment ahead or over) covers what is overdue is not chased
    const payments = await this.prisma.payment.findMany({
      where: { tenantId: actor.tenantId, companyId: actor.companyId, status: 'POSTED', partnerType: 'CUSTOMER', direction: 'INBOUND', partnerId: { in: partnerIds } },
      select: { partnerId: true, amount: true, allocations: { where: { status: 'ACTIVE' }, select: { amount: true } } },
    });
    const creditOf = new Map<string, number>();
    for (const p of payments) {
      const open = Number(p.amount) - p.allocations.reduce((s, a) => s + Number(a.amount), 0);
      if (open > 0) creditOf.set(p.partnerId, (creditOf.get(p.partnerId) ?? 0) + open);
    }
    const lastOf = new Map<string, (typeof logs)[number]>();
    for (const l of logs) if (!lastOf.has(l.partnerId)) lastOf.set(l.partnerId, l);

    const rows: FollowUpPartnerDto[] = [];
    for (const [partnerId, list] of byPartner) {
      const partner = partnerOf.get(partnerId);
      const name = partner?.name ?? list[0]!.partnerNameSnapshot;
      if (search && !name.toLowerCase().includes(search.toLowerCase())) continue;
      if ((creditOf.get(partnerId) ?? 0) >= list.reduce((s, i) => s + i.amountDue, 0)) continue;
      const oldest = Math.max(...list.map((i) => i.daysOverdue));
      const suggested = [...active].reverse().find((l) => l.delayDays <= oldest) ?? null;
      const last = lastOf.get(partnerId);
      rows.push({
        partnerId,
        partnerName: name,
        email: partner?.email ?? null,
        overdueAmount: list.reduce((s, i) => s + i.amountDue, 0),
        oldestDaysOverdue: oldest,
        invoiceCount: list.length,
        suggestedLevel: suggested ? { id: suggested.id, name: suggested.name, sequence: suggested.sequence } : null,
        lastReminder: last ? { levelName: last.levelName, sentAt: last.sentAt.toISOString() } : null,
        invoices: list.map(({ partnerId: _p, partnerNameSnapshot: _n, ...inv }) => inv).sort((a, b) => b.daysOverdue - a.daysOverdue),
      });
    }
    return rows.sort((a, b) => b.oldestDaysOverdue - a.oldestDaysOverdue);
  }

  // ---------------------------------------------------------------
  // SEND / RECORD A REMINDER
  // ---------------------------------------------------------------

  async send(actor: AccountingActor, partnerId: string, dto: SendFollowUpDto): Promise<FollowUpLogDto> {
    const row = (await this.list(actor)).find((r) => r.partnerId === partnerId);
    if (!row) throw new BadRequestException('This customer has no overdue invoices');

    const levels = await this.listLevels(actor);
    const level = dto.levelId ? levels.find((l) => l.id === dto.levelId) : levels.find((l) => l.id === row.suggestedLevel?.id);
    if (!level) throw new BadRequestException(dto.levelId ? 'Follow-up level not found' : 'No follow-up level applies yet: the oldest invoice is not overdue long enough');
    if (!level.isActive) throw new BadRequestException('This follow-up level is inactive');
    if (!dto.sendAgain) {
      const recent = await this.prisma.dunningLog.findFirst({
        where: { tenantId: actor.tenantId, companyId: actor.companyId, partnerId, levelId: level.id, sentAt: { gte: new Date(Date.now() - 7 * 86_400_000) } },
        orderBy: { sentAt: 'desc' },
        select: { sentAt: true },
      });
      if (recent) {
        throw new BadRequestException(`The "${level.name}" reminder was already sent to this customer on ${recent.sentAt.toISOString().slice(0, 10)}. Wait, choose the next level, or send it again on purpose.`);
      }
    }

    const { fill, letter } = await this.compose(actor, row, level);

    let channel: 'EMAIL' | 'MANUAL' = 'MANUAL';
    if (!dto.recordOnly) {
      if (!row.email) throw new BadRequestException('The customer has no email address. Add one, or record the reminder without sending.');
      await this.mail.sendDocumentEmail(
        { tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId },
        {
          recipientEmail: row.email,
          recipientName: row.partnerName,
          subject: fill(level.subject),
          bodyText: fill(level.body),
          documentType: 'FOLLOW_UP',
          documentId: partnerId,
          documentNumber: `FU-L${level.sequence}`,
          attachment: { buffer: letter, filename: letterName(level.sequence, row.partnerName) },
        },
      );
      channel = 'EMAIL';
    }

    const log = await this.prisma.dunningLog.create({
      data: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        partnerId,
        levelId: level.id,
        levelName: level.name,
        overdueAmount: new Prisma.Decimal(row.overdueAmount),
        invoiceCount: row.invoiceCount,
        invoiceNumbers: row.invoices.map((i) => i.documentNumber).join(', ').slice(0, 2000),
        channel,
        recipientEmail: channel === 'EMAIL' ? row.email : null,
        createdById: actor.userId,
      },
    });
    await this.audit.log({
      tenantId: actor.tenantId,
      companyId: actor.companyId,
      userId: actor.userId,
      action: 'accounting.follow-up.sent',
      entity: 'DunningLog',
      entityId: log.id,
      payload: { partnerId, level: level.name, channel, overdueAmount: row.overdueAmount },
    });
    return toLogDto(log, row.partnerName);
  }

  /** The reminder letter as PDF (Indonesian), for the level given or the one the customer has reached. */
  async letter(actor: AccountingActor, partnerId: string, levelId?: string): Promise<{ buffer: Buffer; filename: string }> {
    const row = (await this.list(actor)).find((r) => r.partnerId === partnerId);
    if (!row) throw new BadRequestException('This customer has no overdue invoices');
    const levels = await this.listLevels(actor);
    const level = levelId ? levels.find((l) => l.id === levelId) : levels.find((l) => l.id === row.suggestedLevel?.id);
    if (!level) throw new BadRequestException(levelId ? 'Follow-up level not found' : 'No follow-up level applies yet');
    const { letter } = await this.compose(actor, row, level);
    return { buffer: letter, filename: letterName(level.sequence, row.partnerName) };
  }

  /** Filled email text and the PDF letter for one customer and level. */
  private async compose(actor: AccountingActor, row: FollowUpPartnerDto, level: DunningLevelDto) {
    const company = await this.companyProfile.documentHeader(actor.tenantId, actor.companyId);
    const invoiceLines = row.invoices.map((i) => `- ${i.documentNumber}, jatuh tempo ${idDate(new Date(i.dueDate))}, sisa ${idr(i.amountDue)}`).join('\n');
    const base = (t: string, invoices: string) =>
      t.replace(/{{partner}}/g, row.partnerName).replace(/{{company}}/g, company.name).replace(/{{amount}}/g, idr(row.overdueAmount)).replace(/{{invoices}}/g, invoices);
    const fill = (t: string) => base(t, invoiceLines);
    const letter = await this.pdf.generateReminderLetterPdf({
      company,
      recipientName: row.partnerName,
      dateLabel: idDate(new Date()),
      levelName: level.name,
      subject: base(level.subject, ''),
      bodyBefore: base(level.body.split('{{invoices}}')[0] ?? '', ''),
      bodyAfter: base(level.body.split('{{invoices}}').slice(1).join(''), ''),
      invoices: row.invoices.map((i) => ({ number: i.documentNumber, dueDate: idDate(new Date(i.dueDate)), daysOverdue: i.daysOverdue, amountDue: i.amountDue })),
      total: row.overdueAmount,
    });
    return { fill, letter };
  }

  async logs(actor: AccountingActor, partnerId?: string): Promise<FollowUpLogDto[]> {
    const rows = await this.prisma.dunningLog.findMany({
      where: { tenantId: actor.tenantId, companyId: actor.companyId, ...(partnerId ? { partnerId } : {}) },
      include: { partner: { select: { name: true } } },
      orderBy: { sentAt: 'desc' },
      take: 200,
    });
    return rows.map((r) => toLogDto(r, r.partner.name));
  }

  // ---------------------------------------------------------------

  /** Posted customer invoices past their due date with an open balance (down-payment invoices included, credit notes excluded). */
  private async overdueInvoices(actor: AccountingActor) {
    const now = new Date();
    const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const invoices = await this.prisma.invoice.findMany({
      where: { tenantId: actor.tenantId, companyId: actor.companyId, documentType: 'CUSTOMER_INVOICE', status: 'POSTED', dueDate: { lt: today } },
      select: { id: true, partnerId: true, partnerNameSnapshot: true, documentNumber: true, dueDate: true, totalAmount: true, amountPaid: true },
    });
    return invoices
      .map((i) => ({
        partnerId: i.partnerId,
        partnerNameSnapshot: i.partnerNameSnapshot,
        id: i.id,
        documentNumber: i.documentNumber ?? '',
        dueDate: i.dueDate!.toISOString(),
        daysOverdue: Math.floor((today.getTime() - i.dueDate!.getTime()) / DAY_MS),
        amountDue: Number(i.totalAmount.sub(i.amountPaid)),
      }))
      .filter((i) => i.amountDue > 0) as Array<FollowUpInvoiceDto & { partnerId: string; partnerNameSnapshot: string }>;
  }
}

function toLevelDto(l: { id: string; sequence: number; name: string; delayDays: number; subject: string; body: string; isActive: boolean }): DunningLevelDto {
  return { id: l.id, sequence: l.sequence, name: l.name, delayDays: l.delayDays, subject: l.subject, body: l.body, isActive: l.isActive };
}

function toLogDto(
  l: { id: string; partnerId: string; levelName: string; overdueAmount: Prisma.Decimal; invoiceCount: number; invoiceNumbers: string; channel: string; recipientEmail: string | null; sentAt: Date },
  partnerName: string,
): FollowUpLogDto {
  return {
    id: l.id,
    partnerId: l.partnerId,
    partnerName,
    levelName: l.levelName,
    overdueAmount: Number(l.overdueAmount),
    invoiceCount: l.invoiceCount,
    invoiceNumbers: l.invoiceNumbers,
    channel: l.channel as 'EMAIL' | 'MANUAL',
    recipientEmail: l.recipientEmail,
    sentAt: l.sentAt.toISOString(),
  };
}
