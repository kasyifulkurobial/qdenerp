import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Invoice, InvoiceLine, Prisma } from '@prisma/client';
import type { InvoiceDetailDto, InvoiceListItemDto, InvoiceRef, PaginatedResult } from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { InvoicingRepository, invoiceRefSelect, toRef } from './invoicing.repository';
import { LedgerService, PostingLine } from './ledger.service';
import { AccountRole, DOCUMENT_TYPES, ZERO, computeLineAmounts, creditNoteTypeFor, formatIdr, money, sum } from './invoicing.constants';
import { CancelDto, CreateInvoiceDto, InvoiceLineDto, QueryInvoicesDto, UpdateInvoiceDto } from './dto/invoicing.dto';
import { OrderQuantitiesService } from './order-quantities.service';
import { PostingHooksService } from '../../core/events/posting-hooks.service';

export interface InvoicingActor {
  tenantId: string;
  companyId: string;
  userId: string | null;
}

export type LineCreate = Omit<Prisma.InvoiceLineUncheckedCreateInput, 'invoiceId'>;

export const CONCURRENCY_MESSAGE = 'Konflik konkurensi: dokumen telah diubah oleh pengguna lain. Muat ulang data lalu coba lagi.';
export const TX_OPTIONS = { timeout: 20000, maxWait: 10000 };

export function paymentStateFor(total: Prisma.Decimal, paid: Prisma.Decimal): 'NOT_PAID' | 'PARTIAL' | 'PAID' {
  if (paid.gte(total) && total.gt(0)) return 'PAID';
  return paid.gt(0) ? 'PARTIAL' : 'NOT_PAID';
}

type Amount = Prisma.Decimal | Prisma.DecimalJsLike | string | number;

export function totalsOf(lines: Array<{ subtotal?: Amount; discountAmount?: Amount; totalAmount?: Amount }>) {
  const d = (v?: Amount) => new Prisma.Decimal((v ?? 0) as Prisma.Decimal.Value);
  return {
    subtotal: sum(lines.map((l) => d(l.subtotal))),
    discountTotal: sum(lines.map((l) => d(l.discountAmount))),
    totalAmount: sum(lines.map((l) => d(l.totalAmount))),
  };
}

@Injectable()
export class InvoicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly repo: InvoicingRepository,
    private readonly ledger: LedgerService,
    private readonly quantities: OrderQuantitiesService,
    private readonly hooks: PostingHooksService,
  ) {}

  // -------------------------------------------------------------
  // QUERIES
  // -------------------------------------------------------------

  async get(actor: InvoicingActor, id: string): Promise<InvoiceDetailDto> {
    const inv = await this.repo.findDetail(this.prisma, actor.tenantId, actor.companyId, id);
    if (!inv) throw new NotFoundException('Dokumen tidak ditemukan');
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
    const lines = await this.buildManualLines(actor, dto.lines);

    const created = await this.prisma.invoice.create({
      data: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        documentType: dto.documentType,
        partnerId: partner.id,
        partnerNameSnapshot: partner.name,
        partnerAddressSnapshot: partner.address,
        vendorReference,
        invoiceDate: dto.invoiceDate ? new Date(dto.invoiceDate) : new Date(),
        dueDate: dto.dueDate ? new Date(dto.dueDate) : null,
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
    if (!existing) throw new NotFoundException('Dokumen tidak ditemukan');
    if (existing.status !== 'DRAFT') throw new BadRequestException('Dokumen yang sudah diposting tidak dapat diubah. Gunakan nota kredit untuk koreksi.');
    if (existing.version !== dto.version) throw new ConflictException(CONCURRENCY_MESSAGE);

    const meta = DOCUMENT_TYPES[existing.documentType];
    const isLinked = Boolean(existing.salesOrderId || existing.purchaseOrderId || existing.reversedInvoiceId || existing.isDownPayment);

    let partner: { id: string; name: string; address: string | null } | undefined;
    if (dto.partnerId && dto.partnerId !== existing.partnerId) {
      if (isLinked) throw new BadRequestException('Mitra dokumen yang berasal dari pesanan atau faktur asal tidak dapat diubah');
      partner = await this.resolvePartner(actor, dto.partnerId, meta.side);
    }
    const vendorReference = meta.side === 'VENDOR' && dto.vendorReference !== undefined ? dto.vendorReference?.trim() || null : undefined;
    if (vendorReference) await this.assertUniqueVendorReference(this.prisma, actor, partner?.id ?? existing.partnerId, vendorReference, id);

    let lines: LineCreate[] | undefined;
    if (dto.lines) {
      lines = isLinked ? this.applyLinkedLineEdits(actor, existing.lines, dto.lines) : await this.buildManualLines(actor, dto.lines);
    }

    await this.prisma.$transaction(async (tx) => {
      const res = await tx.invoice.updateMany({
        where: { id, companyId: actor.companyId, version: dto.version, status: 'DRAFT' },
        data: {
          ...(partner ? { partnerId: partner.id, partnerNameSnapshot: partner.name, partnerAddressSnapshot: partner.address } : {}),
          vendorReference,
          invoiceDate: dto.invoiceDate ? new Date(dto.invoiceDate) : undefined,
          dueDate: dto.dueDate !== undefined ? (dto.dueDate ? new Date(dto.dueDate) : null) : undefined,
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

  // -------------------------------------------------------------
  // POSTING
  // -------------------------------------------------------------

  async post(actor: InvoicingActor, id: string, version: number): Promise<InvoiceDetailDto> {
    const result = await this.prisma.$transaction(async (tx) => {
      const head = await tx.invoice.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId }, select: { reversedInvoiceId: true } });
      if (!head) throw new NotFoundException('Dokumen tidak ditemukan');
      await this.repo.lockInvoices(tx, actor.tenantId, actor.companyId, [id, ...(head.reversedInvoiceId ? [head.reversedInvoiceId] : [])]);

      const inv = await tx.invoice.findUniqueOrThrow({ where: { id }, include: { lines: { orderBy: { sequence: 'asc' } } } });
      if (inv.status !== 'DRAFT') throw new ConflictException(`Dokumen sudah berstatus ${inv.status} dan tidak dapat diposting lagi`);
      if (inv.version !== version) throw new ConflictException(CONCURRENCY_MESSAGE);
      if (!inv.totalAmount.gt(0)) throw new BadRequestException('Total dokumen harus lebih besar dari 0 untuk diposting');
      const meta = DOCUMENT_TYPES[inv.documentType];

      const partner = await tx.contact.findFirst({ where: { id: inv.partnerId, companyId: actor.companyId, isActive: true }, select: { id: true } });
      if (!partner) throw new BadRequestException('Mitra dokumen tidak aktif atau tidak ditemukan');
      if (inv.vendorReference) await this.assertUniqueVendorReference(tx, actor, inv.partnerId, inv.vendorReference, inv.id);

      // Re-validate every cross-document rule under lock
      if (inv.salesOrderId || inv.purchaseOrderId) await this.quantities.assertPostable(tx, actor, inv);
      if (meta.isCreditNote) await this.assertCreditNoteWithinOriginal(tx, inv);
      // Optional modules (Accounting three-way matching) may veto a vendor bill inside this transaction
      if (inv.documentType === 'VENDOR_BILL') {
        await this.hooks.run('vendor-bill.before-post', tx, { tenantId: actor.tenantId, companyId: actor.companyId, documentId: inv.id });
      }

      await this.ledger.ensureDefaults(actor.tenantId, actor.companyId);
      const { entryLines, lineAccounts } = await this.buildEntryLines(tx, actor.companyId, inv);
      const journal = await this.ledger.journalByCode(tx, actor.companyId, meta.journalCode);
      const documentNumber = await this.repo.generateNumber(tx, actor.tenantId, actor.companyId, meta.sequenceType, inv.isDownPayment ? 'DP' : meta.prefix, inv.invoiceDate);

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
        data: { status: 'POSTED', documentNumber, postedAt: new Date(), updatedById: actor.userId, version: { increment: 1 } },
      });
      if (res.count === 0) throw new ConflictException(CONCURRENCY_MESSAGE);

      let applied = ZERO;
      if (meta.isCreditNote && inv.reversedInvoiceId) applied = await this.applyCreditNote(tx, actor, inv.id, inv.reversedInvoiceId, inv.totalAmount);
      return { documentNumber, applied };
    }, TX_OPTIONS);

    await this.log(actor, 'invoicing.document.posted', id, { documentNumber: result.documentNumber, appliedCredit: result.applied.toFixed(2) });
    return this.get(actor, id);
  }

  async cancel(actor: InvoicingActor, id: string, dto: CancelDto): Promise<InvoiceDetailDto> {
    const reason = dto.reason.trim();
    const documentNumber = await this.prisma.$transaction(async (tx) => {
      const head = await tx.invoice.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId }, select: { reversedInvoiceId: true } });
      if (!head) throw new NotFoundException('Dokumen tidak ditemukan');
      await this.repo.lockInvoices(tx, actor.tenantId, actor.companyId, [id, ...(head.reversedInvoiceId ? [head.reversedInvoiceId] : [])]);
      const inv = await tx.invoice.findUniqueOrThrow({ where: { id } });
      if (inv.status === 'CANCELLED') throw new ConflictException('Dokumen sudah dibatalkan');
      if (inv.version !== dto.version) throw new ConflictException(CONCURRENCY_MESSAGE);

      if (inv.status === 'POSTED') {
        const payments = await tx.documentAllocation.count({ where: { invoiceId: id, status: 'ACTIVE', paymentId: { not: null } } });
        if (payments > 0) throw new BadRequestException('Dokumen memiliki pembayaran aktif. Batalkan pembayaran terlebih dahulu.');
        const creditsApplied = await tx.documentAllocation.count({ where: { invoiceId: id, status: 'ACTIVE', creditNoteId: { not: null } } });
        if (creditsApplied > 0) throw new BadRequestException('Dokumen telah dikreditkan oleh nota kredit. Batalkan nota kredit terlebih dahulu.');
        if (inv.isDownPayment) {
          const deducted = await tx.invoiceLine.count({ where: { downPaymentInvoiceId: id, invoice: { status: { not: 'CANCELLED' } } } });
          if (deducted > 0) throw new BadRequestException('Uang muka ini sudah dipotong pada faktur lain. Batalkan faktur tersebut terlebih dahulu.');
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
      }

      const res = await tx.invoice.updateMany({
        where: { id, version: dto.version, status: { not: 'CANCELLED' } },
        data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: reason, updatedById: actor.userId, version: { increment: 1 } },
      });
      if (res.count === 0) throw new ConflictException(CONCURRENCY_MESSAGE);
      return inv.documentNumber;
    }, TX_OPTIONS);

    await this.log(actor, 'invoicing.document.cancelled', id, { documentNumber, reason });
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
    if (!original) throw new NotFoundException('Dokumen asal tidak ditemukan');
    if (original.status !== 'POSTED') throw new BadRequestException('Nota kredit hanya dapat dibuat untuk dokumen yang sudah diposting');
    if (DOCUMENT_TYPES[original.documentType].isCreditNote) throw new BadRequestException('Nota kredit tidak dapat dibuat dari nota kredit');

    const draft = await this.prisma.invoice.findFirst({ where: { reversedInvoiceId: originalId, status: 'DRAFT' }, select: invoiceRefSelect });
    if (draft) return { invoice: toRef(draft), created: false };

    const credited = await this.prisma.invoice.aggregate({ where: { reversedInvoiceId: originalId, status: 'POSTED' }, _sum: { totalAmount: true } });
    if ((credited._sum.totalAmount ?? ZERO).gte(original.totalAmount)) {
      throw new BadRequestException('Seluruh nilai dokumen ini sudah dikreditkan');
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

  async resolvePartner(actor: InvoicingActor, partnerId: string, side: 'CUSTOMER' | 'VENDOR') {
    const contact = await this.prisma.contact.findFirst({
      where: { id: partnerId, tenantId: actor.tenantId, companyId: actor.companyId, isActive: true },
      include: { addresses: { where: { isPrimary: true }, take: 1 } },
    });
    if (!contact) throw new BadRequestException('Mitra tidak ditemukan, tidak aktif, atau milik perusahaan lain');
    if (side === 'CUSTOMER' && !contact.isCustomer) throw new BadRequestException(`Kontak "${contact.name}" tidak ditandai sebagai pelanggan`);
    if (side === 'VENDOR' && !contact.isVendor) throw new BadRequestException(`Kontak "${contact.name}" tidak ditandai sebagai vendor`);
    const a = contact.addresses[0];
    return {
      id: contact.id,
      name: contact.name,
      address: a ? [a.street, a.street2, a.city, a.province, a.postalCode].filter(Boolean).join(', ') : null,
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
      throw new ConflictException(`Referensi tagihan vendor "${reference}" sudah digunakan pada ${clash.documentNumber ?? 'draf tagihan lain'} untuk vendor ini`);
    }
  }

  private async buildManualLines(actor: InvoicingActor, input: InvoiceLineDto[]): Promise<LineCreate[]> {
    const productIds = input.map((l) => l.productId).filter((v): v is string => Boolean(v));
    const uomIds = input.map((l) => l.uomId).filter((v): v is string => Boolean(v));
    const [products, uoms] = await Promise.all([
      this.prisma.product.findMany({
        where: { id: { in: productIds }, tenantId: actor.tenantId, companyId: actor.companyId, isActive: true },
        include: { baseUom: true },
      }),
      this.prisma.uom.findMany({ where: { id: { in: uomIds }, tenantId: actor.tenantId, isActive: true } }),
    ]);
    return input.map((l, i) => {
      const product = l.productId ? products.find((p) => p.id === l.productId) : undefined;
      if (l.productId && !product) throw new BadRequestException('Produk tidak ditemukan, tidak aktif, atau milik perusahaan lain');
      const uom = l.uomId ? uoms.find((u) => u.id === l.uomId) : product?.baseUom;
      if (l.uomId && !uom) throw new BadRequestException('Satuan ukuran tidak ditemukan atau tidak aktif');
      if (product && uom && uom.categoryId !== product.baseUom.categoryId) {
        throw new BadRequestException(`Satuan "${uom.name}" tidak sesuai dengan kategori satuan produk "${product.name}"`);
      }
      if (!product && !l.description?.trim()) throw new BadRequestException('Baris tanpa produk wajib memiliki deskripsi');
      const quantity = new Prisma.Decimal(l.quantity);
      const unitPrice = new Prisma.Decimal(l.unitPrice);
      const discountPercent = new Prisma.Decimal(l.discountPercent ?? 0);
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
        ...computeLineAmounts(quantity, unitPrice, discountPercent),
      };
    });
  }

  /**
   * Generated documents keep their product, unit and source links; only quantity, price,
   * discount and description may change. Down-payment deductions are server-controlled.
   */
  private applyLinkedLineEdits(actor: InvoicingActor, existing: InvoiceLine[], input: InvoiceLineDto[]): LineCreate[] {
    if (input.length !== existing.length) {
      throw new BadRequestException('Baris dokumen yang berasal dari pesanan atau faktur asal tidak dapat ditambah atau dihapus');
    }
    return existing.map((line, i) => {
      const edit = input[i]!;
      const keep = line.lineKind === 'DOWN_PAYMENT_DEDUCTION';
      const quantity = keep ? line.quantity : new Prisma.Decimal(edit.quantity);
      const unitPrice = keep ? line.unitPrice : new Prisma.Decimal(edit.unitPrice);
      const discountPercent = keep ? line.discountPercent : new Prisma.Decimal(edit.discountPercent ?? 0);
      const { id: _id, invoiceId: _inv, accountId: _acc, ...rest } = line;
      return {
        ...rest,
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        description: keep ? line.description : edit.description?.trim() || null,
        quantity,
        unitPrice,
        discountPercent,
        ...computeLineAmounts(quantity, unitPrice, discountPercent),
      };
    });
  }

  /** Account per line follows docs/phase-11-invoicing-plan.md §4; the partner line carries the document total. */
  private async buildEntryLines(tx: Prisma.TransactionClient, companyId: string, inv: Invoice & { lines: InvoiceLine[] }) {
    const meta = DOCUMENT_TYPES[inv.documentType];
    const roleFor = (line: InvoiceLine): AccountRole => {
      if (meta.side === 'CUSTOMER') return line.lineKind === 'PRODUCT' ? 'SALES_REVENUE' : 'CUSTOMER_DOWN_PAYMENT';
      return line.productTypeSnapshot === 'GOODS' ? 'STOCK_PURCHASE_CLEARING' : 'PURCHASE_EXPENSE';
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
    for (const line of inv.lines) {
      const id = await accountId(roleFor(line));
      lineAccounts.set(line.id, id);
      const amount = line.totalAmount;
      const credit = amount.gte(0) === lineOnCredit;
      entryLines.push({ accountId: id, partnerId: inv.partnerId, label: line.productNameSnapshot, ...(credit ? { credit: amount.abs() } : { debit: amount.abs() }) });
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

  private async assertCreditNoteWithinOriginal(tx: Prisma.TransactionClient, cn: Invoice) {
    if (!cn.reversedInvoiceId) return;
    const original = await tx.invoice.findUniqueOrThrow({ where: { id: cn.reversedInvoiceId } });
    if (original.status !== 'POSTED') throw new BadRequestException('Dokumen asal nota kredit tidak lagi berstatus POSTED');
    const credited = await tx.invoice.aggregate({ where: { reversedInvoiceId: original.id, status: 'POSTED' }, _sum: { totalAmount: true } });
    const remaining = original.totalAmount.sub(credited._sum.totalAmount ?? ZERO);
    if (cn.totalAmount.gt(remaining)) {
      throw new BadRequestException(`Nilai nota kredit ${formatIdr(cn.totalAmount)} melebihi sisa nilai yang dapat dikreditkan ${formatIdr(remaining)}`);
    }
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

  async reverseAllocation(tx: Prisma.TransactionClient, allocationId: string, invoiceId: string, creditNoteId: string | null, amount: Prisma.Decimal) {
    await tx.documentAllocation.update({ where: { id: allocationId }, data: { status: 'REVERSED' } });
    await this.adjustPaid(tx, invoiceId, amount.neg());
    if (creditNoteId) await this.adjustPaid(tx, creditNoteId, amount.neg());
  }

  /** The only code path changing amountPaid; callers hold the invoice row lock. */
  async adjustPaid(tx: Prisma.TransactionClient, invoiceId: string, delta: Prisma.Decimal) {
    const inv = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId }, select: { totalAmount: true, amountPaid: true } });
    const paid = inv.amountPaid.add(delta);
    if (paid.isNegative() || paid.gt(inv.totalAmount)) throw new ConflictException('Alokasi melebihi nilai dokumen');
    await tx.invoice.update({ where: { id: invoiceId }, data: { amountPaid: paid, paymentState: paymentStateFor(inv.totalAmount, paid) } });
  }

  async log(actor: InvoicingActor, action: string, entityId: string, payload: Record<string, unknown>) {
    await this.audit.log({ tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId, action, entity: 'Invoice', entityId, payload });
  }
}
