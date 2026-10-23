import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { ContactInvoicingSummaryDto, GeneratedInvoiceResult, OrderInvoicingSummaryDto } from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { InvoicingRepository, invoiceRefSelect, toRef } from './invoicing.repository';
import { LedgerService } from './ledger.service';
import { InvoicesService, InvoicingActor, LineCreate, TX_OPTIONS, totalsOf } from './invoices.service';
import { OrderKind, OrderQuantitiesService } from './order-quantities.service';
import { ZERO, computeLineAmounts, formatIdr, money } from './invoicing.constants';
import { CreateFromPurchaseOrderDto, CreateFromSalesOrderDto } from './dto/invoicing.dto';

const ACTIVE = ['DRAFT', 'POSTED'] as const;

@Injectable()
export class OrderInvoicingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repo: InvoicingRepository,
    private readonly ledger: LedgerService,
    private readonly invoices: InvoicesService,
    private readonly quantities: OrderQuantitiesService,
  ) {}

  // -------------------------------------------------------------
  // GENERATION (drafts only — never posted automatically)
  // -------------------------------------------------------------

  async fromSalesOrder(actor: InvoicingActor, salesOrderId: string, dto: CreateFromSalesOrderDto): Promise<GeneratedInvoiceResult> {
    const replay = await this.byRequestKey(actor, dto.requestKey);
    if (replay) return replay;
    await this.ledger.ensureDefaults(actor.tenantId, actor.companyId);
    if (dto.basis === 'DELIVERED' && !(await this.quantities.inventoryInstalled(this.prisma, actor.tenantId))) {
      throw new BadRequestException('Penagihan berdasarkan pengiriman membutuhkan modul Inventory');
    }

    try {
      const result = await this.prisma.$transaction(async (tx) => {
        await this.lockConfirmed(tx, actor, 'sales', salesOrderId);
        const so = await tx.salesOrder.findUniqueOrThrow({ where: { id: salesOrderId }, select: { customerId: true, documentNumber: true, totalAmount: true } });
        const partner = await this.invoices.resolvePartner(actor, so.customerId, 'CUSTOMER');

        if (dto.kind === 'REGULAR') {
          const existing = await tx.invoice.findFirst({
            where: { salesOrderId, documentType: 'CUSTOMER_INVOICE', isDownPayment: false, status: 'DRAFT' },
            select: invoiceRefSelect,
          });
          if (existing) return { invoice: toRef(existing), created: false };

          const lines = await this.invoiceableLines(tx, actor, 'sales', salesOrderId, dto.basis ?? 'ORDERED');
          const productTotal = totalsOf(lines).totalAmount;
          lines.push(...(await this.downPaymentDeductions(tx, actor, salesOrderId, productTotal, lines.length)));
          return this.createDraft(tx, actor, {
            documentType: 'CUSTOMER_INVOICE',
            partner,
            salesOrderId,
            basis: dto.basis ?? 'ORDERED',
            requestKey: dto.requestKey,
            notes: `Ditagih dari ${so.documentNumber}`,
            lines,
          });
        }

        // Down payment: a liability until the final invoice deducts it, never revenue on its own
        const amount = dto.kind === 'DOWN_PAYMENT_PERCENT'
          ? money(so.totalAmount.mul(this.required(dto.percent, 'Persentase uang muka wajib diisi')).div(100))
          : money(this.required(dto.amount, 'Nominal uang muka wajib diisi'));
        if (!amount.gt(0)) throw new BadRequestException('Nominal uang muka harus lebih besar dari 0');
        const committed = (await this.quantities.undeductedDownPayments(tx, salesOrderId, ACTIVE)).add(await this.quantities.regularInvoicedAmount(tx, salesOrderId, ACTIVE));
        const remaining = so.totalAmount.sub(committed);
        if (amount.gt(remaining)) {
          throw new BadRequestException(`Uang muka ${formatIdr(amount)} melebihi sisa nilai pesanan yang belum ditagih ${formatIdr(Prisma.Decimal.max(remaining, ZERO))}`);
        }
        const label = dto.kind === 'DOWN_PAYMENT_PERCENT' ? `Uang muka ${new Prisma.Decimal(dto.percent!).toString()}% untuk ${so.documentNumber}` : `Uang muka untuk ${so.documentNumber}`;
        const one = new Prisma.Decimal(1);
        return this.createDraft(tx, actor, {
          documentType: 'CUSTOMER_INVOICE',
          isDownPayment: true,
          partner,
          salesOrderId,
          requestKey: dto.requestKey,
          notes: label,
          lines: [
            {
              tenantId: actor.tenantId,
              companyId: actor.companyId,
              sequence: 1,
              lineKind: 'DOWN_PAYMENT',
              productNameSnapshot: label,
              quantity: one,
              unitPrice: amount,
              discountPercent: ZERO,
              ...computeLineAmounts(one, amount, ZERO),
            },
          ],
        });
      }, TX_OPTIONS);
      await this.afterGenerate(actor, result, { salesOrderId, kind: dto.kind });
      return result;
    } catch (err) {
      return this.replayOnRace(actor, dto.requestKey, err);
    }
  }

  async fromPurchaseOrder(actor: InvoicingActor, purchaseOrderId: string, dto: CreateFromPurchaseOrderDto): Promise<GeneratedInvoiceResult> {
    const replay = await this.byRequestKey(actor, dto.requestKey);
    if (replay) return replay;
    await this.ledger.ensureDefaults(actor.tenantId, actor.companyId);
    if (dto.basis === 'RECEIVED' && !(await this.quantities.inventoryInstalled(this.prisma, actor.tenantId))) {
      throw new BadRequestException('Penagihan berdasarkan penerimaan membutuhkan modul Inventory');
    }
    try {
      const result = await this.prisma.$transaction(async (tx) => {
        await this.lockConfirmed(tx, actor, 'purchase', purchaseOrderId);
        const po = await tx.purchaseOrder.findUniqueOrThrow({ where: { id: purchaseOrderId }, select: { vendorId: true, documentNumber: true } });
        const partner = await this.invoices.resolvePartner(actor, po.vendorId, 'VENDOR');
        const existing = await tx.invoice.findFirst({ where: { purchaseOrderId, documentType: 'VENDOR_BILL', status: 'DRAFT' }, select: invoiceRefSelect });
        if (existing) return { invoice: toRef(existing), created: false };
        const lines = await this.invoiceableLines(tx, actor, 'purchase', purchaseOrderId, dto.basis ?? 'ORDERED');
        return this.createDraft(tx, actor, {
          documentType: 'VENDOR_BILL',
          partner,
          purchaseOrderId,
          basis: dto.basis ?? 'ORDERED',
          requestKey: dto.requestKey,
          notes: `Ditagih dari ${po.documentNumber}`,
          lines,
        });
      }, TX_OPTIONS);
      await this.afterGenerate(actor, result, { purchaseOrderId });
      return result;
    } catch (err) {
      return this.replayOnRace(actor, dto.requestKey, err);
    }
  }

  // -------------------------------------------------------------
  // SUMMARIES (Smart Buttons)
  // -------------------------------------------------------------

  async orderSummary(actor: InvoicingActor, kind: OrderKind, orderId: string): Promise<OrderInvoicingSummaryDto> {
    const link = kind === 'sales' ? { salesOrderId: orderId } : { purchaseOrderId: orderId };
    const order = kind === 'sales'
      ? await this.prisma.salesOrder.findFirst({ where: { id: orderId, tenantId: actor.tenantId, companyId: actor.companyId }, select: { totalAmount: true } })
      : await this.prisma.purchaseOrder.findFirst({ where: { id: orderId, tenantId: actor.tenantId, companyId: actor.companyId }, select: { totalAmount: true } });
    if (!order) throw new NotFoundException('Pesanan tidak ditemukan');
    const docs = await this.prisma.invoice.findMany({ where: { tenantId: actor.tenantId, companyId: actor.companyId, ...link }, select: invoiceRefSelect, orderBy: { createdAt: 'asc' } });
    const refs = docs.map(toRef);
    const isCredit = (t: string) => t.endsWith('CREDIT_NOTE');
    const live = docs.filter((d) => d.status !== 'CANCELLED');
    const net = (filter: (d: (typeof docs)[number]) => boolean) =>
      live.filter(filter).reduce((acc, d) => (isCredit(d.documentType) ? acc.sub(d.totalAmount) : acc.add(d.totalAmount)), ZERO);

    let downPaymentUndeducted = ZERO;
    if (kind === 'sales') {
      for (const dp of docs.filter((d) => d.isDownPayment && d.status === 'POSTED' && !isCredit(d.documentType))) {
        downPaymentUndeducted = downPaymentUndeducted.add(dp.totalAmount.sub(await this.quantities.deductedAmount(this.prisma, dp.id)));
      }
    }
    return {
      orderTotal: order.totalAmount.toFixed(2),
      invoicedAmount: (kind === 'sales' ? await this.quantities.regularInvoicedAmount(this.prisma, orderId, ACTIVE) : net((d) => !d.isDownPayment)).toFixed(2),
      downPaymentTotal: net((d) => d.isDownPayment).toFixed(2),
      downPaymentUndeducted: downPaymentUndeducted.toFixed(2),
      invoices: refs.filter((r) => !r.isDownPayment && !isCredit(r.documentType)),
      downPayments: refs.filter((r) => r.isDownPayment && !isCredit(r.documentType)),
      creditNotes: refs.filter((r) => isCredit(r.documentType)),
    };
  }

  async contactSummary(actor: InvoicingActor, contactId: string): Promise<ContactInvoicingSummaryDto> {
    const base = { tenantId: actor.tenantId, companyId: actor.companyId, partnerId: contactId };
    const due = async (documentType: 'CUSTOMER_INVOICE' | 'VENDOR_BILL') => {
      const agg = await this.prisma.invoice.aggregate({ where: { ...base, documentType, status: 'POSTED' }, _sum: { totalAmount: true, amountPaid: true } });
      return (agg._sum.totalAmount ?? ZERO).sub(agg._sum.amountPaid ?? ZERO).toFixed(2);
    };
    const [customerInvoices, vendorBills, payments, receivableDue, payableDue] = await Promise.all([
      this.prisma.invoice.count({ where: { ...base, documentType: 'CUSTOMER_INVOICE' } }),
      this.prisma.invoice.count({ where: { ...base, documentType: 'VENDOR_BILL' } }),
      this.prisma.payment.count({ where: base }),
      due('CUSTOMER_INVOICE'),
      due('VENDOR_BILL'),
    ]);
    return { customerInvoices, vendorBills, payments, receivableDue, payableDue };
  }

  // -------------------------------------------------------------
  // HELPERS
  // -------------------------------------------------------------

  private async invoiceableLines(tx: Prisma.TransactionClient, actor: InvoicingActor, kind: OrderKind, orderId: string, basis: string): Promise<LineCreate[]> {
    const orderLines = await this.quantities.orderLines(tx, kind, orderId);
    const invoiced = await this.quantities.invoicedQuantities(tx, kind, orderLines.map((l) => l.id), ACTIVE);
    const shipped = basis === 'ORDERED' ? null : await this.quantities.shippedQuantities(tx, kind, orderLines);
    const lines: LineCreate[] = [];
    for (const l of orderLines) {
      const cap = shipped && l.productType === 'GOODS' ? Prisma.Decimal.min(l.quantity, shipped.get(l.id) ?? ZERO) : l.quantity;
      const quantity = cap.sub(invoiced.get(l.id) ?? ZERO);
      if (quantity.lte(0)) continue;
      lines.push({
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        sequence: lines.length + 1,
        lineKind: 'PRODUCT',
        productId: l.productId,
        productNameSnapshot: l.productName,
        productSkuSnapshot: l.productSku,
        productTypeSnapshot: l.productType,
        description: l.description,
        quantity,
        uomId: l.uomId,
        uomNameSnapshot: l.uomName,
        unitPrice: l.unitPrice,
        discountPercent: l.discountPercent,
        ...computeLineAmounts(quantity, l.unitPrice, l.discountPercent),
        ...(kind === 'sales' ? { salesOrderLineId: l.id } : { purchaseOrderLineId: l.id }),
      });
    }
    if (lines.length === 0) {
      throw new BadRequestException(
        basis === 'ORDERED'
          ? 'Tidak ada kuantitas yang dapat ditagih: seluruh baris pesanan sudah ditagih'
          : `Tidak ada kuantitas yang dapat ditagih: belum ada barang yang ${kind === 'sales' ? 'dikirim' : 'diterima'} melebihi kuantitas yang sudah ditagih`,
      );
    }
    return lines;
  }

  /** Negative lines deducting posted down payments, capped so the final invoice never goes below zero. */
  private async downPaymentDeductions(tx: Prisma.TransactionClient, actor: InvoicingActor, salesOrderId: string, productTotal: Prisma.Decimal, offset: number): Promise<LineCreate[]> {
    const dps = await tx.invoice.findMany({
      where: { salesOrderId, documentType: 'CUSTOMER_INVOICE', isDownPayment: true, status: 'POSTED' },
      orderBy: { postedAt: 'asc' },
    });
    const result: LineCreate[] = [];
    let room = productTotal;
    for (const dp of dps) {
      if (!room.gt(0)) break;
      const remaining = dp.totalAmount.sub(await this.quantities.deductedAmount(tx, dp.id));
      const amount = money(Prisma.Decimal.min(remaining, room));
      if (!amount.gt(0)) continue;
      room = room.sub(amount);
      const one = new Prisma.Decimal(1);
      result.push({
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        sequence: offset + result.length + 1,
        lineKind: 'DOWN_PAYMENT_DEDUCTION',
        productNameSnapshot: `Pengurangan uang muka ${dp.documentNumber}`,
        quantity: one,
        unitPrice: amount.neg(),
        discountPercent: ZERO,
        ...computeLineAmounts(one, amount.neg(), ZERO),
        downPaymentInvoiceId: dp.id,
      });
    }
    return result;
  }

  private async createDraft(
    tx: Prisma.TransactionClient,
    actor: InvoicingActor,
    d: {
      documentType: 'CUSTOMER_INVOICE' | 'VENDOR_BILL';
      isDownPayment?: boolean;
      partner: { id: string; name: string; address: string | null };
      salesOrderId?: string;
      purchaseOrderId?: string;
      basis?: string;
      requestKey: string;
      notes: string;
      lines: LineCreate[];
    },
  ): Promise<GeneratedInvoiceResult> {
    const created = await tx.invoice.create({
      data: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        documentType: d.documentType,
        isDownPayment: d.isDownPayment ?? false,
        partnerId: d.partner.id,
        partnerNameSnapshot: d.partner.name,
        partnerAddressSnapshot: d.partner.address,
        salesOrderId: d.salesOrderId,
        purchaseOrderId: d.purchaseOrderId,
        invoicingBasis: d.basis ?? null,
        requestKey: d.requestKey,
        notes: d.notes,
        ...totalsOf(d.lines),
        createdById: actor.userId,
        lines: { create: d.lines },
      },
      select: invoiceRefSelect,
    });
    return { invoice: toRef(created), created: true };
  }

  private async lockConfirmed(tx: Prisma.TransactionClient, actor: InvoicingActor, kind: OrderKind, orderId: string) {
    const order = await this.repo.lockOrder(tx, kind, actor.tenantId, actor.companyId, orderId);
    if (!order) throw new NotFoundException(kind === 'sales' ? 'Pesanan penjualan tidak ditemukan' : 'Pesanan pembelian tidak ditemukan');
    if (order.status !== 'CONFIRMED') throw new BadRequestException('Faktur hanya dapat dibuat dari pesanan berstatus CONFIRMED');
    return order;
  }

  private async byRequestKey(actor: InvoicingActor, requestKey: string): Promise<GeneratedInvoiceResult | null> {
    const existing = await this.prisma.invoice.findUnique({ where: { companyId_requestKey: { companyId: actor.companyId, requestKey } }, select: invoiceRefSelect });
    return existing ? { invoice: toRef(existing), created: false } : null;
  }

  /** Two identical concurrent requests: the loser of the unique requestKey race returns the winner's draft. */
  private async replayOnRace(actor: InvoicingActor, requestKey: string, err: unknown): Promise<GeneratedInvoiceResult> {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      const replay = await this.byRequestKey(actor, requestKey);
      if (replay) return replay;
    }
    throw err;
  }

  private async afterGenerate(actor: InvoicingActor, result: GeneratedInvoiceResult, payload: Record<string, unknown>) {
    if (result.created) await this.invoices.log(actor, 'invoicing.document.generated', result.invoice.id, payload);
  }

  private required(value: number | undefined, message: string): Prisma.Decimal {
    if (value === undefined || value === null) throw new BadRequestException(message);
    return new Prisma.Decimal(value);
  }
}
