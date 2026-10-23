import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { FinancialAccountDto, FinancialJournalDto, InvoicingOverviewDto, PartnerBalanceRowDto } from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { InvoicingRepository } from './invoicing.repository';
import { LedgerService } from './ledger.service';
import { InvoicingActor } from './invoices.service';
import { ZERO } from './invoicing.constants';
import { CreatePaymentJournalDto, UpdateAccountDto } from './dto/invoicing.dto';

@Injectable()
export class InvoicingReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly repo: InvoicingRepository,
    private readonly ledger: LedgerService,
  ) {}

  async overview(actor: InvoicingActor): Promise<InvoicingOverviewDto> {
    const base = { tenantId: actor.tenantId, companyId: actor.companyId };
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const due = async (documentType: 'CUSTOMER_INVOICE' | 'VENDOR_BILL', overdue: boolean) => {
      const agg = await this.prisma.invoice.aggregate({
        where: { ...base, documentType, status: 'POSTED', paymentState: { not: 'PAID' }, ...(overdue ? { dueDate: { lt: today } } : {}) },
        _sum: { totalAmount: true, amountPaid: true },
      });
      return (agg._sum.totalAmount ?? ZERO).sub(agg._sum.amountPaid ?? ZERO).toFixed(2);
    };
    const count = (documentType: 'CUSTOMER_INVOICE' | 'VENDOR_BILL', where: Prisma.InvoiceWhereInput) =>
      this.prisma.invoice.count({ where: { ...base, documentType, ...where } });

    const [receivableDue, receivableOverdue, payableDue, payableOverdue, draftCustomerInvoices, draftVendorBills, unpaidCustomerInvoices, unpaidVendorBills, recentPayments] =
      await Promise.all([
        due('CUSTOMER_INVOICE', false),
        due('CUSTOMER_INVOICE', true),
        due('VENDOR_BILL', false),
        due('VENDOR_BILL', true),
        count('CUSTOMER_INVOICE', { status: 'DRAFT' }),
        count('VENDOR_BILL', { status: 'DRAFT' }),
        count('CUSTOMER_INVOICE', { status: 'POSTED', paymentState: { not: 'PAID' } }),
        count('VENDOR_BILL', { status: 'POSTED', paymentState: { not: 'PAID' } }),
        this.repo.recentPayments(actor.tenantId, actor.companyId, 8),
      ]);
    return { receivableDue, receivableOverdue, payableDue, payableOverdue, draftCustomerInvoices, draftVendorBills, unpaidCustomerInvoices, unpaidVendorBills, recentPayments };
  }

  /** Outstanding per partner from posted documents (credit notes net against invoices of the same side). */
  async partnerBalances(actor: InvoicingActor, side: 'CUSTOMER' | 'VENDOR'): Promise<PartnerBalanceRowDto[]> {
    const [debitType, creditType] = side === 'CUSTOMER' ? ['CUSTOMER_INVOICE', 'CUSTOMER_CREDIT_NOTE'] : ['VENDOR_BILL', 'VENDOR_CREDIT_NOTE'];
    const rows = await this.prisma.$queryRaw<Array<{ partnerId: string; partnerName: string; documentCount: bigint; amountDue: Prisma.Decimal; overdueAmount: Prisma.Decimal }>>`
      SELECT i."partnerId", c.name AS "partnerName",
        COUNT(*)::bigint AS "documentCount",
        SUM(CASE WHEN i."documentType"::text = ${debitType} THEN i."totalAmount" - i."amountPaid" ELSE -(i."totalAmount" - i."amountPaid") END) AS "amountDue",
        SUM(CASE WHEN i."documentType"::text = ${debitType} AND i."dueDate" < CURRENT_DATE THEN i."totalAmount" - i."amountPaid" ELSE 0 END) AS "overdueAmount"
      FROM mod_invoicing_invoices i
      JOIN mod_contacts c ON c.id = i."partnerId"
      WHERE i."tenantId" = ${actor.tenantId} AND i."companyId" = ${actor.companyId}
        AND i.status = 'POSTED' AND i."documentType"::text IN (${debitType}, ${creditType})
        AND i."totalAmount" <> i."amountPaid"
      GROUP BY i."partnerId", c.name
      ORDER BY "amountDue" DESC`;
    return rows.map((r) => ({
      partnerId: r.partnerId,
      partnerName: r.partnerName,
      side,
      documentCount: Number(r.documentCount),
      amountDue: new Prisma.Decimal(r.amountDue).toFixed(2),
      overdueAmount: new Prisma.Decimal(r.overdueAmount).toFixed(2),
    }));
  }

  // -------------------------------------------------------------
  // CONFIGURATION
  // -------------------------------------------------------------

  async accounts(actor: InvoicingActor): Promise<FinancialAccountDto[]> {
    await this.ledger.ensureDefaults(actor.tenantId, actor.companyId);
    const [accounts, sums] = await Promise.all([
      this.prisma.financialAccount.findMany({ where: { tenantId: actor.tenantId, companyId: actor.companyId }, orderBy: { code: 'asc' } }),
      this.prisma.journalEntryLine.groupBy({ by: ['accountId'], where: { tenantId: actor.tenantId, companyId: actor.companyId }, _sum: { debit: true, credit: true } }),
    ]);
    return accounts.map((a) => {
      const s = sums.find((x) => x.accountId === a.id);
      return {
        id: a.id,
        code: a.code,
        name: a.name,
        type: a.type,
        role: a.role,
        isActive: a.isActive,
        balance: (s?._sum.debit ?? ZERO).sub(s?._sum.credit ?? ZERO).toFixed(2),
      };
    });
  }

  async journals(actor: InvoicingActor): Promise<FinancialJournalDto[]> {
    await this.ledger.ensureDefaults(actor.tenantId, actor.companyId);
    const rows = await this.prisma.financialJournal.findMany({
      where: { tenantId: actor.tenantId, companyId: actor.companyId },
      include: { defaultAccount: { select: { code: true } } },
      orderBy: { code: 'asc' },
    });
    return rows.map((j) => ({
      id: j.id,
      code: j.code,
      name: j.name,
      type: j.type,
      defaultAccountId: j.defaultAccountId,
      defaultAccountCode: j.defaultAccount?.code ?? null,
      isActive: j.isActive,
    }));
  }

  /** Additional cash/bank journal with its own asset account (e.g. a second bank account). */
  async createPaymentJournal(actor: InvoicingActor, dto: CreatePaymentJournalDto): Promise<FinancialJournalDto[]> {
    await this.ledger.ensureDefaults(actor.tenantId, actor.companyId);
    const code = dto.code.toUpperCase();
    try {
      await this.prisma.$transaction(async (tx) => {
        const account = await tx.financialAccount.create({
          data: { tenantId: actor.tenantId, companyId: actor.companyId, code: dto.accountCode, name: dto.name.trim(), type: 'ASSET' },
        });
        await tx.financialJournal.create({
          data: { tenantId: actor.tenantId, companyId: actor.companyId, code, name: dto.name.trim(), type: dto.type, defaultAccountId: account.id },
        });
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException('Kode jurnal atau kode akun sudah digunakan');
      }
      throw err;
    }
    await this.audit.log({ tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId, action: 'invoicing.journal.created', entity: 'FinancialJournal', entityId: code, payload: { ...dto } });
    return this.journals(actor);
  }

  async renameAccount(actor: InvoicingActor, id: string, dto: UpdateAccountDto): Promise<FinancialAccountDto[]> {
    const account = await this.prisma.financialAccount.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId } });
    if (!account) throw new NotFoundException('Akun tidak ditemukan');
    await this.prisma.financialAccount.update({ where: { id }, data: { name: dto.name.trim() } });
    await this.audit.log({ tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId, action: 'invoicing.account.renamed', entity: 'FinancialAccount', entityId: id, payload: { from: account.name, to: dto.name.trim() } });
    return this.accounts(actor);
  }
}
