import { BadRequestException, ConflictException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { BillMatchClass, BillMatchDto, BillMatchLineDto, BillMatchPolicyDto, PageResult, PurchaseOrderMatchDto } from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { PostingHooksService } from '../../core/events/posting-hooks.service';
import { OrderQuantitiesService } from '../invoicing/order-quantities.service';
import { ZERO } from '../invoicing/invoicing.constants';
import { AccountingActor, AccountsService } from './accounts.service';
import { ACCOUNTING_MODULE_ID, utcTimestamp } from './accounting.constants';
import { ApproveMatchDto, QueryMatchingBillsDto, UpdateMatchPolicyDto } from './dto/accounting.dto';

type Db = Prisma.TransactionClient | PrismaService;

interface Policy {
  quantityTolerancePercent: Prisma.Decimal;
  priceTolerancePercent: Prisma.Decimal;
  blockPosting: boolean;
  requirePurchaseOrder: boolean;
}

const DEFAULT_POLICY: Policy = { quantityTolerancePercent: ZERO, priceTolerancePercent: ZERO, blockPosting: true, requirePurchaseOrder: false };
const SEVERITY: BillMatchClass[] = ['MATCHED', 'MISSING_PURCHASE_ORDER', 'PRICE_MISMATCH', 'QUANTITY_MISMATCH', 'MISSING_RECEIPT', 'REVIEW_REQUIRED'];
const q = (v: Prisma.Decimal) => v.toDecimalPlaces(4).toString();

/**
 * Purchase three-way matching (PO line ↔ received quantity ↔ billed quantity) over existing records.
 * Rules are deterministic (docs/phase-12-accounting-plan.md §5). Nothing in Purchase, Inventory or
 * Invoicing is modified; exceptions are approved explicitly and bound to the evaluated situation.
 */
@Injectable()
export class MatchingService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly hooks: PostingHooksService,
    private readonly quantities: OrderQuantitiesService,
    private readonly accounts: AccountsService,
  ) {}

  onModuleInit(): void {
    this.hooks.register('vendor-bill.before-post', async (tx, ctx) => {
      const installed = await tx.moduleInstallation.findUnique({ where: { tenantId_moduleId: { tenantId: ctx.tenantId, moduleId: ACCOUNTING_MODULE_ID } }, select: { status: true } });
      if (installed?.status !== 'INSTALLED') return;
      const policy = await this.policy(tx, ctx.companyId);
      if (!policy.blockPosting) return;
      const result = await this.evaluate(tx, ctx.tenantId, ctx.companyId, ctx.documentId, policy);
      const blocking = result.lines.filter((l) => l.blocking && !l.approved);
      if (blocking.length > 0) {
        throw new BadRequestException(
          `The bill cannot be posted: three-way matching failed (${blocking.map((l) => `${l.productName}: ${l.classification}`).join('; ')}). Review it in Accounting › Bill Matching.`,
        );
      }
    });
  }

  // -------------------------------------------------------------
  // POLICY
  // -------------------------------------------------------------

  async policy(db: Db, companyId: string): Promise<Policy> {
    const p = await db.billMatchPolicy.findUnique({ where: { companyId } });
    return p ?? DEFAULT_POLICY;
  }

  async getPolicy(actor: AccountingActor): Promise<BillMatchPolicyDto> {
    return toPolicyDto(await this.policy(this.prisma, actor.companyId));
  }

  async updatePolicy(actor: AccountingActor, dto: UpdateMatchPolicyDto): Promise<BillMatchPolicyDto> {
    const before = await this.policy(this.prisma, actor.companyId);
    const data = {
      quantityTolerancePercent: new Prisma.Decimal(dto.quantityTolerancePercent),
      priceTolerancePercent: new Prisma.Decimal(dto.priceTolerancePercent),
      blockPosting: dto.blockPosting,
      requirePurchaseOrder: dto.requirePurchaseOrder,
      updatedById: actor.userId,
    };
    const saved = await this.prisma.billMatchPolicy.upsert({
      where: { companyId: actor.companyId },
      create: { tenantId: actor.tenantId, companyId: actor.companyId, ...data },
      update: data,
    });
    await this.accounts.log(actor, 'accounting.matching.policy_updated', saved.id, { before: toPolicyDto(before), after: toPolicyDto(saved) });
    return toPolicyDto(saved);
  }

  // -------------------------------------------------------------
  // EVALUATION
  // -------------------------------------------------------------

  async evaluate(db: Db, tenantId: string, companyId: string, invoiceId: string, policy?: Policy): Promise<BillMatchDto> {
    const bill = await db.invoice.findFirst({
      where: { id: invoiceId, tenantId, companyId, documentType: 'VENDOR_BILL' },
      include: {
        lines: { orderBy: { sequence: 'asc' } },
        purchaseOrder: { select: { id: true, documentNumber: true, status: true, vendorId: true, currencyCode: true } },
        matchApprovals: { include: { approvedBy: { select: { fullName: true } } } },
      },
    });
    if (!bill) throw new NotFoundException('Vendor bill not found');
    const p = policy ?? (await this.policy(db, companyId));
    const po = bill.purchaseOrder;
    const productLines = bill.lines.filter((l) => l.lineKind === 'PRODUCT');

    const poLines = po ? await this.quantities.orderLines(db, 'purchase', po.id) : [];
    const inventory = await this.quantities.inventoryInstalled(db, tenantId);
    // A posted bill is judged as it stood when posted: later receipts and bills never re-open it
    const cutoff = bill.status === 'POSTED' ? bill.postedAt : null;
    const received = po && inventory ? await this.receivedBefore(db, poLines, cutoff) : new Map<string, Prisma.Decimal>();
    const linkedIds = productLines.map((l) => l.purchaseOrderLineId).filter((v): v is string => Boolean(v));
    const billedOthers = await this.billedBefore(db, linkedIds, bill.id, cutoff);

    // Several bill lines may point at the same PO line: compare cumulative quantities
    const thisBill = new Map<string, Prisma.Decimal>();
    for (const l of productLines) {
      if (l.purchaseOrderLineId) thisBill.set(l.purchaseOrderLineId, (thisBill.get(l.purchaseOrderLineId) ?? ZERO).add(l.quantity));
    }

    const lines: BillMatchLineDto[] = productLines.map((l) => {
      const reasons: string[] = [];
      const poLine = l.purchaseOrderLineId ? poLines.find((x) => x.id === l.purchaseOrderLineId) : undefined;
      let classification: BillMatchClass = 'MATCHED';
      let receivedQty: Prisma.Decimal | null = null;
      const others = l.purchaseOrderLineId ? billedOthers.get(l.purchaseOrderLineId) ?? ZERO : ZERO;

      if (!po || !poLine) {
        classification = 'MISSING_PURCHASE_ORDER';
        reasons.push(po ? 'The line is not linked to a purchase order line' : 'The bill is not linked to a purchase order');
      } else {
        const isGoods = poLine.productType === 'GOODS' && inventory;
        receivedQty = isGoods ? received.get(poLine.id) ?? ZERO : null;
        if (bill.partnerId !== po.vendorId) reasons.push('The bill vendor differs from the purchase order vendor');
        if (l.uomId !== poLine.uomId) reasons.push('The bill unit of measure differs from the purchase order unit');
        if (bill.currencyCode !== po.currencyCode) reasons.push('Different currency');
        if (po.status !== 'CONFIRMED') reasons.push(`Pesanan berstatus ${po.status}`);
        if (reasons.length) classification = 'REVIEW_REQUIRED';
        else if (isGoods && receivedQty!.isZero()) {
          classification = 'MISSING_RECEIPT';
          reasons.push('Nothing has been received for this line yet');
        } else {
          const cap = isGoods ? receivedQty! : poLine.quantity;
          const allowed = cap.mul(new Prisma.Decimal(100).add(p.quantityTolerancePercent)).div(100);
          const cumulative = others.add(thisBill.get(poLine.id) ?? ZERO);
          const priceDiff = l.unitPrice.sub(poLine.unitPrice).abs();
          const priceAllowed = poLine.unitPrice.mul(p.priceTolerancePercent).div(100);
          if (cumulative.gt(allowed)) {
            classification = 'QUANTITY_MISMATCH';
            reasons.push(`Total billed ${q(cumulative)} exceeds ${isGoods ? 'received' : 'ordered'} ${q(cap)} ${poLine.uomName}`);
          } else if (priceDiff.gt(priceAllowed) || !l.discountPercent.equals(poLine.discountPercent)) {
            classification = 'PRICE_MISMATCH';
            reasons.push(`Bill price ${l.unitPrice.toFixed(2)} (discount ${l.discountPercent.toFixed(2)}%) differs from the PO price ${poLine.unitPrice.toFixed(2)} (discount ${poLine.discountPercent.toFixed(2)}%)`);
          }
        }
        if (!isGoods && poLine.productType === 'GOODS') reasons.push('Inventory is not installed: quantities are compared with the ordered quantity');
      }

      const blocking = classification !== 'MATCHED' && (classification !== 'MISSING_PURCHASE_ORDER' || p.requirePurchaseOrder);
      const fingerprint = fingerprintOf(classification, l.quantity, l.unitPrice, l.discountPercent, receivedQty, others);
      const approval = bill.matchApprovals.find((a) => a.invoiceLineId === l.id && a.fingerprint === fingerprint) ?? null;
      return {
        invoiceLineId: l.id,
        productName: l.productNameSnapshot,
        purchaseOrderLineId: l.purchaseOrderLineId,
        uomName: l.uomNameSnapshot,
        orderedQuantity: poLine ? q(poLine.quantity) : null,
        receivedQuantity: receivedQty ? q(receivedQty) : null,
        billedOtherQuantity: q(others),
        billQuantity: q(l.quantity),
        purchasePrice: poLine ? poLine.unitPrice.toFixed(2) : null,
        billPrice: l.unitPrice.toFixed(2),
        classification,
        reasons,
        blocking,
        approved: Boolean(approval),
        approval: approval ? { reason: approval.reason, approvedByName: approval.approvedBy?.fullName ?? null, createdAt: approval.createdAt.toISOString() } : null,
      };
    });

    const overall = lines.reduce<BillMatchClass>((worst, l) => (SEVERITY.indexOf(l.classification) > SEVERITY.indexOf(worst) ? l.classification : worst), lines.length ? 'MATCHED' : 'MISSING_PURCHASE_ORDER');
    return {
      invoiceId: bill.id,
      documentNumber: bill.documentNumber,
      status: bill.status,
      vendorName: bill.partnerNameSnapshot,
      purchaseOrderId: po?.id ?? null,
      purchaseOrderNumber: po?.documentNumber ?? null,
      overall,
      blockingCount: lines.filter((l) => l.blocking && !l.approved).length,
      lines,
    };
  }

  /** Quantity received by completed receipts (optionally only movements before `cutoff`), in the PO line unit. */
  private async receivedBefore(db: Db, poLines: Awaited<ReturnType<OrderQuantitiesService['orderLines']>>, cutoff: Date | null) {
    if (!cutoff) return this.quantities.shippedQuantities(db, 'purchase', poLines);
    const result = new Map<string, Prisma.Decimal>();
    const goods = poLines.filter((l) => l.productType === 'GOODS' && l.baseFactor);
    if (goods.length === 0) return result;
    const rows = await db.$queryRaw<Array<{ lineId: string; qty: Prisma.Decimal }>>`
      SELECT l."purchaseOrderLineId" AS "lineId", SUM(CASE WHEN o."returnOfId" IS NOT NULL THEN -m."baseQuantity" ELSE m."baseQuantity" END) AS qty
      FROM mod_inventory_movements m
      JOIN mod_inventory_operation_lines l ON l.id = m."operationLineId"
      JOIN mod_inventory_operations o ON o.id = m."operationId"
      WHERE l."purchaseOrderLineId" IN (${Prisma.join(goods.map((g) => g.id))}) AND m."effectiveAt" < ${utcTimestamp(cutoff)} AND (o.type IN ('DELIVERY', 'RECEIPT') OR (o."returnOfId" IS NOT NULL AND EXISTS (SELECT 1 FROM mod_inventory_operations src WHERE src.id = o."returnOfId" AND src.type IN ('DELIVERY', 'RECEIPT'))))
      GROUP BY l."purchaseOrderLineId"`;
    for (const r of rows) {
      const line = goods.find((g) => g.id === r.lineId)!;
      result.set(r.lineId, new Prisma.Decimal(r.qty).mul(line.baseFactor!).div(line.uomFactor).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP));
    }
    return result;
  }

  /**
   * Quantity billed on other posted bills (net of vendor credit notes). For a posted bill only documents
   * posted before it count, so later bills never change an earlier bill's evaluation or its approvals.
   */
  private async billedBefore(db: Db, lineIds: string[], billId: string, cutoff: Date | null): Promise<Map<string, Prisma.Decimal>> {
    const result = new Map<string, Prisma.Decimal>();
    if (lineIds.length === 0) return result;
    const rows = await db.invoiceLine.findMany({
      where: {
        purchaseOrderLineId: { in: lineIds },
        lineKind: 'PRODUCT',
        invoiceId: { not: billId },
        invoice: { status: 'POSTED', documentType: { in: ['VENDOR_BILL', 'VENDOR_CREDIT_NOTE'] }, ...(cutoff ? { postedAt: { lt: cutoff } } : {}) },
      },
      select: { purchaseOrderLineId: true, quantity: true, invoice: { select: { documentType: true } } },
    });
    for (const r of rows) {
      const signed = r.invoice.documentType === 'VENDOR_CREDIT_NOTE' ? r.quantity.neg() : r.quantity;
      result.set(r.purchaseOrderLineId!, (result.get(r.purchaseOrderLineId!) ?? ZERO).add(signed));
    }
    return result;
  }

  async getBill(actor: AccountingActor, invoiceId: string): Promise<BillMatchDto> {
    return this.evaluate(this.prisma, actor.tenantId, actor.companyId, invoiceId);
  }

  /** Vendor bills linked to purchase orders (bounded page; each bill evaluated server-side). */
  async listBills(actor: AccountingActor, query: QueryMatchingBillsDto): Promise<PageResult<BillMatchDto>> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.InvoiceWhereInput = {
      tenantId: actor.tenantId,
      companyId: actor.companyId,
      documentType: 'VENDOR_BILL',
      status: query.status ? query.status : { in: ['DRAFT', 'POSTED'] },
    };
    const [total, rows] = await Promise.all([
      this.prisma.invoice.count({ where }),
      this.prisma.invoice.findMany({ where, select: { id: true }, orderBy: [{ invoiceDate: 'desc' }, { createdAt: 'desc' }], skip: (page - 1) * limit, take: limit }),
    ]);
    const policy = await this.policy(this.prisma, actor.companyId);
    const items: BillMatchDto[] = [];
    for (const r of rows) items.push(await this.evaluate(this.prisma, actor.tenantId, actor.companyId, r.id, policy));
    return { items, total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) };
  }

  async countDraftsNeedingReview(actor: AccountingActor): Promise<number> {
    const drafts = await this.prisma.invoice.findMany({
      where: { tenantId: actor.tenantId, companyId: actor.companyId, documentType: 'VENDOR_BILL', status: 'DRAFT' },
      select: { id: true },
      take: 50,
    });
    const policy = await this.policy(this.prisma, actor.companyId);
    let count = 0;
    for (const d of drafts) if ((await this.evaluate(this.prisma, actor.tenantId, actor.companyId, d.id, policy)).blockingCount > 0) count++;
    return count;
  }

  /** Approve an exception for the line's current situation; any later change invalidates it. */
  async approve(actor: AccountingActor, dto: ApproveMatchDto): Promise<BillMatchDto> {
    const line = await this.prisma.invoiceLine.findFirst({ where: { id: dto.invoiceLineId, tenantId: actor.tenantId, companyId: actor.companyId }, select: { invoiceId: true } });
    if (!line) throw new NotFoundException('Bill line not found');
    const result = await this.evaluate(this.prisma, actor.tenantId, actor.companyId, line.invoiceId);
    const evaluated = result.lines.find((l) => l.invoiceLineId === dto.invoiceLineId);
    if (!evaluated) throw new BadRequestException('This line is not checked by three-way matching');
    if (evaluated.classification === 'MATCHED') throw new BadRequestException('The line already matches; there is no exception to approve');
    if (evaluated.approved) throw new ConflictException('An exception for this situation is already approved');

    const lineRow = await this.prisma.invoiceLine.findUniqueOrThrow({ where: { id: dto.invoiceLineId } });
    const fingerprint = fingerprintOf(
      evaluated.classification,
      lineRow.quantity,
      lineRow.unitPrice,
      lineRow.discountPercent,
      evaluated.receivedQuantity === null ? null : new Prisma.Decimal(evaluated.receivedQuantity),
      new Prisma.Decimal(evaluated.billedOtherQuantity),
    );
    try {
      await this.prisma.billMatchApproval.create({
        data: {
          tenantId: actor.tenantId,
          companyId: actor.companyId,
          invoiceId: line.invoiceId,
          invoiceLineId: dto.invoiceLineId,
          classification: evaluated.classification,
          fingerprint,
          reason: dto.reason.trim(),
          approvedById: actor.userId,
        },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new ConflictException('An exception for this situation is already approved');
      throw err;
    }
    await this.accounts.log(actor, 'accounting.matching.exception_approved', line.invoiceId, {
      invoiceLineId: dto.invoiceLineId,
      classification: evaluated.classification,
      reason: dto.reason.trim(),
    });
    return this.getBill(actor, line.invoiceId);
  }

  async purchaseOrder(actor: AccountingActor, purchaseOrderId: string): Promise<PurchaseOrderMatchDto> {
    const po = await this.prisma.purchaseOrder.findFirst({ where: { id: purchaseOrderId, tenantId: actor.tenantId, companyId: actor.companyId }, select: { id: true } });
    if (!po) throw new NotFoundException('Purchase order not found');
    const poLines = await this.quantities.orderLines(this.prisma, 'purchase', po.id);
    const inventory = await this.quantities.inventoryInstalled(this.prisma, actor.tenantId);
    const received = inventory ? await this.quantities.shippedQuantities(this.prisma, 'purchase', poLines) : null;
    const billed = await this.quantities.invoicedQuantities(this.prisma, 'purchase', poLines.map((l) => l.id), ['POSTED']);
    const bills = await this.prisma.invoice.findMany({
      where: { companyId: actor.companyId, purchaseOrderId: po.id, documentType: 'VENDOR_BILL', status: { not: 'CANCELLED' } },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
    });
    const evaluated = [];
    for (const b of bills) evaluated.push(await this.evaluate(this.prisma, actor.tenantId, actor.companyId, b.id));
    const anyBlocking = evaluated.some((e) => e.blockingCount > 0);
    const fullyBilled = poLines.every((l) => (billed.get(l.id) ?? ZERO).gte(l.quantity));
    return {
      purchaseOrderId: po.id,
      status: evaluated.length === 0 ? 'NOT_BILLED' : anyBlocking ? 'NEEDS_REVIEW' : fullyBilled ? 'MATCHED' : 'PARTIAL',
      bills: evaluated.map((e) => ({ invoiceId: e.invoiceId, documentNumber: e.documentNumber, overall: e.overall })),
      lines: poLines.map((l) => ({
        purchaseOrderLineId: l.id,
        productName: l.productName,
        ordered: q(l.quantity),
        received: received && l.productType === 'GOODS' ? q(received.get(l.id) ?? ZERO) : null,
        billed: q(billed.get(l.id) ?? ZERO),
      })),
    };
  }
}

function fingerprintOf(cls: string, qty: Prisma.Decimal, price: Prisma.Decimal, discount: Prisma.Decimal, received: Prisma.Decimal | null, others: Prisma.Decimal): string {
  return [cls, q(qty), price.toFixed(2), discount.toFixed(2), received === null ? '-' : q(received), q(others)].join('|');
}

function toPolicyDto(p: Policy): BillMatchPolicyDto {
  return {
    quantityTolerancePercent: new Prisma.Decimal(p.quantityTolerancePercent).toFixed(2),
    priceTolerancePercent: new Prisma.Decimal(p.priceTolerancePercent).toFixed(2),
    blockPosting: p.blockPosting,
    requirePurchaseOrder: p.requirePurchaseOrder,
  };
}
