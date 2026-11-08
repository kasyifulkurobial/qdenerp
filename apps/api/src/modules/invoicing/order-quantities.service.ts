import { readDistribution } from '../../core/analytics/analytic-distribution';
import { BadRequestException, Injectable } from '@nestjs/common';
import { Invoice, InvoiceLine, Prisma } from '@prisma/client';
import { PrismaService } from '../../core/prisma/prisma.service';
import { InvoicingRepository } from './invoicing.repository';
import { ZERO, formatIdr } from './invoicing.constants';
import { TaxSnapshot, snapshotOfLine } from '../../core/taxes/tax-amounts';

type Db = Prisma.TransactionClient | PrismaService;
export type OrderKind = 'sales' | 'purchase';

export interface OrderLineInfo {
  id: string;
  productId: string | null;
  productName: string;
  productSku: string | null;
  productType: string | null;
  purchasePolicy: 'ORDERED' | 'RECEIVED';
  description: string | null;
  quantity: Prisma.Decimal;
  uomId: string;
  uomName: string;
  unitPrice: Prisma.Decimal;
  discountPercent: Prisma.Decimal;
  uomFactor: Prisma.Decimal;
  baseFactor: Prisma.Decimal | null;
  /** The order line's tax snapshot, carried onto invoice lines (Phase 17.2) */
  tax: TaxSnapshot;
  /** Analytic tags of a purchase order line, copied onto the vendor bill line (Phase 18.8) */
  analyticDistribution: Record<string, number> | null;
}

const ACTIVE = ['DRAFT', 'POSTED'] as const;
const POSTED = ['POSTED'] as const;

/**
 * Order-linked quantity and amount rules shared by draft generation and posting.
 * Reads Sales/Purchase/Inventory tables but never writes them.
 */
@Injectable()
export class OrderQuantitiesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repo: InvoicingRepository,
  ) {}

  async orderLines(db: Db, kind: OrderKind, orderId: string): Promise<OrderLineInfo[]> {
    const include = {
      product: {
        select: {
          productType: true,
          purchasePolicy: true,
          baseUom: { select: { conversionFactor: true } },
        },
      },
      uom: { select: { conversionFactor: true } },
    } as const;
    const lines = kind === 'sales'
      ? await db.salesOrderLine.findMany({ where: { salesOrderId: orderId, lineType: 'PRODUCT' }, include, orderBy: { sequence: 'asc' } })
      : await db.purchaseOrderLine.findMany({ where: { purchaseOrderId: orderId }, include, orderBy: { sequence: 'asc' } });
    const productLines = lines.filter((l: any) => l.uomId && l.uom);
    return productLines.map((l: any) => ({
      id: l.id,
      productId: l.productId,
      productName: l.productNameSnapshot,
      productSku: l.productSkuSnapshot,
      productType: l.product?.productType ?? null,
      purchasePolicy: (l.product?.purchasePolicy ?? 'ORDERED') as 'ORDERED' | 'RECEIVED',
      description: l.description,
      quantity: l.quantity,
      uomId: l.uomId!,
      uomName: l.uomNameSnapshot ?? '',
      unitPrice: l.unitPrice,
      discountPercent: l.discountPercent,
      uomFactor: l.uom!.conversionFactor,
      baseFactor: l.product?.baseUom.conversionFactor ?? null,
      tax: snapshotOfLine(l),
      analyticDistribution: readDistribution(l.analyticDistribution),
    }));
  }

  /** Invoiced quantity per order line: regular documents in `statuses` minus posted credit notes. */
  async invoicedQuantities(db: Db, kind: OrderKind, lineIds: string[], statuses: readonly ('DRAFT' | 'POSTED')[], excludeInvoiceId?: string) {
    const [invoiceType, creditType] = kind === 'sales' ? (['CUSTOMER_INVOICE', 'CUSTOMER_CREDIT_NOTE'] as const) : (['VENDOR_BILL', 'VENDOR_CREDIT_NOTE'] as const);
    const result = new Map<string, Prisma.Decimal>();
    if (lineIds.length === 0) return result;
    const lineFilter: Prisma.InvoiceLineWhereInput = kind === 'sales' ? { salesOrderLineId: { in: lineIds } } : { purchaseOrderLineId: { in: lineIds } };
    const rows = await db.invoiceLine.findMany({
      where: {
        ...lineFilter,
        lineKind: 'PRODUCT',
        ...(excludeInvoiceId ? { invoiceId: { not: excludeInvoiceId } } : {}),
        OR: [
          { invoice: { documentType: invoiceType, isDownPayment: false, status: { in: [...statuses] } } },
          { invoice: { documentType: creditType, isDownPayment: false, status: 'POSTED' } },
        ],
      },
      select: { salesOrderLineId: true, purchaseOrderLineId: true, quantity: true, invoice: { select: { documentType: true } } },
    });
    for (const r of rows) {
      const key = (kind === 'sales' ? r.salesOrderLineId : r.purchaseOrderLineId)!;
      const signed = r.invoice.documentType === creditType ? r.quantity.neg() : r.quantity;
      result.set(key, (result.get(key) ?? ZERO).add(signed));
    }
    return result;
  }

  /** Quantity actually delivered/received by completed Inventory operations, in the order line's unit. */
  async shippedQuantities(db: Db, kind: OrderKind, lines: OrderLineInfo[]): Promise<Map<string, Prisma.Decimal>> {
    const result = new Map<string, Prisma.Decimal>();
    const goods = lines.filter((l) => l.productType === 'GOODS' && l.baseFactor);
    if (goods.length === 0) return result;
    const col = Prisma.raw(kind === 'sales' ? 'l."salesOrderLineId"' : 'l."purchaseOrderLineId"');
    const rows = await db.$queryRaw<Array<{ lineId: string; qty: Prisma.Decimal }>>`
      SELECT ${col} AS "lineId", SUM(CASE WHEN o."returnOfId" IS NOT NULL THEN -m."baseQuantity" ELSE m."baseQuantity" END) AS qty
      FROM mod_inventory_movements m
      JOIN mod_inventory_operation_lines l ON l.id = m."operationLineId"
      JOIN mod_inventory_operations o ON o.id = m."operationId"
      WHERE ${col} IN (${Prisma.join(goods.map((g) => g.id))})
      GROUP BY ${col}`;
    for (const r of rows) {
      const line = goods.find((g) => g.id === r.lineId)!;
      result.set(r.lineId, new Prisma.Decimal(r.qty).mul(line.baseFactor!).div(line.uomFactor).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP));
    }
    return result;
  }

  async inventoryInstalled(db: Db, tenantId: string): Promise<boolean> {
    const inst = await db.moduleInstallation.findUnique({ where: { tenantId_moduleId: { tenantId, moduleId: 'inventory' } }, select: { status: true } });
    return inst?.status === 'INSTALLED';
  }

  /** Net product amount of regular customer invoices for a sales order. */
  async regularInvoicedAmount(db: Db, salesOrderId: string, statuses: readonly ('DRAFT' | 'POSTED')[], excludeInvoiceId?: string) {
    const [invoiced, credited] = await Promise.all([
      db.invoiceLine.aggregate({
        where: { lineKind: 'PRODUCT', invoice: { salesOrderId, documentType: 'CUSTOMER_INVOICE', isDownPayment: false, status: { in: [...statuses] }, ...(excludeInvoiceId ? { id: { not: excludeInvoiceId } } : {}) } },
        _sum: { totalAmount: true },
      }),
      db.invoiceLine.aggregate({
        where: { lineKind: 'PRODUCT', invoice: { salesOrderId, documentType: 'CUSTOMER_CREDIT_NOTE', isDownPayment: false, status: 'POSTED' } },
        _sum: { totalAmount: true },
      }),
    ]);
    return (invoiced._sum.totalAmount ?? ZERO).sub(credited._sum.totalAmount ?? ZERO);
  }

  /** Net down-payment amount invoiced for a sales order. */
  async downPaymentAmount(db: Db, salesOrderId: string, statuses: readonly ('DRAFT' | 'POSTED')[], excludeInvoiceId?: string) {
    const [invoiced, credited] = await Promise.all([
      db.invoice.aggregate({
        where: { salesOrderId, documentType: 'CUSTOMER_INVOICE', isDownPayment: true, status: { in: [...statuses] }, ...(excludeInvoiceId ? { id: { not: excludeInvoiceId } } : {}) },
        _sum: { totalAmount: true },
      }),
      db.invoice.aggregate({ where: { salesOrderId, documentType: 'CUSTOMER_CREDIT_NOTE', isDownPayment: true, status: 'POSTED' }, _sum: { totalAmount: true } }),
    ]);
    return (invoiced._sum.totalAmount ?? ZERO).sub(credited._sum.totalAmount ?? ZERO);
  }

  /**
   * Down-payment value still standing on the order: each active DP minus its posted credit notes
   * and minus what final invoices already deducted (deducted amounts are counted in regular invoices).
   */
  async undeductedDownPayments(db: Db, salesOrderId: string, statuses: readonly ('DRAFT' | 'POSTED')[], excludeInvoiceId?: string) {
    const dps = await db.invoice.findMany({
      where: { salesOrderId, documentType: 'CUSTOMER_INVOICE', isDownPayment: true, status: { in: [...statuses] }, ...(excludeInvoiceId ? { id: { not: excludeInvoiceId } } : {}) },
      select: { id: true, totalAmount: true },
    });
    let total = ZERO;
    for (const dp of dps) {
      const credited = await db.invoice.aggregate({ where: { reversedInvoiceId: dp.id, status: 'POSTED' }, _sum: { totalAmount: true } });
      total = total.add(dp.totalAmount.sub(credited._sum.totalAmount ?? ZERO).sub(await this.deductedAmount(db, dp.id)));
    }
    return total;
  }

  /** Amount of a down payment already deducted by non-cancelled invoices (net of posted credit notes). */
  async deductedAmount(db: Db, downPaymentId: string, excludeInvoiceId?: string) {
    const rows = await db.invoiceLine.findMany({
      where: {
        downPaymentInvoiceId: downPaymentId,
        lineKind: 'DOWN_PAYMENT_DEDUCTION',
        ...(excludeInvoiceId ? { invoiceId: { not: excludeInvoiceId } } : {}),
        OR: [
          { invoice: { documentType: 'CUSTOMER_INVOICE', status: { in: [...ACTIVE] } } },
          { invoice: { documentType: 'CUSTOMER_CREDIT_NOTE', status: 'POSTED' } },
        ],
      },
      select: { totalAmount: true, invoice: { select: { documentType: true } } },
    });
    // Deduction lines are negative on invoices; a posted credit note gives the deduction back
    return rows.reduce((acc, r) => (r.invoice.documentType === 'CUSTOMER_INVOICE' ? acc.sub(r.totalAmount) : acc.add(r.totalAmount)), ZERO);
  }

  /** Re-validate order-linked rules at posting time. The caller holds the invoice lock; this locks the order. */
  async assertPostable(tx: Prisma.TransactionClient, actor: { tenantId: string; companyId: string }, inv: Invoice & { lines: InvoiceLine[] }) {
    const kind: OrderKind = inv.salesOrderId ? 'sales' : 'purchase';
    const orderId = (inv.salesOrderId ?? inv.purchaseOrderId)!;
    const isCredit = inv.documentType === 'CUSTOMER_CREDIT_NOTE' || inv.documentType === 'VENDOR_CREDIT_NOTE';
    const order = await this.repo.lockOrder(tx, kind, actor.tenantId, actor.companyId, orderId);
    if (!order) throw new BadRequestException('Source order not found');
    if (isCredit) return;
    if (order.status !== 'CONFIRMED') throw new BadRequestException('The source order is no longer CONFIRMED');

    if (inv.isDownPayment) {
      const so = await tx.salesOrder.findUniqueOrThrow({ where: { id: orderId }, select: { totalAmount: true } });
      const others = (await this.undeductedDownPayments(tx, orderId, POSTED, inv.id)).add(await this.regularInvoicedAmount(tx, orderId, POSTED));
      if (others.add(inv.totalAmount).gt(so.totalAmount)) {
        throw new BadRequestException(`The down payment ${formatIdr(inv.totalAmount)} exceeds the order amount not yet invoiced ${formatIdr(so.totalAmount.sub(others))}`);
      }
      return;
    }

    const lines = await this.orderLines(tx, kind, orderId);
    const linked = inv.lines.filter((l) => (kind === 'sales' ? l.salesOrderLineId : l.purchaseOrderLineId));
    const lineIds = linked.map((l) => (kind === 'sales' ? l.salesOrderLineId : l.purchaseOrderLineId)!);
    const invoiced = await this.invoicedQuantities(tx, kind, lineIds, POSTED, inv.id);
    const invInstalled = await this.inventoryInstalled(tx, actor.tenantId);
    const needsShipped =
      (inv.invoicingBasis && inv.invoicingBasis !== 'ORDERED') ||
      (kind === 'purchase' && invInstalled && lines.some((l) => l.productType === 'GOODS' && l.purchasePolicy === 'RECEIVED'));
    const shipped = needsShipped ? await this.shippedQuantities(tx, kind, lines) : null;
    const thisDoc = new Map<string, Prisma.Decimal>();
    for (const l of linked) {
      const key = (kind === 'sales' ? l.salesOrderLineId : l.purchaseOrderLineId)!;
      thisDoc.set(key, (thisDoc.get(key) ?? ZERO).add(l.quantity));
    }
    for (const [lineId, qty] of thisDoc) {
      const orderLine = lines.find((l) => l.id === lineId);
      if (!orderLine) throw new BadRequestException('Source order line not found');
      const useShippedForLine =
        orderLine.productType === 'GOODS' &&
        ((inv.invoicingBasis && inv.invoicingBasis !== 'ORDERED') ||
          (kind === 'purchase' && invInstalled && orderLine.purchasePolicy === 'RECEIVED'));
      const cap =
        shipped && useShippedForLine
          ? Prisma.Decimal.min(orderLine.quantity, shipped.get(lineId) ?? ZERO)
          : orderLine.quantity;
      const remaining = cap.sub(invoiced.get(lineId) ?? ZERO);
      if (qty.gt(remaining)) {
        throw new BadRequestException(
          `The quantity of "${orderLine.productName}" exceeds what is left to invoice: ${remaining.toString()} ${orderLine.uomName} left, ${qty.toString()} invoiced`,
        );
      }
    }

    for (const d of inv.lines.filter((l) => l.lineKind === 'DOWN_PAYMENT_DEDUCTION')) {
      const dp = await tx.invoice.findUnique({ where: { id: d.downPaymentInvoiceId! } });
      if (!dp || dp.status !== 'POSTED' || !dp.isDownPayment || dp.salesOrderId !== inv.salesOrderId) {
        throw new BadRequestException('The deducted down payment is invalid or not posted');
      }
      const deducted = await this.deductedAmount(tx, dp.id, inv.id);
      if (deducted.add(d.totalAmount.neg()).gt(dp.totalAmount)) {
        throw new BadRequestException(`The deduction of down payment ${dp.documentNumber} exceeds the remaining down payment amount`);
      }
    }
  }
}
