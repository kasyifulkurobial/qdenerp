import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { PaginatedResult, PaymentDetailDto, PaymentListItemDto } from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { InvoicingRepository } from './invoicing.repository';
import { LedgerService } from './ledger.service';
import { CONCURRENCY_MESSAGE, InvoicesService, InvoicingActor, TX_OPTIONS } from './invoices.service';
import { DOCUMENT_TYPES, formatIdr, money, sum } from './invoicing.constants';
import { AuditService } from '../../core/audit/audit.service';

/** Phase 11 supports a single company currency (IDR). */
const PAYMENT_CURRENCY = 'IDR';
import { CancelDto, QueryPaymentsDto, RegisterPaymentDto } from './dto/invoicing.dto';

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repo: InvoicingRepository,
    private readonly ledger: LedgerService,
    private readonly invoices: InvoicesService,
    private readonly audit: AuditService,
  ) {}

  async get(actor: InvoicingActor, id: string): Promise<PaymentDetailDto> {
    const p = await this.repo.findPayment(this.prisma, actor.tenantId, actor.companyId, id);
    if (!p) throw new NotFoundException('Payment not found');
    return p;
  }

  list(actor: InvoicingActor, q: QueryPaymentsDto): Promise<PaginatedResult<PaymentListItemDto>> {
    return this.repo.findPayments(actor.tenantId, actor.companyId, q);
  }

  /**
   * Register and post a payment against one or more posted documents of one partner.
   * The payment amount always equals its allocations; unallocated advances are out of scope (Phase 11).
   */
  async register(actor: InvoicingActor, dto: RegisterPaymentDto): Promise<PaymentDetailDto> {
    const replay = await this.byKey(actor, dto.idempotencyKey);
    if (replay) return replay;

    const ids = dto.allocations.map((a) => a.invoiceId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Each document can be allocated only once per payment');
    await this.ledger.ensureDefaults(actor.tenantId, actor.companyId);

    let paymentId: string;
    try {
      paymentId = await this.prisma.$transaction(async (tx) => {
        const journal = await tx.financialJournal.findFirst({
          where: { id: dto.journalId, tenantId: actor.tenantId, companyId: actor.companyId, isActive: true, type: { in: ['CASH', 'BANK'] } },
        });
        if (!journal?.defaultAccountId) throw new BadRequestException('The payment journal must be an active cash or bank journal of this company');

        if ((await this.repo.lockInvoices(tx, actor.tenantId, actor.companyId, ids)) !== ids.length) {
          throw new BadRequestException('Document not found or belongs to another company');
        }
        // A concurrent retry with the same key may have committed while this request waited on the lock
        const duplicate = await tx.payment.findUnique({
          where: { companyId_idempotencyKey: { companyId: actor.companyId, idempotencyKey: dto.idempotencyKey } },
          select: { id: true },
        });
        if (duplicate) return duplicate.id;
        const docs = await tx.invoice.findMany({ where: { id: { in: ids } } });
        const first = docs[0]!;
        const meta = DOCUMENT_TYPES[first.documentType];

        const allocations = dto.allocations.map((a) => {
          const doc = docs.find((d) => d.id === a.invoiceId)!;
          const label = doc.documentNumber ?? 'draft';
          if (doc.status !== 'POSTED') throw new BadRequestException(`Document ${label} is not posted or is cancelled`);
          if (doc.partnerId !== first.partnerId) throw new BadRequestException('All documents in one payment must belong to the same partner');
          const docMeta = DOCUMENT_TYPES[doc.documentType];
          if (docMeta.side !== meta.side || docMeta.settlementDirection !== meta.settlementDirection) {
            throw new BadRequestException('Documents with different payment directions cannot be combined in one payment');
          }
          if (doc.currencyCode !== PAYMENT_CURRENCY) throw new BadRequestException('The document currency is not supported for this payment');
          const amount = money(a.amount);
          const due = doc.totalAmount.sub(doc.amountPaid);
          if (amount.gt(due)) {
            throw new BadRequestException(`The allocation ${formatIdr(amount)} exceeds the amount due on ${label} of ${formatIdr(due)}`);
          }
          return { doc, amount };
        });
        const total = sum(allocations.map((a) => a.amount));
        const paymentDate = dto.paymentDate ? new Date(dto.paymentDate) : new Date();
        const direction = meta.settlementDirection;
        const paymentNumber = await this.repo.generateNumber(tx, actor.tenantId, actor.companyId, `PAYMENT_${direction}`, direction === 'INBOUND' ? 'PAY/IN' : 'PAY/OUT', paymentDate);

        const payment = await tx.payment.create({
          data: {
            tenantId: actor.tenantId,
            companyId: actor.companyId,
            paymentNumber,
            direction,
            partnerType: meta.side,
            partnerId: first.partnerId,
            journalId: journal.id,
            method: dto.method,
            paymentDate,
            amount: total,
            reference: dto.reference?.trim() || null,
            idempotencyKey: dto.idempotencyKey,
            createdById: actor.userId,
            allocations: {
              create: allocations.map((a) => ({ tenantId: actor.tenantId, companyId: actor.companyId, invoiceId: a.doc.id, amount: a.amount })),
            },
          },
        });
        for (const a of allocations) await this.invoices.adjustPaid(tx, a.doc.id, a.amount);

        // Inbound: cash/bank up, receivable (or payable refund) down. Outbound is the mirror.
        const partnerAccount = await this.ledger.accountByRole(tx, actor.companyId, meta.side === 'CUSTOMER' ? 'RECEIVABLE' : 'PAYABLE');
        const inbound = direction === 'INBOUND';
        await this.ledger.post(tx, {
          tenantId: actor.tenantId,
          companyId: actor.companyId,
          journalId: journal.id,
          sourceKey: `payment:${payment.id}:post`,
          date: paymentDate,
          reference: `${paymentNumber} · ${first.partnerNameSnapshot}`,
          paymentId: payment.id,
          createdById: actor.userId,
          lines: [
            { accountId: journal.defaultAccountId, partnerId: first.partnerId, label: `Pembayaran ${paymentNumber}`, ...(inbound ? { debit: total } : { credit: total }) },
            ...allocations.map((a) => ({
              accountId: partnerAccount.id,
              partnerId: first.partnerId,
              label: `Pelunasan ${a.doc.documentNumber}`,
              ...(inbound ? { credit: a.amount } : { debit: a.amount }),
            })),
          ],
        });
        return payment.id;
      }, TX_OPTIONS);
    } catch (err) {
      // Same idempotency key submitted concurrently: return the payment that won
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const existing = await this.byKey(actor, dto.idempotencyKey);
        if (existing) return existing;
      }
      throw err;
    }

    const result = await this.get(actor, paymentId);
    await this.log(actor, 'invoicing.payment.registered', paymentId, { paymentNumber: result.paymentNumber, amount: result.amount, documents: ids });
    return result;
  }

  async cancel(actor: InvoicingActor, id: string, dto: CancelDto): Promise<PaymentDetailDto> {
    const reason = dto.reason.trim();
    const paymentNumber = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM mod_invoicing_payments WHERE id = ${id} AND "tenantId" = ${actor.tenantId} AND "companyId" = ${actor.companyId} FOR UPDATE`;
      if (rows.length === 0) throw new NotFoundException('Payment not found');
      const payment = await tx.payment.findUniqueOrThrow({ where: { id }, include: { allocations: { where: { status: 'ACTIVE' } } } });
      if (payment.status !== 'POSTED') throw new ConflictException('The payment is already cancelled');
      if (payment.version !== dto.version) throw new ConflictException(CONCURRENCY_MESSAGE);

      // A payment matched with a bank statement line must be unmatched first, or the line would stay reconciled against a reversed entry
      const matched = await tx.bankReconciliationMatch.count({ where: { status: 'ACTIVE', entryLine: { entry: { paymentId: id } } } });
      if (matched > 0) throw new BadRequestException('This payment is reconciled with a bank statement line. Remove the match first.');
      await this.ledger.assertOriginalsInOpenPeriod(tx, { tenantId: actor.tenantId, companyId: actor.companyId, where: { paymentId: id }, what: 'This payment' });

      const invoiceIds = payment.allocations.map((a) => a.invoiceId);
      await this.repo.lockInvoices(tx, actor.tenantId, actor.companyId, invoiceIds);
      for (const a of payment.allocations) await this.invoices.reverseAllocation(tx, a.id, a.invoiceId, null, a.amount);
      // The documents are due again: posted credit notes that settled nothing while they were paid settle them now
      await this.invoices.reapplyCreditNotes(tx, actor, invoiceIds);
      await this.ledger.reverseEntries(tx, { tenantId: actor.tenantId, companyId: actor.companyId, where: { paymentId: id }, reason, createdById: actor.userId, date: new Date() });

      const res = await tx.payment.updateMany({
        where: { id, version: dto.version, status: 'POSTED' },
        data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: reason, version: { increment: 1 } },
      });
      if (res.count === 0) throw new ConflictException(CONCURRENCY_MESSAGE);
      return payment.paymentNumber;
    }, TX_OPTIONS);

    await this.log(actor, 'invoicing.payment.cancelled', id, { paymentNumber, reason });
    return this.get(actor, id);
  }

  private async byKey(actor: InvoicingActor, idempotencyKey: string): Promise<PaymentDetailDto | null> {
    const existing = await this.prisma.payment.findUnique({ where: { companyId_idempotencyKey: { companyId: actor.companyId, idempotencyKey } }, select: { id: true } });
    return existing ? this.get(actor, existing.id) : null;
  }

  private async log(actor: InvoicingActor, action: string, entityId: string, payload: Record<string, unknown>) {
    await this.audit.log({ tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId, action, entity: 'Payment', entityId, payload });
  }
}
