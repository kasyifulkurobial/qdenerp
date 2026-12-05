import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  TaxPeriodSummaryDto,
  WithholdingCertificateDto,
  WithholdingTaxSummaryRowDto,
} from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService, providedFields } from '../../core/audit/audit.service';
import { ZERO, lineUntaxed, sum } from './invoicing.constants';
import { toWithholdingCertificateDto } from './invoicing.repository';
import type { InvoicingActor } from './invoices.service';
import type { QueryWithholdingCertificatesDto, UpdateWithholdingCertificateDto } from './dto/invoicing.dto';

const TZ = 'Asia/Jakarta';
const localDate = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);

@Injectable()
export class WithholdingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(actor: InvoicingActor, q: QueryWithholdingCertificatesDto): Promise<WithholdingCertificateDto[]> {
    const where: Prisma.WithholdingCertificateWhereInput = {
      tenantId: actor.tenantId,
      companyId: actor.companyId,
      ...(q.direction ? { direction: q.direction } : {}),
      ...(q.taxType ? { taxType: q.taxType } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.reportedPeriod ? { reportedPeriod: q.reportedPeriod } : {}),
      ...(q.from || q.to ? { certificateDate: this.dateFilter(q.from, q.to) } : {}),
      ...(q.search
        ? {
            OR: [
              { certificateNumber: { contains: q.search, mode: 'insensitive' } },
              { partnerNameSnapshot: { contains: q.search, mode: 'insensitive' } },
              { partnerTaxIdSnapshot: { contains: q.search, mode: 'insensitive' } },
              { ntpn: { contains: q.search, mode: 'insensitive' } },
              { invoice: { documentNumber: { contains: q.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const rows = await this.prisma.withholdingCertificate.findMany({
      where,
      include: { invoice: { select: { documentNumber: true, documentType: true } } },
      orderBy: [{ certificateDate: 'desc' }, { createdAt: 'desc' }],
    });

    return rows.map((r) => toWithholdingCertificateDto(r, r.invoice.documentNumber, r.invoice.documentType));
  }

  async update(actor: InvoicingActor, id: string, dto: UpdateWithholdingCertificateDto): Promise<WithholdingCertificateDto> {
    const existing = await this.prisma.withholdingCertificate.findFirst({
      where: { id, tenantId: actor.tenantId, companyId: actor.companyId },
      include: { invoice: { select: { documentNumber: true, documentType: true } } },
    });
    if (!existing) throw new NotFoundException('Withholding certificate (Bukti Potong) not found');
    if (existing.status === 'CANCELLED') {
      throw new BadRequestException('A cancelled withholding certificate cannot be edited');
    }
    // A certificate only moves forward (posted, settled, reported to the tax office): walking a reported one back would lift the guard
    // that keeps its invoice from being cancelled, and clearing its NTPN or settlement date would erase the proof of payment
    const rank: Record<string, number> = { POSTED: 0, SETTLED: 1, REPORTED: 2 };
    if (dto.status && (rank[dto.status] ?? 0) < (rank[existing.status] ?? 0)) {
      throw new BadRequestException(`A ${existing.status.toLowerCase()} withholding certificate cannot go back to ${dto.status.toLowerCase()}`);
    }
    if (existing.status !== 'POSTED' && ((dto.ntpn !== undefined && !dto.ntpn) || (dto.settledAt !== undefined && !dto.settledAt))) {
      throw new BadRequestException('The NTPN and the settlement date of a settled or reported certificate cannot be cleared');
    }
    // A correction certificate (negative, issued by a credit note) takes tax back; nothing is paid to the state on it
    if (existing.taxAmount.lt(0) && (dto.ntpn || dto.status === 'SETTLED' || dto.settledAt)) {
      throw new BadRequestException('A correction certificate has no payment: record the NTPN on the original certificate');
    }

    const ntpn = dto.ntpn !== undefined ? (dto.ntpn ? dto.ntpn.trim().toUpperCase() : null) : existing.ntpn;
    const settledAt =
      dto.settledAt !== undefined
        ? dto.settledAt
          ? new Date(dto.settledAt)
          : null
        : ntpn && !existing.settledAt
          ? new Date()
          : existing.settledAt;

    let status = dto.status ?? existing.status;
    // A client that resends the unchanged status together with a new NTPN also settles the certificate
    if ((dto.status === undefined || dto.status === existing.status) && ntpn && existing.status === 'POSTED') {
      status = 'SETTLED';
    }

    // Written only while the certificate is still in the state the checks above looked at: a cancel of its invoice (or another update)
    // in between would otherwise be overwritten with a status computed from the old copy
    const written = await this.prisma.withholdingCertificate.updateMany({
      where: { id, tenantId: actor.tenantId, companyId: actor.companyId, status: existing.status },
      data: {
        certificateNumber: dto.certificateNumber?.trim(),
        certificateDate: dto.certificateDate ? new Date(dto.certificateDate) : undefined,
        ntpn,
        settledAt,
        reportedPeriod: dto.reportedPeriod !== undefined ? dto.reportedPeriod || null : undefined,
        status,
        notes: dto.notes !== undefined ? dto.notes?.trim() || null : undefined,
      },
    });
    if (written.count === 0) throw new ConflictException('This withholding certificate was changed or cancelled by someone else. Reload and try again');
    const updated = await this.prisma.withholdingCertificate.findFirstOrThrow({
      where: { id, tenantId: actor.tenantId, companyId: actor.companyId },
      include: { invoice: { select: { documentNumber: true, documentType: true } } },
    });

    await this.audit.log({
      tenantId: actor.tenantId,
      companyId: actor.companyId,
      userId: actor.userId,
      action: 'WITHHOLDING_CERTIFICATE_UPDATED',
      entity: 'WithholdingCertificate',
      entityId: id,
      payload: { certificateNumber: updated.certificateNumber, updatedFields: providedFields(dto) },
    });

    return toWithholdingCertificateDto(updated, updated.invoice.documentNumber, updated.invoice.documentType);
  }

  async summary(actor: InvoicingActor, from?: string, to?: string): Promise<TaxPeriodSummaryDto> {
    const range = this.range(from, to);

    const [invoices, certificates] = await Promise.all([
      this.prisma.invoice.findMany({
        where: {
          tenantId: actor.tenantId,
          companyId: actor.companyId,
          status: 'POSTED',
          taxTotal: { gt: 0 },
          invoiceDate: { gte: range.start, lt: range.end },
        },
        select: { documentType: true, taxTotal: true },
      }),
      this.prisma.withholdingCertificate.findMany({
        where: {
          tenantId: actor.tenantId,
          companyId: actor.companyId,
          status: { not: 'CANCELLED' },
          certificateDate: { gte: range.start, lt: range.end },
        },
        orderBy: [{ direction: 'asc' }, { taxType: 'asc' }, { taxObjectCode: 'asc' }],
      }),
    ]);

    let ppnOutput = ZERO;
    let ppnInput = ZERO;
    for (const inv of invoices) {
      if (inv.documentType === 'CUSTOMER_INVOICE') ppnOutput = ppnOutput.add(inv.taxTotal);
      else if (inv.documentType === 'CUSTOMER_CREDIT_NOTE') ppnOutput = ppnOutput.sub(inv.taxTotal);
      else if (inv.documentType === 'VENDOR_BILL') ppnInput = ppnInput.add(inv.taxTotal);
      else if (inv.documentType === 'VENDOR_CREDIT_NOTE') ppnInput = ppnInput.sub(inv.taxTotal);
    }

    const rowMap = new Map<
      string,
      {
        taxType: WithholdingTaxSummaryRowDto['taxType'];
        taxObjectCode: string;
        taxName: string;
        direction: WithholdingTaxSummaryRowDto['direction'];
        certificateCount: number;
        grossAmount: Prisma.Decimal;
        taxAmount: Prisma.Decimal;
        settledAmount: Prisma.Decimal;
        unsettledAmount: Prisma.Decimal;
      }
    >();

    for (const c of certificates) {
      const key = `${c.direction}|${c.taxType}|${c.taxObjectCode}`;
      const isSettled = c.status === 'SETTLED' || c.status === 'REPORTED' || Boolean(c.ntpn);
      const existing = rowMap.get(key);
      if (existing) {
        existing.certificateCount += 1;
        existing.grossAmount = existing.grossAmount.add(c.grossAmount);
        existing.taxAmount = existing.taxAmount.add(c.taxAmount);
        if (isSettled) existing.settledAmount = existing.settledAmount.add(c.taxAmount);
        else existing.unsettledAmount = existing.unsettledAmount.add(c.taxAmount);
      } else {
        rowMap.set(key, {
          taxType: c.taxType,
          taxObjectCode: c.taxObjectCode,
          taxName: c.taxNameSnapshot,
          direction: c.direction,
          certificateCount: 1,
          grossAmount: c.grossAmount,
          taxAmount: c.taxAmount,
          settledAmount: isSettled ? c.taxAmount : ZERO,
          unsettledAmount: isSettled ? ZERO : c.taxAmount,
        });
      }
    }

    // A posted credit note reverses the PPh of the document it credits (its entry does), but the Bukti Potong of that document
    // stays what it was: the period summary takes the credited withholding off, like it does for PPN
    const creditNotes = await this.prisma.invoice.findMany({
      where: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        status: 'POSTED',
        documentType: { in: ['CUSTOMER_CREDIT_NOTE', 'VENDOR_CREDIT_NOTE'] },
        invoiceDate: { gte: range.start, lt: range.end },
        lines: { some: { withholdingTaxAmount: { gt: 0 } } },
        // Credit notes posted since correction certificates exist have their own (negative) certificate, counted above
        withholdingCertificates: { none: {} },
      },
      include: { lines: { where: { withholdingTaxAmount: { gt: 0 } } } },
    });
    let outboundCredited = ZERO;
    let inboundCredited = ZERO;
    for (const cn of creditNotes) {
      const direction = cn.documentType === 'VENDOR_CREDIT_NOTE' ? 'OUTBOUND_VENDOR' : 'INBOUND_CUSTOMER';
      for (const line of cn.lines) {
        if (!line.withholdingTaxType) continue;
        const objectCode = line.withholdingTaxObjectCode ?? '24-104-01';
        const key = `${direction}|${line.withholdingTaxType}|${objectCode}`;
        const row = rowMap.get(key) ?? {
          taxType: line.withholdingTaxType,
          taxObjectCode: objectCode,
          taxName: line.withholdingTaxNameSnapshot ?? line.withholdingTaxType,
          direction,
          certificateCount: 0,
          grossAmount: ZERO,
          taxAmount: ZERO,
          settledAmount: ZERO,
          unsettledAmount: ZERO,
        };
        row.grossAmount = row.grossAmount.sub(lineUntaxed(line));
        row.taxAmount = row.taxAmount.sub(line.withholdingTaxAmount);
        row.unsettledAmount = row.unsettledAmount.sub(line.withholdingTaxAmount);
        rowMap.set(key, row);
        if (direction === 'OUTBOUND_VENDOR') outboundCredited = outboundCredited.add(line.withholdingTaxAmount);
        else inboundCredited = inboundCredited.add(line.withholdingTaxAmount);
      }
    }

    const withholdingRows: WithholdingTaxSummaryRowDto[] = Array.from(rowMap.values()).map((r) => ({
      taxType: r.taxType,
      taxObjectCode: r.taxObjectCode,
      taxName: r.taxName,
      direction: r.direction,
      certificateCount: r.certificateCount,
      grossAmount: r.grossAmount.toFixed(2),
      taxAmount: r.taxAmount.toFixed(2),
      settledAmount: r.settledAmount.toFixed(2),
      unsettledAmount: r.unsettledAmount.toFixed(2),
    }));

    const outboundWithholdingTotal = sum(
      certificates.filter((c) => c.direction === 'OUTBOUND_VENDOR').map((c) => c.taxAmount),
    ).sub(outboundCredited);
    const inboundWithholdingTotal = sum(
      certificates.filter((c) => c.direction === 'INBOUND_CUSTOMER').map((c) => c.taxAmount),
    ).sub(inboundCredited);

    return {
      from: range.from,
      to: range.to,
      ppnOutputTotal: ppnOutput.toFixed(2),
      ppnInputTotal: ppnInput.toFixed(2),
      ppnNetPayable: ppnOutput.sub(ppnInput).toFixed(2),
      withholdingRows,
      outboundWithholdingTotal: outboundWithholdingTotal.toFixed(2),
      inboundWithholdingTotal: inboundWithholdingTotal.toFixed(2),
    };
  }

  private dateFilter(from?: string, to?: string): Prisma.DateTimeFilter {
    const filter: Prisma.DateTimeFilter = {};
    if (from) filter.gte = new Date(`${from}T00:00:00+07:00`);
    if (to) filter.lt = new Date(new Date(`${to}T00:00:00+07:00`).getTime() + 86_400_000);
    return filter;
  }

  private range(from?: string, to?: string) {
    const valid = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : undefined);
    const today = localDate(new Date());
    const f = valid(from) ?? `${today.slice(0, 7)}-01`;
    const t = valid(to) ?? today;
    if (t < f) throw new BadRequestException('The end date cannot be before the start date');
    const start = new Date(`${f}T00:00:00+07:00`);
    const end = new Date(new Date(`${t}T00:00:00+07:00`).getTime() + 86_400_000);
    return { from: f, to: t, start, end };
  }
}

