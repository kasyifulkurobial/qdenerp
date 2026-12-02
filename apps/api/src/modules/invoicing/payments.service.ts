import { jakartaDay } from '../../common/date-range';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { PaginatedResult, PaymentDetailDto, PaymentListItemDto } from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { InvoicingRepository } from './invoicing.repository';
import { LedgerService } from './ledger.service';
import { CONCURRENCY_MESSAGE, InvoicesService, InvoicingActor, TX_OPTIONS } from './invoices.service';
import { DOCUMENT_TYPES, formatIdr, isControlRole, money, sum } from './invoicing.constants';
import { AuditService } from '../../core/audit/audit.service';

/** Phase 11 supports a single company currency (IDR). */
const PAYMENT_CURRENCY = 'IDR';
import { CancelDto, QueryPaymentsDto, RefundPaymentDto, RegisterPaymentDto } from './dto/invoicing.dto';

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
   * Register and post a payment (Odoo Register Payment / Payments > New). It settles the documents it is allocated to, all of one
   * partner. An amount above the allocations leaves the rest open as a credit of the partner (Odoo "Keep open"): it sits on the
   * receivable (or payable) account with the partner, like the unreconciled line of an Odoo payment, and is applied to a document
   * later with `InvoicesService.applyCredit` (an allocation, no entry). A payment without any document is an advance payment.
   */
  async register(actor: InvoicingActor, dto: RegisterPaymentDto): Promise<PaymentDetailDto> {
    const replay = await this.byKey(actor, dto.idempotencyKey);
    if (replay) return replay;

    const allocationInputs = dto.allocations ?? [];
    const ids = allocationInputs.map((a) => a.invoiceId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Each document can be allocated only once per payment');
    if (ids.length === 0 && dto.amount === undefined) throw new BadRequestException('A payment needs documents to allocate to, or an amount');
    if (ids.length === 0 && (!dto.partnerId || !dto.partnerType)) throw new BadRequestException('A payment without documents needs the partner and whether it is a customer or a vendor');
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
        const docs = ids.length > 0 ? await tx.invoice.findMany({ where: { id: { in: ids } } }) : [];
        let partner: { id: string; name: string };
        let meta: { side: 'CUSTOMER' | 'VENDOR'; settlementDirection: 'INBOUND' | 'OUTBOUND' };
        if (docs.length > 0) {
          const first = docs[0]!;
          meta = DOCUMENT_TYPES[first.documentType];
          partner = { id: first.partnerId, name: first.partnerNameSnapshot };
          if (dto.partnerId && dto.partnerId !== first.partnerId) throw new BadRequestException('The documents belong to another partner');
        } else {
          // An advance payment: customers pay us, we pay vendors
          const contact = await tx.contact.findFirst({ where: { id: dto.partnerId!, tenantId: actor.tenantId, companyId: actor.companyId }, select: { id: true, name: true, isCustomer: true, isVendor: true } });
          if (!contact) throw new BadRequestException('Partner not found');
          if (dto.partnerType === 'CUSTOMER' ? !contact.isCustomer : !contact.isVendor) {
            throw new BadRequestException(`${contact.name} is not a ${dto.partnerType === 'CUSTOMER' ? 'customer' : 'vendor'}`);
          }
          meta = { side: dto.partnerType!, settlementDirection: dto.partnerType === 'CUSTOMER' ? 'INBOUND' : 'OUTBOUND' };
          partner = { id: contact.id, name: contact.name };
        }

        const allocations = allocationInputs.map((a) => {
          const doc = docs.find((d) => d.id === a.invoiceId)!;
          const label = doc.documentNumber ?? 'draft';
          if (doc.status !== 'POSTED') throw new BadRequestException(`Document ${label} is not posted or is cancelled`);
          if (doc.partnerId !== partner.id) throw new BadRequestException('All documents in one payment must belong to the same partner');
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
        const allocated = sum(allocations.map((a) => a.amount));
        const total = dto.amount !== undefined ? money(dto.amount) : allocated;
        // Payment difference handling (Odoo): "Keep open" leaves an overpayment as a credit; "Mark as fully paid" posts the
        // difference, short or over, to the difference account so that the documents are paid in full
        const difference = total.sub(allocated);
        const writeOff = dto.differenceHandling === 'WRITE_OFF' && !difference.isZero();
        let writeoffAccountId: string | null = null;
        if (writeOff) {
          if (allocations.length === 0) throw new BadRequestException('A difference can only be written off against documents');
          if (!dto.writeoffAccountId) throw new BadRequestException('Choose the difference account to write the difference off to');
          const account = await tx.financialAccount.findFirst({ where: { id: dto.writeoffAccountId, tenantId: actor.tenantId, companyId: actor.companyId, isActive: true } });
          if (!account) throw new BadRequestException('The difference account was not found or is inactive');
          if (isControlRole(account.role)) throw new BadRequestException('The difference cannot be written off to a receivable or payable account');
          writeoffAccountId = account.id;
        } else if (total.lt(allocated)) {
          throw new BadRequestException(`The amount ${formatIdr(total)} is less than the documents it is allocated to (${formatIdr(allocated)}). Mark the difference as written off, or allocate less.`);
        }
        // "Keep open": what is not allocated stays on the partner as a credit to apply later
        const remainder = writeOff ? new Prisma.Decimal(0) : difference;
        const paymentDate = dto.paymentDate ? new Date(dto.paymentDate) : jakartaDay();
        const direction = meta.settlementDirection;
        const paymentNumber = await this.repo.generateNumber(tx, actor.tenantId, actor.companyId, `PAYMENT_${direction}`, direction === 'INBOUND' ? 'PAY/IN' : 'PAY/OUT', paymentDate);

        const payment = await tx.payment.create({
          data: {
            tenantId: actor.tenantId,
            companyId: actor.companyId,
            paymentNumber,
            direction,
            partnerType: meta.side,
            partnerId: partner.id,
            journalId: journal.id,
            method: dto.method,
            paymentDate,
            amount: total,
            writtenOffAmount: writeOff && difference.gt(0) ? difference : new Prisma.Decimal(0),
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
          reference: `${paymentNumber} · ${partner.name}`,
          paymentId: payment.id,
          createdById: actor.userId,
          lines: [
            { accountId: journal.defaultAccountId, partnerId: partner.id, label: `Pembayaran ${paymentNumber}`, ...(inbound ? { debit: total } : { credit: total }) },
            ...allocations.map((a) => ({
              accountId: partnerAccount.id,
              partnerId: partner.id,
              label: `Pelunasan ${a.doc.documentNumber}`,
              ...(inbound ? { credit: a.amount } : { debit: a.amount }),
            })),
            ...(writeOff && writeoffAccountId
              ? [{
                  accountId: writeoffAccountId,
                  partnerId: partner.id,
                  label: dto.writeoffLabel?.trim() || `Selisih pembayaran ${paymentNumber}`,
                  // Inbound: more cash than the documents is a gain (credit), less is a loss (debit); outbound is the mirror
                  ...((inbound ? difference.gt(0) : difference.lt(0)) ? { credit: difference.abs() } : { debit: difference.abs() }),
                }]
              : []),
            ...(remainder.gt(0)
              ? [{
                  accountId: partnerAccount.id,
                  partnerId: partner.id,
                  label: allocations.length > 0 ? `Kelebihan bayar ${paymentNumber}` : `Uang muka ${paymentNumber}`,
                  ...(inbound ? { credit: remainder } : { debit: remainder }),
                }]
              : []),
          ],
        });
        // The trace is written in the same transaction: money moved, so the record of who moved it cannot be lost to a failed insert
        await this.logIn(tx, actor, 'invoicing.payment.registered', payment.id, {
          paymentNumber,
          amount: total.toFixed(2),
          documents: ids,
          differenceHandling: writeOff ? 'WRITE_OFF' : 'KEEP_OPEN',
          writtenOffAmount: payment.writtenOffAmount.toFixed(2),
          writeoffAccountId,
          unallocatedAmount: remainder.toFixed(2),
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

    return this.get(actor, paymentId);
  }

  /**
   * Give back the open credit of a payment (an advance or an overpayment): an outgoing payment to the customer, an incoming one
   * from the vendor. It takes the amount off the credit of the payment it refunds and posts the cash against the partner's
   * receivable (payable) account, so the credit and the refund cancel each other there.
   */
  async refund(actor: InvoicingActor, sourceId: string, dto: RefundPaymentDto): Promise<PaymentDetailDto> {
    const replay = await this.byKey(actor, dto.idempotencyKey);
    if (replay) return replay;
    await this.ledger.ensureDefaults(actor.tenantId, actor.companyId);

    let paymentId: string;
    try {
      paymentId = await this.prisma.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM mod_invoicing_payments WHERE id = ${sourceId} AND "tenantId" = ${actor.tenantId} AND "companyId" = ${actor.companyId} FOR UPDATE`;
        if (locked.length === 0) throw new NotFoundException('Payment not found');
        const duplicate = await tx.payment.findUnique({ where: { companyId_idempotencyKey: { companyId: actor.companyId, idempotencyKey: dto.idempotencyKey } }, select: { id: true } });
        if (duplicate) return duplicate.id;
        const source = await tx.payment.findUniqueOrThrow({ where: { id: sourceId }, include: { partner: { select: { name: true } } } });
        const normal = (source.partnerType === 'CUSTOMER' && source.direction === 'INBOUND') || (source.partnerType === 'VENDOR' && source.direction === 'OUTBOUND');
        if (source.status !== 'POSTED' || source.refundOfId || !normal) {
          throw new BadRequestException('Only a posted payment received from a customer or made to a vendor holds a credit that can be refunded');
        }
        const [row] = await this.repo.unallocatedPayments(tx, actor.tenantId, actor.companyId, { paymentId: sourceId });
        const available = row?.unallocated ?? new Prisma.Decimal(0);
        if (!available.gt(0)) throw new BadRequestException('This payment has no open credit left to refund');
        const amount = dto.amount !== undefined ? money(dto.amount) : available;
        if (amount.gt(available)) throw new BadRequestException(`The refund ${formatIdr(amount)} exceeds the open credit of ${source.paymentNumber} (${formatIdr(available)})`);

        const journal = await tx.financialJournal.findFirst({
          where: { id: dto.journalId, tenantId: actor.tenantId, companyId: actor.companyId, isActive: true, type: { in: ['CASH', 'BANK'] } },
        });
        if (!journal?.defaultAccountId) throw new BadRequestException('The payment journal must be an active cash or bank journal of this company');
        const paymentDate = dto.paymentDate ? new Date(dto.paymentDate) : jakartaDay();
        // The mirror of the payment: a customer's credit goes back out, a vendor's advance comes back in
        const direction = source.direction === 'INBOUND' ? ('OUTBOUND' as const) : ('INBOUND' as const);
        const paymentNumber = await this.repo.generateNumber(tx, actor.tenantId, actor.companyId, `PAYMENT_${direction}`, direction === 'INBOUND' ? 'PAY/IN' : 'PAY/OUT', paymentDate);
        const payment = await tx.payment.create({
          data: {
            tenantId: actor.tenantId,
            companyId: actor.companyId,
            paymentNumber,
            direction,
            partnerType: source.partnerType,
            partnerId: source.partnerId,
            journalId: journal.id,
            method: dto.method,
            paymentDate,
            amount,
            reference: dto.reference?.trim() || `Pengembalian ${source.paymentNumber}`,
            idempotencyKey: dto.idempotencyKey,
            refundOfId: source.id,
            createdById: actor.userId,
          },
        });
        const partnerAccount = await this.ledger.accountByRole(tx, actor.companyId, source.partnerType === 'CUSTOMER' ? 'RECEIVABLE' : 'PAYABLE');
        const inbound = direction === 'INBOUND';
        await this.ledger.post(tx, {
          tenantId: actor.tenantId,
          companyId: actor.companyId,
          journalId: journal.id,
          sourceKey: `payment:${payment.id}:post`,
          date: paymentDate,
          reference: `${paymentNumber} · ${source.partner.name}`,
          paymentId: payment.id,
          createdById: actor.userId,
          lines: [
            { accountId: journal.defaultAccountId, partnerId: source.partnerId, label: `Pengembalian ${source.paymentNumber}`, ...(inbound ? { debit: amount } : { credit: amount }) },
            { accountId: partnerAccount.id, partnerId: source.partnerId, label: `Pengembalian kredit ${source.paymentNumber}`, ...(inbound ? { credit: amount } : { debit: amount }) },
          ],
        });
        await this.logIn(tx, actor, 'invoicing.payment.refunded', payment.id, { paymentNumber, refundOf: source.paymentNumber, amount: amount.toFixed(2) });
        return payment.id;
      }, TX_OPTIONS);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const existing = await this.byKey(actor, dto.idempotencyKey);
        if (existing) return existing;
      }
      throw err;
    }
    return this.get(actor, paymentId);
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
      // A payment whose credit was given back is cancelled after the refund
      const refunds = await tx.payment.count({ where: { refundOfId: id, status: 'POSTED' } });
      if (refunds > 0) throw new BadRequestException('Part of this payment was refunded. Cancel the refund payments first.');

      // A payment matched with a bank statement line must be unmatched first, or the line would stay reconciled against a reversed entry.
      // The entries are locked first: a match that is being made right now either finishes before this count or waits and sees the reversal.
      await this.ledger.lockEntries(tx, { tenantId: actor.tenantId, companyId: actor.companyId, where: { paymentId: id } });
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
      await this.logIn(tx, actor, 'invoicing.payment.cancelled', id, { paymentNumber: payment.paymentNumber, amount: payment.amount.toFixed(2), reason });
      return payment.paymentNumber;
    }, TX_OPTIONS);

    return this.get(actor, id);
  }

  private async byKey(actor: InvoicingActor, idempotencyKey: string): Promise<PaymentDetailDto | null> {
    const existing = await this.prisma.payment.findUnique({ where: { companyId_idempotencyKey: { companyId: actor.companyId, idempotencyKey } }, select: { id: true } });
    return existing ? this.get(actor, existing.id) : null;
  }

  private async logIn(tx: Prisma.TransactionClient, actor: InvoicingActor, action: string, entityId: string, payload: Record<string, unknown>) {
    await this.audit.logIn(tx, { tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId, action, entity: 'Payment', entityId, payload });
  }
}
