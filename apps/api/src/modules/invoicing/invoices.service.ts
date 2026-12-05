import { jakartaDay } from '../../common/date-range';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Invoice, InvoiceLine, Prisma, TaxIdType, WithholdingTaxType } from '@prisma/client';
import type { InvoiceDetailDto, InvoiceListItemDto, InvoiceRef, OutstandingCreditDto, PaginatedResult } from '@nusa-erp/core-manifest';
import { computePaymentSchedule } from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { assertOwned } from '../../core/commercial/ownership';
import { pickAddress } from '../../common/contact-address';
import { AuditService } from '../../core/audit/audit.service';
import { InvoicingRepository, invoiceRefSelect, toRef } from './invoicing.repository';
import { LedgerService, PostingLine } from './ledger.service';
import { AccountRole, DOCUMENT_TYPES, ZERO, creditNoteTypeFor, formatIdr, lineUntaxed, money, sum, taxedLineAmounts } from './invoicing.constants';
import { TaxesService, taxRuleOfLine, taxSnapshotOf, withholdingRuleOfLine } from '../../core/taxes/taxes.service';
import { documentTotals } from '../../core/taxes/tax-amounts';
import { ApplyCreditDto, CancelDto, CreateInvoiceDto, InvoiceLineDto, QueryInvoicesDto, UpdateInvoiceDto } from './dto/invoicing.dto';
import { OrderQuantitiesService } from './order-quantities.service';
import { validateDistribution, distributionJson, readDistribution } from '../../core/analytics/analytic-distribution';
import { PostingHooksService } from '../../core/events/posting-hooks.service';

export interface InvoicingActor {
  tenantId: string;
  companyId: string;
  userId: string | null;
}

export type LineCreate = Omit<Prisma.InvoiceLineUncheckedCreateInput, 'invoiceId'>;

export const CONCURRENCY_MESSAGE = 'Concurrency conflict: the document was changed by another user. Reload the data and try again.';
export const TX_OPTIONS = { timeout: 20000, maxWait: 10000 };

export function paymentStateFor(total: Prisma.Decimal, paid: Prisma.Decimal): 'NOT_PAID' | 'PARTIAL' | 'PAID' {
  if (paid.gte(total) && total.gt(0)) return 'PAID';
  return paid.gt(0) ? 'PARTIAL' : 'NOT_PAID';
}

type Amount = Prisma.Decimal | Prisma.DecimalJsLike | string | number;

/** Document totals: untaxed amounts plus line taxes minus withholding taxes (shared with Sales and Purchase). */
export const totalsOf = documentTotals;

@Injectable()
export class InvoicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly repo: InvoicingRepository,
    private readonly ledger: LedgerService,
    private readonly quantities: OrderQuantitiesService,
    private readonly hooks: PostingHooksService,
    private readonly taxes: TaxesService,
  ) {}

  // -------------------------------------------------------------
  // QUERIES
  // -------------------------------------------------------------

  async get(actor: InvoicingActor, id: string): Promise<InvoiceDetailDto> {
    const inv = await this.repo.findDetail(this.prisma, actor.tenantId, actor.companyId, id);
    if (!inv) throw new NotFoundException('Document not found');
    return inv;
  }

  list(actor: InvoicingActor, q: QueryInvoicesDto): Promise<PaginatedResult<InvoiceListItemDto>> {
    return this.repo.findMany(actor.tenantId, actor.companyId, q);
  }

  // -------------------------------------------------------------
  // DRAFTS
  // -------------------------------------------------------------

  async create(actor: InvoicingActor, dto: CreateInvoiceDto): Promise<InvoiceDetailDto> {
    await this.ledger.ensureDefaults(actor.tenantId, actor.companyId);
    const partner = await this.resolvePartner(actor, dto.partnerId, dto.documentType === 'CUSTOMER_INVOICE' ? 'CUSTOMER' : 'VENDOR');
    const vendorReference = dto.documentType === 'VENDOR_BILL' ? dto.vendorReference?.trim() || null : null;
    if (vendorReference) await this.assertUniqueVendorReference(this.prisma, actor, partner.id, vendorReference);
    await assertOwned(this.prisma, actor, { paymentTerm: [dto.paymentTermId] });
    const lines = await this.buildManualLines(actor, dto.lines, DOCUMENT_TYPES[dto.documentType].side);

    let dueDate = dto.dueDate ? new Date(dto.dueDate) : null;
    if (!dueDate && dto.paymentTermId) {
      const term = await this.prisma.paymentTerm.findFirst({
        where: { id: dto.paymentTermId, tenantId: actor.tenantId, companyId: actor.companyId },
        include: { lines: { orderBy: { sequence: 'asc' } } },
      });
      if (term && term.lines.length > 0) {
        const docTotals = totalsOf(lines);
        const schedule = computePaymentSchedule(
          term as any,
          Number(docTotals.totalAmount),
          dto.invoiceDate ? new Date(dto.invoiceDate) : jakartaDay(),
        );
        if (schedule.length > 0) {
          dueDate = new Date(schedule[schedule.length - 1].dueDate);
        }
      }
    }

    const invoiceDay = dto.invoiceDate ? new Date(dto.invoiceDate) : jakartaDay();
    if (dueDate && jakartaDay(dueDate).getTime() < jakartaDay(invoiceDay).getTime()) {
      throw new BadRequestException('The due date cannot be before the invoice date');
    }

    const created = await this.prisma.invoice.create({
      data: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        documentType: dto.documentType,
        ...partnerSnapshot(partner),
        vendorReference,
        paymentTermId: dto.paymentTermId || null,
        invoiceDate: dto.invoiceDate ? new Date(dto.invoiceDate) : jakartaDay(),
        dueDate,
        notes: dto.notes?.trim() || null,
        ...totalsOf(lines),
        createdById: actor.userId,
        lines: { create: lines },
      },
    });
    await this.log(actor, 'invoicing.document.created', created.id, { documentType: dto.documentType, totalAmount: created.totalAmount.toFixed(2) });
    return this.get(actor, created.id);
  }

  async update(actor: InvoicingActor, id: string, dto: UpdateInvoiceDto): Promise<InvoiceDetailDto> {
    const existing = await this.prisma.invoice.findFirst({
      where: { id, tenantId: actor.tenantId, companyId: actor.companyId },
      include: { lines: { orderBy: { sequence: 'asc' } } },
    });
    if (!existing) throw new NotFoundException('Document not found');
    if (existing.status !== 'DRAFT') throw new BadRequestException('A posted document cannot be edited. Use a credit note for corrections.');
    if (existing.version !== dto.version) throw new ConflictException(CONCURRENCY_MESSAGE);

    const meta = DOCUMENT_TYPES[existing.documentType];
    const isLinked = Boolean(existing.salesOrderId || existing.purchaseOrderId || existing.reversedInvoiceId || existing.isDownPayment);

    let partner: InvoicePartner | undefined;
    if (dto.partnerId && dto.partnerId !== existing.partnerId) {
      if (isLinked) throw new BadRequestException('The partner of a document created from an order or an origin invoice cannot be changed');
      partner = await this.resolvePartner(actor, dto.partnerId, meta.side);
    }
    const vendorReference = meta.side === 'VENDOR' && dto.vendorReference !== undefined ? dto.vendorReference?.trim() || null : undefined;
    if (vendorReference) await this.assertUniqueVendorReference(this.prisma, actor, partner?.id ?? existing.partnerId, vendorReference, id);

    let lines: LineCreate[] | undefined;
    if (dto.lines) {
      lines = isLinked ? await this.applyLinkedLineEdits(actor, existing.lines, dto.lines, meta.side) : await this.buildManualLines(actor, dto.lines, meta.side);
    }

    let dueDate = dto.dueDate !== undefined ? (dto.dueDate ? new Date(dto.dueDate) : null) : undefined;
    // The due date follows the payment term from the invoice date: a new term or a new invoice date works it out again
    const invoiceDate = dto.invoiceDate ? new Date(dto.invoiceDate) : existing.invoiceDate;
    const termId = dto.paymentTermId !== undefined ? dto.paymentTermId : existing.paymentTermId;
    const termChanged = Boolean(dto.paymentTermId) && dto.paymentTermId !== existing.paymentTermId;
    if (termChanged) await assertOwned(this.prisma, actor, { paymentTerm: [dto.paymentTermId] });
    const dateChanged = Boolean(dto.invoiceDate) && jakartaDay(invoiceDate).getTime() !== jakartaDay(existing.invoiceDate).getTime();
    if (dueDate === undefined && termId && (termChanged || dateChanged)) {
      const term = await this.prisma.paymentTerm.findFirst({
        where: { id: termId, tenantId: actor.tenantId, companyId: actor.companyId },
        include: { lines: { orderBy: { sequence: 'asc' } } },
      });
      if (term && term.lines.length > 0) {
        const total = lines ? totalsOf(lines).totalAmount : existing.totalAmount;
        const schedule = computePaymentSchedule(term as any, Number(total), invoiceDate);
        if (schedule.length > 0) {
          dueDate = new Date(schedule[schedule.length - 1].dueDate);
        }
      }
    }
    if (dto.invoiceDate || dto.dueDate !== undefined) {
      const finalDue = dueDate !== undefined ? dueDate : existing.dueDate;
      if (finalDue && jakartaDay(finalDue).getTime() < jakartaDay(invoiceDate).getTime()) {
        throw new BadRequestException('The due date cannot be before the invoice date');
      }
    }

    await this.prisma.$transaction(async (tx) => {
      const res = await tx.invoice.updateMany({
        where: { id, companyId: actor.companyId, version: dto.version, status: 'DRAFT' },
        data: {
          ...(partner ? partnerSnapshot(partner) : {}),
          vendorReference,
          paymentTermId: dto.paymentTermId !== undefined ? dto.paymentTermId || null : undefined,
          invoiceDate: dto.invoiceDate ? new Date(dto.invoiceDate) : undefined,
          dueDate,
          notes: dto.notes !== undefined ? dto.notes?.trim() || null : undefined,
          ...(lines ? totalsOf(lines) : {}),
          updatedById: actor.userId,
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw new ConflictException(CONCURRENCY_MESSAGE);
      if (lines) {
        await tx.invoiceLine.deleteMany({ where: { invoiceId: id } });
        await tx.invoiceLine.createMany({ data: lines.map((l) => ({ ...l, invoiceId: id })) });
      }
    }, TX_OPTIONS);

    await this.log(actor, 'invoicing.document.updated', id, {});
    return this.get(actor, id);
  }

  /** Delete a draft: it never reached the ledger, so nothing else refers to it */
  async deleteDraft(actor: InvoicingActor, id: string): Promise<{ id: string; deleted: true }> {
    await this.prisma.$transaction(async (tx) => {
      const inv = await tx.invoice.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId } });
      if (!inv) throw new NotFoundException('Document not found');
      if (inv.status !== 'DRAFT') throw new BadRequestException('Only draft documents can be deleted. Cancel a posted document or issue a credit note instead.');
      const res = await tx.invoice.deleteMany({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId, status: 'DRAFT' } });
      if (res.count === 0) throw new ConflictException(CONCURRENCY_MESSAGE);
      if (!inv.isDownPayment) await this.refreshOrderStatus(tx, inv);
      await this.logIn(tx, actor, 'invoicing.document.deleted', id, { documentType: inv.documentType, partner: inv.partnerNameSnapshot, totalAmount: inv.totalAmount.toFixed(2) });
    }, TX_OPTIONS);
    return { id, deleted: true };
  }

  /**
   * New draft with the same partner, payment term, notes and product lines, dated today. It carries no order, posting,
   * down-payment, vendor reference or e-Faktur link, and its taxes are resolved again with the current tax codes.
   */
  async duplicate(actor: InvoicingActor, id: string): Promise<InvoiceDetailDto> {
    const src = await this.prisma.invoice.findFirst({
      where: { id, tenantId: actor.tenantId, companyId: actor.companyId },
      include: { lines: { orderBy: { sequence: 'asc' } } },
    });
    if (!src) throw new NotFoundException('Document not found');
    if (DOCUMENT_TYPES[src.documentType].isCreditNote) {
      throw new BadRequestException('A credit note belongs to its origin document and cannot be duplicated');
    }
    const lines = src.lines.filter((l) => l.lineKind === 'PRODUCT');
    if (lines.length === 0) throw new BadRequestException('This document has no lines that can be duplicated');
    const created = await this.create(actor, {
      documentType: src.documentType as 'CUSTOMER_INVOICE' | 'VENDOR_BILL',
      partnerId: src.partnerId,
      paymentTermId: src.paymentTermId,
      notes: src.notes,
      lines: lines.map((l) => ({
        productId: l.productId,
        description: l.description ?? (l.productId ? null : l.productNameSnapshot),
        quantity: Number(l.quantity),
        uomId: l.uomId,
        unitPrice: Number(l.unitPrice),
        discountPercent: Number(l.discountPercent),
        taxCodeId: l.taxCodeId,
        withholdingTaxCodeId: l.withholdingTaxCodeId,
        analyticDistribution: readDistribution(l.analyticDistribution),
      })),
    });
    await this.log(actor, 'invoicing.document.duplicated', created.id, { sourceId: id });
    return created;
  }

  /**
   * A cancelled draft goes back to draft. A document that was posted and then cancelled keeps its reversed ledger entries (the
   * posting key is unique), so it cannot be reopened: duplicate it instead. An e-Faktur number or export blocks it too.
   */
  async resetToDraft(actor: InvoicingActor, id: string, version?: number): Promise<InvoiceDetailDto> {
    await this.prisma.$transaction(async (tx) => {
      const head = await tx.invoice.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId }, select: { reversedInvoiceId: true } });
      if (!head) throw new NotFoundException('Document not found');
      await this.repo.lockInvoices(tx, actor.tenantId, actor.companyId, [id, ...(head.reversedInvoiceId ? [head.reversedInvoiceId] : [])]);
      const inv = await tx.invoice.findUniqueOrThrow({ where: { id } });
      if (inv.status !== 'CANCELLED') throw new BadRequestException('Only cancelled documents can be reset to draft');
      if (version !== undefined && inv.version !== version) throw new ConflictException(CONCURRENCY_MESSAGE);
      if (inv.efakturExportedAt || inv.taxInvoiceNumber) {
        throw new BadRequestException('This document already has an e-Faktur tax invoice number or was exported (Coretax) and cannot be reopened. Issue a credit note instead.');
      }
      if (inv.postedAt || inv.documentNumber) {
        throw new BadRequestException('A document that was posted and then cancelled has reversed ledger entries and cannot be reopened. Duplicate it to start a new draft.');
      }
      const res = await tx.invoice.updateMany({
        where: { id, version: inv.version, status: 'CANCELLED' },
        data: { status: 'DRAFT', cancelledAt: null, cancelReason: null, updatedById: actor.userId, version: { increment: 1 } },
      });
      if (res.count === 0) throw new ConflictException(CONCURRENCY_MESSAGE);
      if (!inv.isDownPayment) await this.refreshOrderStatus(tx, inv);
      await this.logIn(tx, actor, 'invoicing.document.reset_to_draft', id, { documentType: inv.documentType });
    }, TX_OPTIONS);
    return this.get(actor, id);
  }

  // -------------------------------------------------------------
  // POSTING
  // -------------------------------------------------------------

  async post(actor: InvoicingActor, id: string, version: number): Promise<InvoiceDetailDto> {
    await this.ledger.ensureDefaults(actor.tenantId, actor.companyId);
    await this.prisma.$transaction(async (tx) => {
      const head = await tx.invoice.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId }, select: { reversedInvoiceId: true } });
      if (!head) throw new NotFoundException('Document not found');
      await this.repo.lockInvoices(tx, actor.tenantId, actor.companyId, [id, ...(head.reversedInvoiceId ? [head.reversedInvoiceId] : [])]);

      const inv = await tx.invoice.findUniqueOrThrow({ where: { id }, include: { lines: { orderBy: { sequence: 'asc' } } } });
      if (inv.status !== 'DRAFT') throw new ConflictException(`The document is already ${inv.status} and cannot be posted again`);
      if (inv.version !== version) throw new ConflictException(CONCURRENCY_MESSAGE);
      const meta = DOCUMENT_TYPES[inv.documentType];
      // A final invoice that a down payment covers in full totals 0: its goods are billed and the whole amount is settled by the deposit
      // (the deposit liability is released against revenue). Any other document has to be worth something.
      const settledByDownPayment = inv.totalAmount.isZero() && !meta.isCreditNote && !inv.isDownPayment && inv.lines.some((l) => l.lineKind === 'DOWN_PAYMENT_DEDUCTION') && inv.lines.some((l) => l.lineKind === 'PRODUCT');
      if (!inv.totalAmount.gt(0) && !settledByDownPayment) throw new BadRequestException('The document total must be greater than 0 to post it');

      const partner = await tx.contact.findFirst({
        where: { id: inv.partnerId, companyId: actor.companyId, isActive: true },
        select: { id: true, taxIdType: true, taxIdNumber: true, nitku: true },
      });
      if (!partner) throw new BadRequestException('The document partner is inactive or not found');
      if (inv.vendorReference) await this.assertUniqueVendorReference(tx, actor, inv.partnerId, inv.vendorReference, inv.id);
      if (!meta.isCreditNote && inv.lines.some((l) => l.taxCodeId)) {
        const company = await tx.company.findUniqueOrThrow({ where: { id: actor.companyId }, select: { isPkp: true } });
        if (!company.isPkp) throw new BadRequestException('The company is no longer a PKP; documents with tax cannot be posted');
      }

      // Re-validate every cross-document rule under lock
      if (inv.salesOrderId || inv.purchaseOrderId) await this.quantities.assertPostable(tx, actor, inv);
      if (meta.isCreditNote) {
        await this.assertCreditNoteWithinOriginal(tx, inv);
        await this.assertCreditNoteLinesWithinOriginal(tx, inv);
      }
      // Optional modules (Accounting three-way matching) may veto a vendor bill inside this transaction
      if (inv.documentType === 'VENDOR_BILL') {
        await this.hooks.run('vendor-bill.before-post', tx, { tenantId: actor.tenantId, companyId: actor.companyId, documentId: inv.id });
      }

      const { entryLines, lineAccounts } = await this.buildEntryLines(tx, actor.companyId, inv);
      const journal = await this.ledger.journalByCode(tx, actor.companyId, meta.journalCode);
      const documentNumber = await this.repo.generateNumber(tx, actor.tenantId, actor.companyId, meta.sequenceType, inv.isDownPayment ? (meta.isCreditNote ? 'RDP' : 'DP') : meta.prefix, inv.invoiceDate);

      await this.ledger.post(tx, {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        journalId: journal.id,
        sourceKey: `invoice:${inv.id}:post`,
        date: inv.invoiceDate,
        reference: `${documentNumber} · ${inv.partnerNameSnapshot}`,
        invoiceId: inv.id,
        createdById: actor.userId,
        lines: entryLines,
      });
      for (const [lineId, accountId] of lineAccounts) {
        await tx.invoiceLine.update({ where: { id: lineId }, data: { accountId } });
      }

      const res = await tx.invoice.updateMany({
        where: { id, version, status: 'DRAFT' },
        data: {
          status: 'POSTED',
          documentNumber,
          postedAt: new Date(),
          ...(settledByDownPayment ? { paymentState: 'PAID' as const } : {}),
          // Tax identity as of posting (the legal moment), frozen afterwards; credit notes keep the original's
          ...(meta.isCreditNote ? {} : taxSnapshot(partner)),
          updatedById: actor.userId,
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw new ConflictException(CONCURRENCY_MESSAGE);

      // Bukti Potong certificates for documents that carry PPh withholding (Phase 18.4a); a credit note issues a correction
      // certificate with negative amounts for what it takes back
      await this.generateWithholdingCertificates(tx, actor, inv, documentNumber, partner);

      let applied = ZERO;
      if (meta.isCreditNote && inv.reversedInvoiceId) applied = await this.applyCreditNote(tx, actor, inv.id, inv.reversedInvoiceId, inv.totalAmount);
      // What is invoiced of the order changed: its invoicing status follows
      if (!inv.isDownPayment) await this.refreshOrderStatus(tx, inv);
      // Posting books the ledger entry: the trace is written in the same transaction
      await this.logIn(tx, actor, 'invoicing.document.posted', id, { documentNumber, totalAmount: inv.totalAmount.toFixed(2), appliedCredit: applied.toFixed(2) });
      return { documentNumber, applied };
    }, TX_OPTIONS);

    return this.get(actor, id);
  }

  async cancel(actor: InvoicingActor, id: string, dto: CancelDto): Promise<InvoiceDetailDto> {
    const reason = dto.reason.trim();
    await this.prisma.$transaction(async (tx) => {
      const head = await tx.invoice.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId }, select: { reversedInvoiceId: true } });
      if (!head) throw new NotFoundException('Document not found');
      await this.repo.lockInvoices(tx, actor.tenantId, actor.companyId, [id, ...(head.reversedInvoiceId ? [head.reversedInvoiceId] : [])]);
      const inv = await tx.invoice.findUniqueOrThrow({ where: { id } });
      if (inv.status === 'CANCELLED') throw new ConflictException('The document is already cancelled');
      if (inv.version !== dto.version) throw new ConflictException(CONCURRENCY_MESSAGE);

      if (inv.status === 'POSTED') {
        // The tax office already has it: a correction goes through a credit note (retur), not through erasing the invoice
        if (inv.documentType === 'CUSTOMER_INVOICE' && (inv.efakturExportedAt || inv.taxInvoiceNumber)) {
          throw new BadRequestException('This invoice already has an e-Faktur tax invoice number or was exported (Coretax). Issue a credit note to correct it instead of cancelling it.');
        }
        const payments = await tx.documentAllocation.count({ where: { invoiceId: id, status: 'ACTIVE', paymentId: { not: null } } });
        if (payments > 0) throw new BadRequestException('The document has active payments. Cancel the payments first.');
        const creditsApplied = await tx.documentAllocation.count({ where: { invoiceId: id, status: 'ACTIVE', creditNoteId: { not: null } } });
        if (creditsApplied > 0) throw new BadRequestException('The document was credited by a credit note. Cancel the credit note first.');
        // A posted credit note that settled nothing yet (the document was paid when it was issued) still belongs to this document
        const creditNotes = await tx.invoice.count({ where: { reversedInvoiceId: id, status: 'POSTED' } });
        if (creditNotes > 0) throw new BadRequestException('The document has credit notes. Cancel the credit notes first.');
        await this.ledger.assertOriginalsInOpenPeriod(tx, { tenantId: actor.tenantId, companyId: actor.companyId, where: { invoiceId: id }, what: 'This document' });
        if (inv.isDownPayment) {
          const deducted = await tx.invoiceLine.count({ where: { downPaymentInvoiceId: id, invoice: { status: { not: 'CANCELLED' } } } });
          if (deducted > 0) throw new BadRequestException('This down payment was already deducted on another invoice. Cancel that invoice first.');
        }
        // A cancelled credit note gives back what it had settled on the original document
        const ownApplications = await tx.documentAllocation.findMany({ where: { creditNoteId: id, status: 'ACTIVE' } });
        for (const a of ownApplications) await this.reverseAllocation(tx, a.id, a.invoiceId, id, a.amount);

        await this.ledger.reverseEntries(tx, {
          tenantId: actor.tenantId,
          companyId: actor.companyId,
          where: { invoiceId: id },
          reason,
          createdById: actor.userId,
          date: new Date(),
        });

        // A certificate that was already settled or reported to the tax office stays: cancel it there first
        const issued = await tx.withholdingCertificate.findFirst({
          where: { invoiceId: id, status: { in: ['SETTLED', 'REPORTED'] } },
          select: { certificateNumber: true, status: true },
        });
        if (issued) {
          throw new BadRequestException(`The withholding certificate ${issued.certificateNumber} is already ${issued.status.toLowerCase()}: it must be cancelled before this document can be`);
        }
        // Cancel any Bukti Potong certificates generated for this invoice/bill
        await tx.withholdingCertificate.updateMany({
          where: { invoiceId: id, status: { not: 'CANCELLED' } },
          data: { status: 'CANCELLED' },
        });
      }

      const res = await tx.invoice.updateMany({
        where: { id, version: dto.version, status: { not: 'CANCELLED' } },
        data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: reason, updatedById: actor.userId, version: { increment: 1 } },
      });
      if (res.count === 0) throw new ConflictException(CONCURRENCY_MESSAGE);
      if (!inv.isDownPayment) await this.refreshOrderStatus(tx, inv);
      // Cancelling a posted document reverses ledger entries: its trace is written in the same transaction
      await this.logIn(tx, actor, 'invoicing.document.cancelled', id, { documentNumber: inv.documentNumber, totalAmount: inv.totalAmount.toFixed(2), wasPosted: inv.status === 'POSTED', reason });
      return inv.documentNumber;
    }, TX_OPTIONS);

    return this.get(actor, id);
  }

  // -------------------------------------------------------------
  // CREDIT NOTES
  // -------------------------------------------------------------

  /** Draft credit note copying the original lines. Idempotent while a draft exists. */
  async createCreditNote(actor: InvoicingActor, originalId: string): Promise<{ invoice: InvoiceRef; created: boolean }> {
    const original = await this.prisma.invoice.findFirst({
      where: { id: originalId, tenantId: actor.tenantId, companyId: actor.companyId },
      include: { lines: { orderBy: { sequence: 'asc' } } },
    });
    if (!original) throw new NotFoundException('Origin document not found');
    if (original.status !== 'POSTED') throw new BadRequestException('A credit note can only be created for a posted document');
    if (DOCUMENT_TYPES[original.documentType].isCreditNote) throw new BadRequestException('A credit note cannot be created from a credit note');

    const draft = await this.prisma.invoice.findFirst({ where: { reversedInvoiceId: originalId, status: 'DRAFT' }, select: invoiceRefSelect });
    if (draft) return { invoice: toRef(draft), created: false };

    const credited = await this.prisma.invoice.aggregate({ where: { reversedInvoiceId: originalId, status: 'POSTED' }, _sum: { totalAmount: true } });
    if ((credited._sum.totalAmount ?? ZERO).gte(original.totalAmount)) {
      throw new BadRequestException('The full amount of this document is already credited');
    }
    if (original.isDownPayment && original.documentType === 'CUSTOMER_INVOICE') {
      const left = original.totalAmount.sub(credited._sum.totalAmount ?? ZERO).sub(await this.quantities.deductedAmount(this.prisma, originalId));
      if (!left.gt(0)) throw new BadRequestException('This down payment was already deducted on a final invoice: credit that invoice instead');
    }

    const lines: LineCreate[] = original.lines.map((l, i) => ({
      tenantId: actor.tenantId,
      companyId: actor.companyId,
      sequence: i + 1,
      lineKind: l.lineKind,
      productId: l.productId,
      productNameSnapshot: l.productNameSnapshot,
      productSkuSnapshot: l.productSkuSnapshot,
      productTypeSnapshot: l.productTypeSnapshot,
      description: l.description,
      quantity: l.quantity,
      uomId: l.uomId,
      uomNameSnapshot: l.uomNameSnapshot,
      unitPrice: l.unitPrice,
      discountPercent: l.discountPercent,
      subtotal: l.subtotal,
      discountAmount: l.discountAmount,
      totalAmount: l.totalAmount,
      salesOrderLineId: l.salesOrderLineId,
      purchaseOrderLineId: l.purchaseOrderLineId,
      downPaymentInvoiceId: l.downPaymentInvoiceId,
      // A credit note reverses the original's tax & withholding exactly as charged (snapshot, not the current code)
      taxCodeId: l.taxCodeId,
      taxNameSnapshot: l.taxNameSnapshot,
      taxRate: l.taxRate,
      taxDppNumerator: l.taxDppNumerator,
      taxDppDenominator: l.taxDppDenominator,
      taxPriceIncluded: l.taxPriceIncluded,
      taxBase: l.taxBase,
      taxAmount: l.taxAmount,
      withholdingTaxCodeId: l.withholdingTaxCodeId,
      withholdingTaxNameSnapshot: l.withholdingTaxNameSnapshot,
      withholdingTaxType: l.withholdingTaxType,
      withholdingTaxObjectCode: l.withholdingTaxObjectCode,
      withholdingTaxRate: l.withholdingTaxRate,
      withholdingTaxAmount: l.withholdingTaxAmount,
      analyticDistribution: l.analyticDistribution ?? Prisma.DbNull,
    }));
    const created = await this.prisma.invoice.create({
      data: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        documentType: creditNoteTypeFor(original.documentType),
        isDownPayment: original.isDownPayment,
        partnerId: original.partnerId,
        partnerNameSnapshot: original.partnerNameSnapshot,
        partnerAddressSnapshot: original.partnerAddressSnapshot,
        partnerTaxIdTypeSnapshot: original.partnerTaxIdTypeSnapshot,
        partnerTaxIdSnapshot: original.partnerTaxIdSnapshot,
        partnerNitkuSnapshot: original.partnerNitkuSnapshot,
        currencyCode: original.currencyCode,
        salesOrderId: original.salesOrderId,
        purchaseOrderId: original.purchaseOrderId,
        reversedInvoiceId: original.id,
        notes: `Koreksi atas ${original.documentNumber}`,
        ...totalsOf(lines),
        createdById: actor.userId,
        lines: { create: lines },
      },
      select: invoiceRefSelect,
    });
    await this.log(actor, 'invoicing.credit_note.created', created.id, { originalId });
    return { invoice: toRef(created), created: true };
  }

  // -------------------------------------------------------------
  // HELPERS
  // -------------------------------------------------------------

  async resolvePartner(actor: InvoicingActor, partnerId: string, side: 'CUSTOMER' | 'VENDOR'): Promise<InvoicePartner> {
    const contact = await this.prisma.contact.findFirst({
      where: { id: partnerId, tenantId: actor.tenantId, companyId: actor.companyId, isActive: true },
      include: { addresses: { orderBy: { isPrimary: 'desc' } } },
    });
    if (!contact) throw new BadRequestException('Partner not found, inactive, or belongs to another company');
    if (side === 'CUSTOMER' && !contact.isCustomer) throw new BadRequestException(`Contact "${contact.name}" is not marked as a customer`);
    if (side === 'VENDOR' && !contact.isVendor) throw new BadRequestException(`Contact "${contact.name}" is not marked as a vendor`);
    // A customer invoice is addressed to the invoice address of the customer (the main one when none is typed as such)
    const a = pickAddress(contact.addresses, side === 'CUSTOMER' ? 'INVOICE' : 'CONTACT');
    return {
      id: contact.id,
      name: contact.name,
      address: a ? [a.street, a.street2, a.city, a.province, a.postalCode].filter(Boolean).join(', ') : null,
      taxIdType: contact.taxIdType,
      taxIdNumber: contact.taxIdNumber,
      nitku: contact.nitku,
    };
  }

  /** Duplicate vendor references are blocked per vendor within the company (cancelled bills excluded). */
  private async assertUniqueVendorReference(db: Prisma.TransactionClient | PrismaService, actor: InvoicingActor, partnerId: string, reference: string, excludeId?: string) {
    const clash = await db.invoice.findFirst({
      where: {
        companyId: actor.companyId,
        partnerId,
        documentType: 'VENDOR_BILL',
        status: { not: 'CANCELLED' },
        vendorReference: { equals: reference, mode: 'insensitive' },
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: { documentNumber: true },
    });
    if (clash) {
      throw new ConflictException(`Vendor bill reference "${reference}" is already used on ${clash.documentNumber ?? 'another draft bill'} for this vendor`);
    }
  }

  /** Tax codes of the lines (SALE for the customer side, PURCHASE for the vendor side), validated once per request. */
  private resolveLineTaxes(actor: InvoicingActor, input: InvoiceLineDto[], side: 'CUSTOMER' | 'VENDOR') {
    const scope = side === 'CUSTOMER' ? 'SALE' : 'PURCHASE';
    const taxIds = input.map((l) => l.taxCodeId).filter((v): v is string => Boolean(v));
    const whtIds = input.map((l) => l.withholdingTaxCodeId).filter((v): v is string => Boolean(v));
    return Promise.all([
      this.taxes.resolveForLines(this.prisma, actor.tenantId, actor.companyId, taxIds, scope),
      this.taxes.resolveWithholdingForLines(this.prisma, actor.tenantId, actor.companyId, whtIds, scope),
    ]);
  }

  private async buildManualLines(actor: InvoicingActor, input: InvoiceLineDto[], side: 'CUSTOMER' | 'VENDOR'): Promise<LineCreate[]> {
    const productIds = input.map((l) => l.productId).filter((v): v is string => Boolean(v));
    const uomIds = input.map((l) => l.uomId).filter((v): v is string => Boolean(v));
    const [[taxCodes, whtCodes], products, uoms] = await Promise.all([
      this.resolveLineTaxes(actor, input, side),
      this.prisma.product.findMany({
        where: { id: { in: productIds }, tenantId: actor.tenantId, companyId: actor.companyId, isActive: true },
        include: { baseUom: true },
      }),
      this.prisma.uom.findMany({ where: { id: { in: uomIds }, tenantId: actor.tenantId, isActive: true } }),
    ]);
    const distributions = await Promise.all(input.map((l) => validateDistribution(this.prisma, actor.tenantId, actor.companyId, l.analyticDistribution)));
    return input.map((l, i) => {
      const product = l.productId ? products.find((p) => p.id === l.productId) : undefined;
      if (l.productId && !product) throw new BadRequestException('Product not found, inactive, or belongs to another company');
      const uom = l.uomId ? uoms.find((u) => u.id === l.uomId) : product?.baseUom;
      if (l.uomId && !uom) throw new BadRequestException('Unit of measure not found or inactive');
      if (product && uom && uom.categoryId !== product.baseUom.categoryId) {
        throw new BadRequestException(`Unit "${uom.name}" does not match the unit category of product "${product.name}"`);
      }
      if (!product && !l.description?.trim()) throw new BadRequestException('A line without a product needs a description');
      const quantity = new Prisma.Decimal(l.quantity);
      const unitPrice = new Prisma.Decimal(l.unitPrice);
      const discountPercent = new Prisma.Decimal(l.discountPercent ?? 0);
      const tax = taxSnapshotOf(
        l.taxCodeId ? taxCodes.get(l.taxCodeId)! : null,
        l.withholdingTaxCodeId ? whtCodes.get(l.withholdingTaxCodeId)! : null,
      );
      return {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        sequence: i + 1,
        lineKind: 'PRODUCT',
        productId: product?.id ?? null,
        productNameSnapshot: product?.name ?? l.description!.trim().slice(0, 255),
        productSkuSnapshot: product?.internalReference ?? null,
        productTypeSnapshot: product?.productType ?? null,
        description: l.description?.trim() || null,
        quantity,
        uomId: uom?.id ?? null,
        uomNameSnapshot: uom?.name ?? null,
        unitPrice,
        discountPercent,
        analyticDistribution: distributionJson(distributions[i]!),
        ...tax,
        ...taxedLineAmounts(quantity, unitPrice, discountPercent, taxRuleOfLine(tax), withholdingRuleOfLine(tax)),
      };
    });
  }

  /**
   * Generated documents keep their product, unit and source links; only quantity, price,
   * discount and description may change. Down-payment deductions are server-controlled.
   */
  private async applyLinkedLineEdits(actor: InvoicingActor, existing: InvoiceLine[], input: InvoiceLineDto[], side: 'CUSTOMER' | 'VENDOR'): Promise<LineCreate[]> {
    if (input.length !== existing.length) {
      throw new BadRequestException('Lines of a document created from an order or an origin invoice cannot be added or removed');
    }
    const scope = side === 'CUSTOMER' ? 'SALE' : 'PURCHASE';
    // An unchanged code keeps the line's snapshot (credit notes reverse the original tax even if the code is archived)
    // Down-payment and deduction lines keep the tax the server set (input ignored)
    const wantedTax = (i: number) => (existing[i]!.lineKind === 'PRODUCT' ? input[i]!.taxCodeId ?? null : existing[i]!.taxCodeId);
    const changedTax = existing.flatMap((l, i) => (wantedTax(i) && wantedTax(i) !== l.taxCodeId ? [wantedTax(i)!] : []));
    const wantedWht = (i: number) =>
      existing[i]!.lineKind === 'PRODUCT'
        ? input[i]!.withholdingTaxCodeId !== undefined
          ? input[i]!.withholdingTaxCodeId
          : existing[i]!.withholdingTaxCodeId
        : existing[i]!.withholdingTaxCodeId;
    const changedWht = existing.flatMap((l, i) => (wantedWht(i) && wantedWht(i) !== l.withholdingTaxCodeId ? [wantedWht(i)!] : []));

    const [taxCodes, whtCodes] = await Promise.all([
      this.taxes.resolveForLines(this.prisma, actor.tenantId, actor.companyId, changedTax, scope),
      this.taxes.resolveWithholdingForLines(this.prisma, actor.tenantId, actor.companyId, changedWht, scope),
    ]);

    // Analytic tags stay editable on generated documents (they never change amounts)
    const distributions = await Promise.all(
      input.map((e, i) =>
        e.analyticDistribution === undefined || existing[i]!.lineKind !== 'PRODUCT'
          ? Promise.resolve(undefined)
          : validateDistribution(this.prisma, actor.tenantId, actor.companyId, e.analyticDistribution),
      ),
    );
    return existing.map((line, i) => {
      const edit = input[i]!;
      const keep = line.lineKind === 'DOWN_PAYMENT_DEDUCTION';
      const quantity = keep ? line.quantity : new Prisma.Decimal(edit.quantity);
      const unitPrice = keep ? line.unitPrice : new Prisma.Decimal(edit.unitPrice);
      const discountPercent = keep ? line.discountPercent : new Prisma.Decimal(edit.discountPercent ?? 0);
      const { id: _id, invoiceId: _inv, accountId: _acc, analyticDistribution: keptDistribution, ...rest } = line;
      const wantT = wantedTax(i);
      const wantW = wantedWht(i);
      const ppnPart = wantT === line.taxCodeId
        ? {
            taxCodeId: line.taxCodeId,
            taxNameSnapshot: line.taxNameSnapshot,
            taxRate: line.taxRate,
            taxDppNumerator: line.taxDppNumerator,
            taxDppDenominator: line.taxDppDenominator,
            taxPriceIncluded: line.taxPriceIncluded,
          }
        : taxSnapshotOf(wantT ? taxCodes.get(wantT)! : null, null);
      const whtPart = wantW === line.withholdingTaxCodeId
        ? {
            withholdingTaxCodeId: line.withholdingTaxCodeId,
            withholdingTaxNameSnapshot: line.withholdingTaxNameSnapshot,
            withholdingTaxType: line.withholdingTaxType,
            withholdingTaxObjectCode: line.withholdingTaxObjectCode,
            withholdingTaxRate: line.withholdingTaxRate,
          }
        : (() => {
            const s = taxSnapshotOf(null, wantW ? whtCodes.get(wantW)! : null);
            return {
              withholdingTaxCodeId: s.withholdingTaxCodeId,
              withholdingTaxNameSnapshot: s.withholdingTaxNameSnapshot,
              withholdingTaxType: s.withholdingTaxType,
              withholdingTaxObjectCode: s.withholdingTaxObjectCode,
              withholdingTaxRate: s.withholdingTaxRate,
            };
          })();
      const tax = { ...ppnPart, ...whtPart };
      return {
        ...rest,
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        description: keep ? line.description : edit.description?.trim() || null,
        analyticDistribution: distributions[i] === undefined ? (keptDistribution ?? Prisma.DbNull) : distributionJson(distributions[i]!),
        quantity,
        unitPrice,
        discountPercent,
        ...tax,
        ...taxedLineAmounts(quantity, unitPrice, discountPercent, taxRuleOfLine(tax), withholdingRuleOfLine(tax)),
      };
    });
  }

  /**
   * Vendor bill lines of goods whose category costs at the STANDARD price with automated valuation: billed amount minus the
   * standard value of the billed quantity (what the receipt was valued at). Positive when the bill is dearer than standard.
   */
  private async standardPriceDifferences(
    tx: Prisma.TransactionClient,
    companyId: string,
    inv: Invoice & { lines: InvoiceLine[] },
    vendorSide: boolean,
    landedProductIds: Set<string>,
  ): Promise<Map<string, Prisma.Decimal>> {
    const result = new Map<string, Prisma.Decimal>();
    if (!vendorSide) return result;
    const goods = inv.lines.filter((l) => l.productId && l.productTypeSnapshot === 'GOODS' && !landedProductIds.has(l.productId));
    if (goods.length === 0) return result;
    const products = await tx.product.findMany({
      where: { id: { in: Array.from(new Set(goods.map((l) => l.productId as string))) }, companyId, category: { costingMethod: 'STANDARD', valuationMode: 'AUTOMATED' } },
      select: { id: true, purchasePrice: true, baseUom: { select: { conversionFactor: true } } },
    });
    if (products.length === 0) return result;
    const byId = new Map(products.map((p) => [p.id, p]));
    const uoms = await tx.uom.findMany({ where: { id: { in: goods.map((l) => l.uomId).filter((v): v is string => Boolean(v)) } }, select: { id: true, conversionFactor: true } });
    const factor = new Map(uoms.map((u) => [u.id, u.conversionFactor]));
    for (const line of goods) {
      const product = byId.get(line.productId as string);
      if (!product) continue;
      const lineFactor = line.uomId ? factor.get(line.uomId) : null;
      const baseQty = lineFactor ? line.quantity.mul(lineFactor).div(product.baseUom.conversionFactor) : line.quantity;
      const standardValue = baseQty.mul(product.purchasePrice ?? 0).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      const diff = lineUntaxed(line).sub(standardValue);
      if (!diff.isZero()) result.set(line.id, diff);
    }
    return result;
  }

  /** Account per line follows docs/phase-11-invoicing-plan.md §4; the partner line carries the net document total. */
  private async buildEntryLines(tx: Prisma.TransactionClient, companyId: string, inv: Invoice & { lines: InvoiceLine[] }) {
    const meta = DOCUMENT_TYPES[inv.documentType];
    // Lines of landed cost products (freight, insurance, duty) wait on 1310 until a landed cost spreads them over receipts
    const landedProductIds = new Set(
      meta.side === 'VENDOR'
        ? (await tx.product.findMany({ where: { id: { in: inv.lines.map((l) => l.productId).filter((v): v is string => Boolean(v)) }, landedCostOk: true }, select: { id: true } })).map((p) => p.id)
        : [],
    );
    const roleFor = (line: InvoiceLine): AccountRole => {
      if (meta.side === 'CUSTOMER') return line.lineKind === 'PRODUCT' ? 'SALES_REVENUE' : 'CUSTOMER_DOWN_PAYMENT';
      if (line.productId && landedProductIds.has(line.productId)) return 'LANDED_COST_CLEARING';
      return line.productTypeSnapshot === 'GOODS' ? 'STOCK_PURCHASE_CLEARING' : 'PURCHASE_EXPENSE';
    };
    const whtRoleFor = (type: WithholdingTaxType): AccountRole => {
      if (meta.side === 'VENDOR') {
        if (type === 'PPH_23') return 'WITHHOLDING_PAYABLE_23';
        if (type === 'PPH_4_2') return 'WITHHOLDING_PAYABLE_4_2';
        if (type === 'PPH_21') return 'WITHHOLDING_PAYABLE_21';
        return 'WITHHOLDING_PAYABLE_22';
      }
      if (type === 'PPH_23') return 'PREPAID_TAX_23';
      if (type === 'PPH_4_2') return 'PREPAID_TAX_4_2';
      if (type === 'PPH_21') {
        throw new BadRequestException('PPh 21 withholding is only supported on vendor bills; it cannot be posted on customer documents');
      }
      return 'PREPAID_TAX_22';
    };
    const whtLabelFor = (type: WithholdingTaxType): string => {
      const prefix = meta.side === 'VENDOR' ? 'Utang' : 'Pajak Dibayar di Muka';
      if (type === 'PPH_23') return `${prefix} PPh Pasal 23`;
      if (type === 'PPH_4_2') return `${prefix} PPh Final Pasal 4(2)`;
      if (type === 'PPH_21') return `${prefix} PPh Pasal 21`;
      return `${prefix} PPh Pasal 22`;
    };

    const accounts = new Map<AccountRole, string>();
    const accountId = async (role: AccountRole) => {
      if (!accounts.has(role)) accounts.set(role, (await this.ledger.accountByRole(tx, companyId, role)).id);
      return accounts.get(role)!;
    };

    // Customer invoices and vendor credit notes credit the line accounts; the mirror types debit them
    const lineOnCredit = (meta.side === 'CUSTOMER') !== meta.isCreditNote;
    const entryLines: PostingLine[] = [];
    const lineAccounts = new Map<string, string>();
    const push = (account: string, label: string, amount: Prisma.Decimal, analyticDistribution?: Record<string, number> | null) => {
      if (amount.isZero()) return;
      const credit = amount.gte(0) === lineOnCredit;
      entryLines.push({
        accountId: account,
        partnerId: inv.partnerId,
        label,
        ...(credit ? { credit: amount.abs() } : { debit: amount.abs() }),
        ...(analyticDistribution ? { analyticDistribution } : {}),
      });
    };
    const priceDiffs = await this.standardPriceDifferences(tx, companyId, inv, meta.side === 'VENDOR', landedProductIds);
    const priceDiffAccount = priceDiffs.size
      ? await tx.financialAccount.findUnique({ where: { companyId_role: { companyId, role: 'PURCHASE_PRICE_DIFFERENCE' } }, select: { id: true, isActive: true } })
      : null;
    for (const line of inv.lines) {
      const id = await accountId(roleFor(line));
      lineAccounts.set(line.id, id);
      // Standard cost (Odoo anglo-saxon price difference): the clearing account takes the goods at the standard price the
      // receipt used and the difference goes to the price difference account, so the clearing nets to zero. Without an
      // active price difference account the bill posts as before (Odoo skips the lines as well).
      const diff = priceDiffAccount?.isActive ? (priceDiffs.get(line.id) ?? null) : null;
      push(id, line.productNameSnapshot, diff ? lineUntaxed(line).sub(diff) : lineUntaxed(line), readDistribution(line.analyticDistribution));
      if (diff) push(priceDiffAccount!.id, `${line.productNameSnapshot} (selisih harga)`, diff, readDistribution(line.analyticDistribution));
    }
    // PPN: output tax on the customer side, creditable input tax on the vendor side
    const taxTotal = sum(inv.lines.map((l) => l.taxAmount));
    if (!taxTotal.isZero()) {
      push(await accountId(meta.side === 'CUSTOMER' ? 'VAT_OUTPUT' : 'VAT_INPUT'), meta.side === 'CUSTOMER' ? 'PPN Keluaran' : 'PPN Masukan', taxTotal);
    }
    // PPh Withholding (Phase 18.4a): sits on the SAME side as the partner receivable/payable (opposite to lineOnCredit),
    // reducing the net receivable/payable while keeping the gross revenue/expense intact.
    const whtByType = new Map<WithholdingTaxType, Prisma.Decimal>();
    for (const line of inv.lines) {
      if (!line.withholdingTaxType || line.withholdingTaxAmount.isZero()) continue;
      whtByType.set(line.withholdingTaxType, (whtByType.get(line.withholdingTaxType) ?? ZERO).add(line.withholdingTaxAmount));
    }
    for (const [type, amount] of whtByType) {
      if (amount.isZero()) continue;
      const acc = await accountId(whtRoleFor(type));
      entryLines.push({
        accountId: acc,
        partnerId: inv.partnerId,
        label: whtLabelFor(type),
        ...(lineOnCredit ? { debit: amount } : { credit: amount }),
      });
    }

    const partnerAccount = await accountId(meta.side === 'CUSTOMER' ? 'RECEIVABLE' : 'PAYABLE');
    entryLines.push({
      accountId: partnerAccount,
      partnerId: inv.partnerId,
      label: `${meta.label} ${inv.partnerNameSnapshot}`,
      ...(lineOnCredit ? { debit: inv.totalAmount } : { credit: inv.totalAmount }),
    });
    return { entryLines, lineAccounts };
  }

  /**
   * Generates Bukti Potong (`WithholdingCertificate`) rows when a regular invoice or bill with PPh withholding is posted.
   * Groups lines by withholding tax code so one Bukti Potong is issued per tax object on the document.
   */
  private async generateWithholdingCertificates(
    tx: Prisma.TransactionClient,
    actor: InvoicingActor,
    inv: Invoice & { lines: InvoiceLine[] },
    documentNumber: string,
    partner: { taxIdType: TaxIdType | null; taxIdNumber: string | null; nitku: string | null },
  ) {
    const groups = new Map<
      string,
      {
        withholdingTaxCodeId: string;
        taxType: WithholdingTaxType;
        taxObjectCode: string;
        taxNameSnapshot: string;
        taxRate: Prisma.Decimal;
        grossAmount: Prisma.Decimal;
        taxAmount: Prisma.Decimal;
      }
    >();

    for (const line of inv.lines) {
      if (!line.withholdingTaxCodeId || !line.withholdingTaxType || line.withholdingTaxAmount.lte(0)) continue;
      const key = `${line.withholdingTaxCodeId ?? ''}|${line.withholdingTaxType}|${line.withholdingTaxObjectCode ?? ''}|${line.withholdingTaxRate.toFixed(2)}`;
      const gross = lineUntaxed(line);
      const existing = groups.get(key);
      if (existing) {
        existing.grossAmount = existing.grossAmount.add(gross);
        existing.taxAmount = existing.taxAmount.add(line.withholdingTaxAmount);
      } else {
        groups.set(key, {
          withholdingTaxCodeId: line.withholdingTaxCodeId,
          taxType: line.withholdingTaxType,
          taxObjectCode: line.withholdingTaxObjectCode ?? '24-104-01',
          taxNameSnapshot: line.withholdingTaxNameSnapshot ?? line.withholdingTaxType,
          taxRate: line.withholdingTaxRate,
          grossAmount: gross,
          taxAmount: line.withholdingTaxAmount,
        });
      }
    }

    if (groups.size === 0) return;
    const isCredit = inv.documentType === 'VENDOR_CREDIT_NOTE' || inv.documentType === 'CUSTOMER_CREDIT_NOTE';
    const direction = inv.documentType === 'VENDOR_BILL' || inv.documentType === 'VENDOR_CREDIT_NOTE' ? 'OUTBOUND_VENDOR' : 'INBOUND_CUSTOMER';
    const reportedPeriod = jakartaDay(inv.invoiceDate).toISOString().slice(0, 7); // YYYY-MM
    const sign = isCredit ? new Prisma.Decimal(-1) : new Prisma.Decimal(1);
    // The certificates of the credited document, by tax code: the correction points at one and keeps its partner identity
    const originals = isCredit && inv.reversedInvoiceId
      ? await tx.withholdingCertificate.findMany({
          where: { invoiceId: inv.reversedInvoiceId, status: { not: 'CANCELLED' }, correctsCertificateId: null },
          orderBy: { createdAt: 'asc' },
        })
      : [];

    for (const g of groups.values()) {
      const certificateNumber = await this.repo.generateNumber(
        tx,
        actor.tenantId,
        actor.companyId,
        'WITHHOLDING_CERTIFICATE',
        isCredit ? 'BUPOT-KOR' : 'BUPOT',
        inv.invoiceDate,
      );
      const original = originals.find((o) => o.withholdingTaxCodeId === g.withholdingTaxCodeId) ?? null;
      await tx.withholdingCertificate.create({
        data: {
          tenantId: actor.tenantId,
          companyId: actor.companyId,
          invoiceId: inv.id,
          invoiceNumberSnapshot: documentNumber,
          direction,
          status: 'POSTED',
          certificateNumber,
          certificateDate: inv.invoiceDate,
          withholdingTaxCodeId: g.withholdingTaxCodeId,
          taxType: g.taxType,
          taxObjectCode: g.taxObjectCode,
          taxNameSnapshot: g.taxNameSnapshot,
          partnerId: inv.partnerId,
          partnerNameSnapshot: inv.partnerNameSnapshot,
          partnerTaxIdTypeSnapshot: original ? original.partnerTaxIdTypeSnapshot : partner.taxIdType,
          partnerTaxIdSnapshot: original ? original.partnerTaxIdSnapshot : partner.taxIdNumber,
          partnerNitkuSnapshot: original ? original.partnerNitkuSnapshot : partner.nitku,
          grossAmount: g.grossAmount.mul(sign),
          taxRate: g.taxRate,
          taxAmount: g.taxAmount.mul(sign),
          correctsCertificateId: original?.id ?? null,
          reportedPeriod,
          createdById: actor.userId,
        },
      });
    }
  }

  /**
   * The order whose billing status a document affects (its own, or the one of the invoice a credit note credits) follows it:
   * the invoicing status of a sales order, the billing and receipt status of a purchase order.
   */
  private async refreshOrderStatus(
    tx: Prisma.TransactionClient,
    inv: { salesOrderId: string | null; purchaseOrderId: string | null; reversedInvoiceId: string | null },
  ): Promise<void> {
    let { salesOrderId, purchaseOrderId } = inv;
    if (!salesOrderId && !purchaseOrderId && inv.reversedInvoiceId) {
      const credited = await tx.invoice.findUnique({ where: { id: inv.reversedInvoiceId }, select: { salesOrderId: true, purchaseOrderId: true } });
      salesOrderId = credited?.salesOrderId ?? null;
      purchaseOrderId = credited?.purchaseOrderId ?? null;
    }
    if (salesOrderId) await this.quantities.refreshSalesInvoiceStatus(tx, salesOrderId);
    if (purchaseOrderId) await this.quantities.refreshPurchaseStatus(tx, purchaseOrderId);
  }

  private async assertCreditNoteWithinOriginal(tx: Prisma.TransactionClient, cn: Invoice) {
    if (!cn.reversedInvoiceId) return;
    const original = await tx.invoice.findUniqueOrThrow({ where: { id: cn.reversedInvoiceId } });
    if (original.status !== 'POSTED') throw new BadRequestException('The origin document of the credit note is no longer POSTED');
    const credited = await tx.invoice.aggregate({ where: { reversedInvoiceId: original.id, status: 'POSTED' }, _sum: { totalAmount: true } });
    let remaining = original.totalAmount.sub(credited._sum.totalAmount ?? ZERO);
    // What a final invoice already deducted of a down payment was given back through that invoice: crediting it as well would return
    // the same money twice (the deposit liability would end as a debit). Credit-first-then-deduct is capped in order-quantities.
    if (original.isDownPayment && original.documentType === 'CUSTOMER_INVOICE') {
      remaining = remaining.sub(await this.quantities.deductedAmount(tx, original.id));
      if (cn.totalAmount.gt(remaining)) {
        throw new BadRequestException(`The credit note amount ${formatIdr(cn.totalAmount)} exceeds what is left of this down payment (${formatIdr(Prisma.Decimal.max(ZERO, remaining))}): the rest was already deducted on a final invoice`);
      }
    }
    if (cn.totalAmount.gt(remaining)) {
      throw new BadRequestException(`The credit note amount ${formatIdr(cn.totalAmount)} exceeds the remaining creditable amount ${formatIdr(remaining)}`);
    }
  }

  /**
   * A credit note gives back what the original charged: each product line may credit at most the quantity of the original line that
   * earlier posted credit notes did not already credit, and keeps the tax the original charged. Only the total was capped before, so
   * a line of 100000 at a price of 0.01 passed and, counted per order line, made more invoiceable than was ever ordered.
   */
  private async assertCreditNoteLinesWithinOriginal(tx: Prisma.TransactionClient, cn: Invoice & { lines: InvoiceLine[] }) {
    if (!cn.reversedInvoiceId) return;
    const original = await tx.invoice.findUniqueOrThrow({ where: { id: cn.reversedInvoiceId }, include: { lines: { orderBy: { sequence: 'asc' } } } });
    const earlier = await tx.invoice.findMany({ where: { reversedInvoiceId: original.id, status: 'POSTED', id: { not: cn.id } }, include: { lines: { orderBy: { sequence: 'asc' } } } });
    const mine = [...cn.lines].sort((a, b) => a.sequence - b.sequence);
    if (mine.length !== original.lines.length) throw new BadRequestException('The lines of a credit note have to match the lines of its origin document');
    // The deduction of a down payment is a fixed amount on the invoice and is copied whole onto the credit note: a partial credit note
    // would hand the whole deduction back for part of the goods (and a second one would hand it back again). So an invoice that
    // deducted a down payment is credited in full, once.
    if (original.lines.some((l) => l.lineKind === 'DOWN_PAYMENT_DEDUCTION')) {
      const partial = mine.some((line, i) => line.lineKind === 'PRODUCT' && !line.quantity.eq(original.lines[i]!.quantity));
      if (partial || earlier.length > 0) {
        throw new BadRequestException('An invoice that deducted a down payment can only be credited in full: all quantities as invoiced, in one credit note');
      }
    }
    mine.forEach((line, i) => {
      const origin = original.lines[i]!;
      if (line.lineKind !== 'PRODUCT') return;
      const credited = earlier.reduce((sum, other) => sum.add(other.lines.find((l) => l.sequence === origin.sequence)?.quantity ?? ZERO), ZERO);
      const room = origin.quantity.sub(credited);
      if (line.quantity.gt(room)) {
        throw new BadRequestException(`Line ${i + 1} of the credit note credits ${line.quantity.toString()} but only ${room.toString()} of the ${origin.quantity.toString()} charged on the origin document is left to credit`);
      }
      // The price after discount may only come down: a higher net unit price would credit more tax and revenue on this line than the
      // origin charged on it, which the quantity and the total cap alone do not catch (value moved from an untaxed to a taxed line)
      const net = (l: InvoiceLine) => l.unitPrice.mul(new Prisma.Decimal(100).sub(l.discountPercent)).div(100);
      if (net(line).gt(net(origin))) {
        throw new BadRequestException(`Line ${i + 1} of the credit note cannot credit a higher price after discount than the origin document line charged`);
      }
      if ((line.taxCodeId ?? null) !== (origin.taxCodeId ?? null) || (line.withholdingTaxCodeId ?? null) !== (origin.withholdingTaxCodeId ?? null)) {
        throw new BadRequestException(`Line ${i + 1} of the credit note has to keep the tax and withholding of the origin document line`);
      }
    });
  }

  /** Settle as much of the original document as the credit note covers. Both rows are already locked. */
  private async applyCreditNote(tx: Prisma.TransactionClient, actor: InvoicingActor, creditNoteId: string, originalId: string, creditTotal: Prisma.Decimal) {
    const original = await tx.invoice.findUniqueOrThrow({ where: { id: originalId } });
    const due = original.totalAmount.sub(original.amountPaid);
    const applied = money(Prisma.Decimal.min(due, creditTotal));
    if (!applied.gt(0)) return ZERO;
    await tx.documentAllocation.create({
      data: { tenantId: actor.tenantId, companyId: actor.companyId, invoiceId: originalId, creditNoteId, amount: applied },
    });
    await this.adjustPaid(tx, originalId, applied);
    await this.adjustPaid(tx, creditNoteId, applied);
    return applied;
  }

  /**
   * A credit note posted while its document was fully paid settled nothing. When a payment is cancelled the document is due
   * again, so the posted credit notes that still have an unapplied balance settle it now (oldest first). Rows are locked.
   */
  async reapplyCreditNotes(tx: Prisma.TransactionClient, actor: InvoicingActor, invoiceIds: string[]): Promise<void> {
    for (const invoiceId of Array.from(new Set(invoiceIds))) {
      const creditNotes = await tx.invoice.findMany({
        where: { reversedInvoiceId: invoiceId, status: 'POSTED', tenantId: actor.tenantId, companyId: actor.companyId },
        orderBy: { postedAt: 'asc' },
        select: { id: true, totalAmount: true, amountPaid: true },
      });
      for (const cn of creditNotes) {
        const unapplied = cn.totalAmount.sub(cn.amountPaid);
        if (!unapplied.gt(0)) continue;
        await this.repo.lockInvoices(tx, actor.tenantId, actor.companyId, [cn.id]);
        await this.applyCreditNote(tx, actor, cn.id, invoiceId, unapplied);
      }
    }
  }

  // -------------------------------------------------------------
  // OUTSTANDING CREDITS (Odoo: the "Outstanding credits/debits" widget of an invoice)
  // -------------------------------------------------------------

  /**
   * What can still be applied to a posted invoice or bill that is not fully paid: the payments of the same partner that hold an
   * amount no document uses (advances, overpayments) and the posted credit notes with a balance left. Any of them can be applied
   * to any open document of the partner, not only to the one it came from.
   */
  async outstandingCredits(actor: InvoicingActor, invoiceId: string): Promise<OutstandingCreditDto[]> {
    const inv = await this.prisma.invoice.findFirst({
      where: { id: invoiceId, tenantId: actor.tenantId, companyId: actor.companyId },
      select: { documentType: true, status: true, partnerId: true, totalAmount: true, amountPaid: true, isDownPayment: true },
    });
    if (!inv) throw new NotFoundException('Document not found');
    const meta = DOCUMENT_TYPES[inv.documentType];
    if (meta.isCreditNote || inv.status !== 'POSTED' || !inv.totalAmount.sub(inv.amountPaid).gt(0)) return [];

    const payments = await this.repo.unallocatedPayments(this.prisma, actor.tenantId, actor.companyId, {
      partnerId: inv.partnerId,
      partnerType: meta.side,
      direction: meta.settlementDirection,
    });
    const creditNotes = await this.prisma.invoice.findMany({
      where: { tenantId: actor.tenantId, companyId: actor.companyId, partnerId: inv.partnerId, documentType: creditNoteTypeFor(inv.documentType), status: 'POSTED', isDownPayment: false },
      orderBy: { postedAt: 'asc' },
      select: { id: true, documentNumber: true, invoiceDate: true, totalAmount: true, amountPaid: true },
    });
    return [
      ...payments.map((p) => ({ kind: 'PAYMENT' as const, id: p.id, number: p.paymentNumber, date: p.paymentDate.toISOString(), amount: p.amount.toFixed(2), available: p.unallocated.toFixed(2) })),
      ...creditNotes
        .filter((c) => c.totalAmount.sub(c.amountPaid).gt(0))
        .map((c) => ({ kind: 'CREDIT_NOTE' as const, id: c.id, number: c.documentNumber, date: c.invoiceDate.toISOString(), amount: c.totalAmount.toFixed(2), available: c.totalAmount.sub(c.amountPaid).toFixed(2) })),
    ];
  }

  /**
   * Apply an outstanding credit to a document (Odoo: "Add" on the outstanding credits widget). It is an allocation only: the
   * credit already sits on the receivable (or payable) account with the same partner, so no journal entry is made.
   */
  async applyCredit(actor: InvoicingActor, invoiceId: string, dto: ApplyCreditDto): Promise<InvoiceDetailDto> {
    if (Boolean(dto.paymentId) === Boolean(dto.creditNoteId)) throw new BadRequestException('Choose a payment or a credit note to apply');
    const applied = await this.prisma.$transaction(async (tx) => {
      // Same lock order as cancelling a payment: the payment first, then the documents
      if (dto.paymentId) {
        const rows = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM mod_invoicing_payments WHERE id = ${dto.paymentId} AND "tenantId" = ${actor.tenantId} AND "companyId" = ${actor.companyId} FOR UPDATE`;
        if (rows.length === 0) throw new NotFoundException('Payment not found');
      }
      const lockIds = [invoiceId, ...(dto.creditNoteId ? [dto.creditNoteId] : [])];
      if ((await this.repo.lockInvoices(tx, actor.tenantId, actor.companyId, lockIds)) !== lockIds.length) throw new NotFoundException('Document not found');

      const inv = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
      const meta = DOCUMENT_TYPES[inv.documentType];
      if (meta.isCreditNote) throw new BadRequestException('Credits are applied to invoices and bills');
      if (inv.status !== 'POSTED') throw new BadRequestException('Only a posted document can be settled');
      const due = inv.totalAmount.sub(inv.amountPaid);
      if (!due.gt(0)) throw new BadRequestException('This document has nothing left to pay');

      let available: Prisma.Decimal;
      let creditLabel: string;
      if (dto.paymentId) {
        const [row] = await this.repo.unallocatedPayments(tx, actor.tenantId, actor.companyId, {
          paymentId: dto.paymentId,
          partnerId: inv.partnerId,
          partnerType: meta.side,
          direction: meta.settlementDirection,
        });
        if (!row) throw new BadRequestException('This payment has nothing left to apply to this document (another partner, another direction, cancelled or fully applied)');
        available = row.unallocated;
        creditLabel = row.paymentNumber;
      } else {
        const cn = await tx.invoice.findFirst({ where: { id: dto.creditNoteId!, tenantId: actor.tenantId, companyId: actor.companyId } });
        if (!cn || cn.status !== 'POSTED' || cn.documentType !== creditNoteTypeFor(inv.documentType) || cn.partnerId !== inv.partnerId || cn.isDownPayment) {
          throw new BadRequestException('This credit note cannot be applied to this document');
        }
        available = cn.totalAmount.sub(cn.amountPaid);
        if (!available.gt(0)) throw new BadRequestException('This credit note is already fully applied');
        creditLabel = cn.documentNumber ?? 'credit note';
      }
      const amount = dto.amount !== undefined ? money(dto.amount) : money(Prisma.Decimal.min(available, due));
      if (!amount.gt(0)) throw new BadRequestException('Nothing to apply');
      if (amount.gt(available)) throw new BadRequestException(`The amount ${formatIdr(amount)} exceeds what ${creditLabel} still holds (${formatIdr(available)})`);
      if (amount.gt(due)) throw new BadRequestException(`The amount ${formatIdr(amount)} exceeds what is due on this document (${formatIdr(due)})`);

      await tx.documentAllocation.create({
        data: { tenantId: actor.tenantId, companyId: actor.companyId, invoiceId, amount, ...(dto.paymentId ? { paymentId: dto.paymentId } : { creditNoteId: dto.creditNoteId }) },
      });
      await this.adjustPaid(tx, invoiceId, amount);
      if (dto.creditNoteId) await this.adjustPaid(tx, dto.creditNoteId, amount);
      return { amount, creditLabel, documentNumber: inv.documentNumber };
    }, TX_OPTIONS);
    await this.log(actor, 'invoicing.credit.applied', invoiceId, { credit: applied.creditLabel, amount: applied.amount.toFixed(2), documentNumber: applied.documentNumber });
    return this.get(actor, invoiceId);
  }

  /** Take an applied payment or credit note off a document again (Odoo: "Remove" on the payments widget): the credit becomes open again. */
  async removeCredit(actor: InvoicingActor, invoiceId: string, allocationId: string): Promise<InvoiceDetailDto> {
    const info = await this.prisma.$transaction(async (tx) => {
      const alloc = await tx.documentAllocation.findFirst({ where: { id: allocationId, invoiceId, tenantId: actor.tenantId, companyId: actor.companyId, status: 'ACTIVE' } });
      if (!alloc) throw new NotFoundException('Allocation not found or already removed');
      if (alloc.paymentId) {
        await tx.$queryRaw`SELECT id FROM mod_invoicing_payments WHERE id = ${alloc.paymentId} FOR UPDATE`;
      }
      const lockIds = [invoiceId, ...(alloc.creditNoteId ? [alloc.creditNoteId] : [])];
      await this.repo.lockInvoices(tx, actor.tenantId, actor.companyId, lockIds);
      const fresh = await tx.documentAllocation.findUniqueOrThrow({ where: { id: allocationId } });
      if (fresh.status !== 'ACTIVE') throw new ConflictException('This allocation was already removed');
      if (alloc.paymentId) {
        // A payment that settled more than it received (a short pay written off to the difference account) booked the shortfall in
        // the ledger: removing one of its allocations would reopen the invoice while the ledger stays settled. Cancel the payment instead.
        const [payment, active] = await Promise.all([
          tx.payment.findUniqueOrThrow({ where: { id: alloc.paymentId }, select: { amount: true } }),
          tx.documentAllocation.aggregate({ where: { paymentId: alloc.paymentId, status: 'ACTIVE' }, _sum: { amount: true } }),
        ]);
        if ((active._sum.amount ?? ZERO).gt(payment.amount)) {
          throw new BadRequestException('This payment settled more than it received (a short pay written off to the difference account). Cancel the payment instead of removing one allocation');
        }
      }
      await this.reverseAllocation(tx, allocationId, invoiceId, alloc.creditNoteId, alloc.amount);
      return { amount: alloc.amount };
    }, TX_OPTIONS);
    await this.log(actor, 'invoicing.credit.removed', invoiceId, { allocationId, amount: info.amount.toFixed(2) });
    return this.get(actor, invoiceId);
  }

  async reverseAllocation(tx: Prisma.TransactionClient, allocationId: string, invoiceId: string, creditNoteId: string | null, amount: Prisma.Decimal) {
    await tx.documentAllocation.update({ where: { id: allocationId }, data: { status: 'REVERSED' } });
    await this.adjustPaid(tx, invoiceId, amount.neg());
    if (creditNoteId) await this.adjustPaid(tx, creditNoteId, amount.neg());
  }

  /** The only code path changing amountPaid; callers hold the invoice row lock. */
  async adjustPaid(tx: Prisma.TransactionClient, invoiceId: string, delta: Prisma.Decimal) {
    const inv = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId }, select: { totalAmount: true, amountPaid: true } });
    const paid = inv.amountPaid.add(delta);
    if (paid.isNegative() || paid.gt(inv.totalAmount)) throw new ConflictException('The allocations exceed the document amount');
    await tx.invoice.update({ where: { id: invoiceId }, data: { amountPaid: paid, paymentState: paymentStateFor(inv.totalAmount, paid) } });
  }

  async log(actor: InvoicingActor, action: string, entityId: string, payload: Record<string, unknown>) {
    await this.audit.log({ tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId, action, entity: 'Invoice', entityId, payload });
  }

  /** The same event written inside the transaction of the change. */
  private async logIn(tx: Prisma.TransactionClient, actor: InvoicingActor, action: string, entityId: string, payload: Record<string, unknown>) {
    await this.audit.logIn(tx, { tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId, action, entity: 'Invoice', entityId, payload });
  }
}

export interface InvoicePartner {
  id: string;
  name: string;
  address: string | null;
  taxIdType: TaxIdType | null;
  taxIdNumber: string | null;
  nitku: string | null;
}

const taxSnapshot = (p: { taxIdType: TaxIdType | null; taxIdNumber: string | null; nitku: string | null }) => ({
  partnerTaxIdTypeSnapshot: p.taxIdType,
  partnerTaxIdSnapshot: p.taxIdNumber,
  partnerNitkuSnapshot: p.nitku,
});

/** Partner fields copied onto a document; documents render from these, never from the live contact. */
export const partnerSnapshot = (p: InvoicePartner) => ({
  partnerId: p.id,
  partnerNameSnapshot: p.name,
  partnerAddressSnapshot: p.address,
  ...taxSnapshot(p),
});
