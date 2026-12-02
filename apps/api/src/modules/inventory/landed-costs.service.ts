import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { CostingMethod, LandedCostSplitMethod, Prisma } from '@prisma/client';
import type {
  LandedCostAdjustmentDto,
  LandedCostDetailDto,
  LandedCostEligibleOperationDto,
  LandedCostLineDto,
  LandedCostListItemDto,
  PaginatedResult,
} from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { jakartaDay } from '../../common/date-range';
import { AuditService } from '../../core/audit/audit.service';
import { ZERO, isControlRole, lineUntaxed } from '../invoicing/invoicing.constants';
import { LedgerService, PostingLine } from '../invoicing/ledger.service';
import { StockLedgerRepository } from './stock-ledger.repository';
import type { InventoryActor } from './stock-operations.service';
import type { CreateLandedCostDto, LandedCostLineDto as LineInput, QueryEligibleOperationsDto, QueryLandedCostsDto, UpdateLandedCostDto } from './dto/landed-costs.dto';

const D = (v: unknown) => new Prisma.Decimal((v ?? 0) as Prisma.Decimal.Value);
const r2 = (d: Prisma.Decimal) => d.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
const CONCURRENCY = 'This landed cost was changed by someone else. Reload it and try again.';
const COSTING_ALLOWED = ['AVCO', 'FIFO'];

/** One receipt line that can take a share of a cost (Odoo "valuation line"). */
interface ValuationRow {
  movementId: string;
  layerId: string;
  productId: string;
  operationId: string;
  quantity: Prisma.Decimal;
  weight: Prisma.Decimal;
  volume: Prisma.Decimal;
  formerCost: Prisma.Decimal;
}

/**
 * Landed costs, ported from Odoo 19 `stock.landed.cost`: extra purchase costs (freight, insurance, customs duty) are
 * split over the lines of received transfers, then posted: the valuation layers and the average cost grow, and the
 * journal entry debits inventory (the share still in stock) and cost of sales (the share already sold) against the
 * cost line account, by default 1310 "Akrual Biaya Masuk (Clearing)", which vendor bill lines of landed cost products use.
 */
@Injectable()
export class LandedCostsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly ledger: LedgerService,
    private readonly stockLedger: StockLedgerRepository,
  ) {}

  // ---------------------------------------------------------------
  // READ
  // ---------------------------------------------------------------

  async findAll(actor: InventoryActor, q: QueryLandedCostsDto): Promise<PaginatedResult<LandedCostListItemDto>> {
    const page = q.page ?? 1;
    const limit = q.limit ?? 20;
    const where: Prisma.LandedCostWhereInput = {
      tenantId: actor.tenantId,
      companyId: actor.companyId,
      ...(q.status ? { status: q.status } : {}),
      ...(q.vendorBillId ? { vendorBillId: q.vendorBillId } : {}),
      ...(q.search
        ? {
            OR: [
              { documentNumber: { contains: q.search, mode: 'insensitive' } },
              { description: { contains: q.search, mode: 'insensitive' } },
              { operations: { some: { operation: { documentNumber: { contains: q.search, mode: 'insensitive' } } } } },
            ],
          }
        : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.landedCost.count({ where }),
      this.prisma.landedCost.findMany({
        where,
        include: { _count: { select: { operations: true } }, vendorBill: { select: { documentNumber: true } } },
        orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return {
      items: rows.map((c) => ({
        id: c.id,
        documentNumber: c.documentNumber,
        date: c.date.toISOString().slice(0, 10),
        status: c.status,
        amountTotal: c.amountTotal.toFixed(2),
        description: c.description,
        vendorBillId: c.vendorBillId,
        vendorBillNumber: c.vendorBill?.documentNumber ?? null,
        operationCount: c._count.operations,
        createdAt: c.createdAt.toISOString(),
      })),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  async get(actor: InventoryActor, id: string): Promise<LandedCostDetailDto> {
    const c = await this.prisma.landedCost.findFirst({
      where: { id, tenantId: actor.tenantId, companyId: actor.companyId },
      include: {
        vendorBill: { select: { documentNumber: true } },
        journalEntry: { select: { entryNumber: true } },
        operations: { include: { operation: { select: { id: true, documentNumber: true, validatedAt: true, partner: { select: { name: true } } } } } },
        lines: { orderBy: { sequence: 'asc' }, include: { product: { select: { name: true } }, account: { select: { code: true, name: true } } } },
        adjustments: {
          orderBy: [{ costLine: { sequence: 'asc' } }, { id: 'asc' }],
          include: {
            costLine: { select: { name: true } },
            product: { select: { name: true } },
            movement: { select: { operation: { select: { documentNumber: true } } } },
          },
        },
      },
    });
    if (!c) throw new NotFoundException('Landed cost not found');

    const defaultAccount = await this.prisma.financialAccount.findFirst({ where: { companyId: actor.companyId, role: 'LANDED_COST_CLEARING' }, select: { code: true, name: true } });
    const defaultLabel = defaultAccount ? `${defaultAccount.code} ${defaultAccount.name}` : '1310 Akrual Biaya Masuk (Clearing)';
    const lines: LandedCostLineDto[] = c.lines.map((l) => ({
      id: l.id,
      sequence: l.sequence,
      productId: l.productId,
      productName: l.product?.name ?? null,
      name: l.name,
      accountId: l.accountId,
      accountLabel: l.account ? `${l.account.code} ${l.account.name}` : defaultLabel,
      amount: l.amount.toFixed(2),
      splitMethod: l.splitMethod,
    }));
    const adjustments: LandedCostAdjustmentDto[] = c.adjustments.map((a) => ({
      id: a.id,
      costLineId: a.costLineId,
      costLineName: a.costLine.name,
      productId: a.productId,
      productName: a.product.name,
      operationNumber: a.movement.operation.documentNumber,
      quantity: a.quantity.toFixed(4),
      weight: a.weight.toFixed(4),
      volume: a.volume.toFixed(4),
      formerCost: a.formerCost.toFixed(2),
      additionalCost: a.additionalCost.toFixed(2),
      finalCost: a.formerCost.add(a.additionalCost).toFixed(2),
    }));
    return {
      id: c.id,
      documentNumber: c.documentNumber,
      date: c.date.toISOString().slice(0, 10),
      status: c.status,
      amountTotal: c.amountTotal.toFixed(2),
      description: c.description,
      vendorBillId: c.vendorBillId,
      vendorBillNumber: c.vendorBill?.documentNumber ?? null,
      operationCount: c.operations.length,
      createdAt: c.createdAt.toISOString(),
      operations: c.operations.map((o) => ({ id: o.operation.id, documentNumber: o.operation.documentNumber, partnerName: o.operation.partner?.name ?? null, validatedAt: o.operation.validatedAt?.toISOString() ?? null })),
      lines,
      adjustments,
      journalEntryId: c.journalEntryId,
      journalEntryNumber: c.journalEntry?.entryNumber ?? null,
      postedAt: c.postedAt?.toISOString() ?? null,
      cancelledAt: c.cancelledAt?.toISOString() ?? null,
      version: c.version,
    };
  }

  /** Done receipts with at least one received line of a product that is valued by average or FIFO cost. */
  async eligibleOperations(actor: InventoryActor, q: QueryEligibleOperationsDto): Promise<LandedCostEligibleOperationDto[]> {
    const ops = await this.prisma.stockOperation.findMany({
      where: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        type: 'RECEIPT',
        status: 'DONE',
        // A customer return is not a purchase receipt; and the receipts of standard-cost products only are no use here (filtered in
        // the query: filtering after the newest 100 left an AVCO or FIFO receipt out whenever 100 standard-cost ones were newer)
        returnOfId: null,
        valuationLayers: { some: { quantity: { gt: 0 }, product: { OR: [{ category: { is: null } }, { category: { costingMethod: { in: COSTING_ALLOWED as unknown as CostingMethod[] } } }] } } },
        ...(q.search ? { OR: [{ documentNumber: { contains: q.search, mode: 'insensitive' } }, { partner: { name: { contains: q.search, mode: 'insensitive' } } }] } : {}),
      },
      select: {
        id: true,
        documentNumber: true,
        validatedAt: true,
        partner: { select: { name: true } },
        valuationLayers: { where: { quantity: { gt: 0 } }, select: { totalValue: true, product: { select: { name: true, category: { select: { costingMethod: true } } } } } },
      },
      orderBy: { validatedAt: 'desc' },
      take: 100,
    });
    return ops
      .map((o) => ({ o, layers: o.valuationLayers.filter((l) => COSTING_ALLOWED.includes(l.product.category?.costingMethod ?? 'AVCO')) }))
      .filter((x) => x.layers.length > 0)
      .map(({ o, layers }) => ({
        id: o.id,
        documentNumber: o.documentNumber,
        partnerName: o.partner?.name ?? null,
        validatedAt: o.validatedAt?.toISOString() ?? null,
        productSummary: layers.map((l) => l.product.name).slice(0, 3).join(', ') + (layers.length > 3 ? ` +${layers.length - 3}` : ''),
        value: layers.reduce((s, l) => s.add(l.totalValue), ZERO).toFixed(2),
      }));
  }

  // ---------------------------------------------------------------
  // WRITE (draft)
  // ---------------------------------------------------------------

  async create(actor: InventoryActor, dto: CreateLandedCostDto): Promise<LandedCostDetailDto> {
    await this.assertOperations(actor, dto.operationIds);
    await this.assertLines(actor, dto.lines);
    const id = await this.prisma.$transaction(async (tx) => {
      const documentNumber = await this.nextNumber(tx, actor);
      const created = await tx.landedCost.create({
        data: {
          tenantId: actor.tenantId,
          companyId: actor.companyId,
          documentNumber,
          date: this.dateOf(dto.date),
          description: dto.description?.trim() || null,
          amountTotal: this.totalOf(dto.lines),
          createdById: actor.userId,
          operations: { create: dto.operationIds.map((operationId) => ({ operationId })) },
          lines: { create: this.lineData(actor, dto.lines) },
        },
      });
      return created.id;
    });
    await this.log(actor, 'inventory.landed-cost.created', id, {});
    return this.get(actor, id);
  }

  /** What the vendor bill screen needs: does the bill carry landed cost lines, and which landed costs exist for it. */
  async billStatus(actor: InventoryActor, invoiceId: string): Promise<{ invoiceId: string; eligibleLineCount: number; landedCosts: LandedCostListItemDto[] }> {
    const bill = await this.prisma.invoice.findFirst({
      where: { id: invoiceId, tenantId: actor.tenantId, companyId: actor.companyId, documentType: { in: ['VENDOR_BILL', 'VENDOR_CREDIT_NOTE'] } },
      select: { id: true, lines: { select: { product: { select: { landedCostOk: true } } } } },
    });
    if (!bill) throw new NotFoundException('Vendor bill not found');
    const landedCosts = (await this.findAll(actor, { vendorBillId: invoiceId, limit: 50 })).items;
    return { invoiceId, eligibleLineCount: bill.lines.filter((l) => l.product?.landedCostOk).length, landedCosts };
  }

  /** Odoo "Create Landed Costs" on a vendor bill: one cost line per bill line of a landed cost product. */
  async createFromBill(actor: InventoryActor, invoiceId: string): Promise<LandedCostDetailDto> {
    const bill = await this.prisma.invoice.findFirst({
      where: { id: invoiceId, tenantId: actor.tenantId, companyId: actor.companyId, documentType: { in: ['VENDOR_BILL', 'VENDOR_CREDIT_NOTE'] }, status: { not: 'CANCELLED' } },
      include: { lines: { orderBy: { sequence: 'asc' }, include: { product: { select: { id: true, name: true, landedCostOk: true, landedCostSplitMethod: true } } } } },
    });
    if (!bill) throw new NotFoundException('Vendor bill not found');
    const existing = await this.prisma.landedCost.count({ where: { vendorBillId: invoiceId, status: { not: 'CANCELLED' } } });
    if (existing > 0) throw new ConflictException('A landed cost already exists for this vendor bill');
    const costLines = bill.lines.filter((l) => l.product?.landedCostOk);
    if (costLines.length === 0) throw new BadRequestException('This bill has no line with a landed cost product');
    const sign = bill.documentType === 'VENDOR_CREDIT_NOTE' ? -1 : 1;

    const id = await this.prisma.$transaction(async (tx) => {
      const created = await tx.landedCost.create({
        data: {
          tenantId: actor.tenantId,
          companyId: actor.companyId,
          documentNumber: await this.nextNumber(tx, actor),
          date: this.dateOf(bill.invoiceDate.toISOString()),
          description: bill.documentNumber ? `Vendor bill ${bill.documentNumber}` : null,
          amountTotal: costLines.reduce((s, l) => s.add(r2(lineUntaxed(l).mul(sign))), ZERO),
          vendorBillId: bill.id,
          createdById: actor.userId,
          lines: {
            create: costLines.map((l, i) => ({
              tenantId: actor.tenantId,
              companyId: actor.companyId,
              sequence: i + 1,
              productId: l.productId,
              name: l.product!.name,
              amount: r2(lineUntaxed(l).mul(sign)),
              splitMethod: l.product!.landedCostSplitMethod ?? 'EQUAL',
            })),
          },
        },
      });
      return created.id;
    });
    await this.log(actor, 'inventory.landed-cost.created', id, { vendorBillId: invoiceId });
    return this.get(actor, id);
  }

  async update(actor: InventoryActor, id: string, dto: UpdateLandedCostDto): Promise<LandedCostDetailDto> {
    const existing = await this.draft(actor, id);
    if (existing.version !== dto.version) throw new ConflictException(CONCURRENCY);
    if (dto.operationIds) await this.assertOperations(actor, dto.operationIds);
    if (dto.lines) await this.assertLines(actor, dto.lines);
    await this.prisma.$transaction(async (tx) => {
      // New transfers or cost lines invalidate the computed adjustments (Odoo asks for a new Compute)
      if (dto.operationIds || dto.lines) await tx.landedCostAdjustment.deleteMany({ where: { costId: id } });
      if (dto.operationIds) {
        await tx.landedCostOperation.deleteMany({ where: { costId: id } });
        await tx.landedCostOperation.createMany({ data: dto.operationIds.map((operationId) => ({ costId: id, operationId })) });
      }
      if (dto.lines) {
        await tx.landedCostLine.deleteMany({ where: { costId: id } });
        await tx.landedCostLine.createMany({ data: this.lineData(actor, dto.lines).map((l) => ({ ...l, costId: id })) });
      }
      const res = await tx.landedCost.updateMany({
        where: { id, version: dto.version, status: 'DRAFT' },
        data: {
          ...(dto.date ? { date: this.dateOf(dto.date) } : {}),
          ...(dto.description !== undefined ? { description: dto.description?.trim() || null } : {}),
          ...(dto.lines ? { amountTotal: this.totalOf(dto.lines) } : {}),
          version: { increment: 1 },
        },
      });
      if (res.count === 0) throw new ConflictException(CONCURRENCY);
    });
    await this.log(actor, 'inventory.landed-cost.updated', id, {});
    return this.get(actor, id);
  }

  async remove(actor: InventoryActor, id: string): Promise<void> {
    await this.draft(actor, id, 'Only a draft landed cost can be deleted');
    await this.prisma.landedCost.delete({ where: { id } });
    await this.log(actor, 'inventory.landed-cost.deleted', id, {});
  }

  /** Odoo "Cancel": only a draft; a posted cost is reversed with a negative landed cost instead. */
  async cancel(actor: InventoryActor, id: string, version: number): Promise<LandedCostDetailDto> {
    const c = await this.prisma.landedCost.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId } });
    if (!c) throw new NotFoundException('Landed cost not found');
    if (c.status === 'POSTED') {
      throw new BadRequestException('Validated landed costs cannot be cancelled, but you can create a negative landed cost to reverse them');
    }
    if (c.status === 'CANCELLED') throw new ConflictException('This landed cost is already cancelled');
    const res = await this.prisma.landedCost.updateMany({
      where: { id, version, status: 'DRAFT' },
      data: { status: 'CANCELLED', cancelledAt: new Date(), version: { increment: 1 } },
    });
    if (res.count === 0) throw new ConflictException(CONCURRENCY);
    await this.log(actor, 'inventory.landed-cost.cancelled', id, {});
    return this.get(actor, id);
  }

  // ---------------------------------------------------------------
  // COMPUTE (Odoo compute_landed_cost)
  // ---------------------------------------------------------------

  async compute(actor: InventoryActor, id: string): Promise<LandedCostDetailDto> {
    await this.draft(actor, id);
    await this.prisma.$transaction(async (tx) => {
      await this.computeInTx(tx, actor, id);
    });
    await this.log(actor, 'inventory.landed-cost.computed', id, {});
    return this.get(actor, id);
  }

  private async computeInTx(tx: Prisma.TransactionClient, actor: InventoryActor, id: string): Promise<void> {
    const cost = await tx.landedCost.findUniqueOrThrow({ where: { id }, include: { lines: { orderBy: { sequence: 'asc' } }, operations: true } });
    const rows = await this.valuationRows(tx, actor, cost.operations.map((o) => o.operationId));
    if (rows.length === 0) {
      throw new BadRequestException('You cannot apply landed costs on the chosen transfers. They need received products valued by average or FIFO cost.');
    }
    await tx.landedCostAdjustment.deleteMany({ where: { costId: id } });

    const totals = rows.reduce(
      (t, r) => ({ qty: t.qty.add(r.quantity), weight: t.weight.add(r.weight), volume: t.volume.add(r.volume), cost: t.cost.add(r.formerCost) }),
      { qty: ZERO, weight: ZERO, volume: ZERO, cost: ZERO },
    );

    const data: Prisma.LandedCostAdjustmentCreateManyInput[] = [];
    for (const line of cost.lines) {
      const method = line.splitMethod;
      // Same fallbacks as Odoo: a method whose total is zero falls back to an equal split
      const share = (r: ValuationRow): Prisma.Decimal => {
        if (method === 'BY_QUANTITY' && totals.qty.gt(0)) return line.amount.mul(r.quantity).div(totals.qty);
        if (method === 'BY_WEIGHT' && totals.weight.gt(0)) return line.amount.mul(r.weight).div(totals.weight);
        if (method === 'BY_VOLUME' && totals.volume.gt(0)) return line.amount.mul(r.volume).div(totals.volume);
        if (method === 'BY_CURRENT_COST' && totals.cost.gt(0)) return line.amount.mul(r.formerCost).div(totals.cost);
        return line.amount.div(rows.length);
      };
      const values = rows.map((r) => r2(share(r)));
      // Rounding difference goes to the last line so the shares add up to the cost exactly
      const diff = line.amount.sub(values.reduce((s, v) => s.add(v), ZERO));
      if (!diff.isZero()) values[values.length - 1] = values[values.length - 1]!.add(diff);
      rows.forEach((r, i) =>
        data.push({
          tenantId: actor.tenantId,
          companyId: actor.companyId,
          costId: id,
          costLineId: line.id,
          movementId: r.movementId,
          layerId: r.layerId,
          productId: r.productId,
          quantity: r.quantity,
          weight: r.weight,
          volume: r.volume,
          formerCost: r.formerCost,
          additionalCost: values[i]!,
        }),
      );
    }
    await tx.landedCostAdjustment.createMany({ data });
  }

  /** Received lines of the chosen transfers: their valuation layers, for products with average or FIFO costing. */
  private async valuationRows(tx: Prisma.TransactionClient, actor: InventoryActor, operationIds: string[]): Promise<ValuationRow[]> {
    if (operationIds.length === 0) return [];
    const layers = await tx.stockValuationLayer.findMany({
      where: { tenantId: actor.tenantId, companyId: actor.companyId, operationId: { in: operationIds }, quantity: { gt: 0 } },
      include: { product: { select: { weight: true, volume: true, category: { select: { costingMethod: true } } } } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return layers
      .filter((l) => COSTING_ALLOWED.includes(l.product.category?.costingMethod ?? 'AVCO'))
      .map((l) => ({
        movementId: l.movementId,
        layerId: l.id,
        productId: l.productId,
        operationId: l.operationId,
        quantity: l.quantity,
        weight: l.quantity.mul(l.product.weight),
        volume: l.quantity.mul(l.product.volume),
        formerCost: l.totalValue,
      }));
  }

  // ---------------------------------------------------------------
  // VALIDATE (Odoo button_validate)
  // ---------------------------------------------------------------

  async validate(actor: InventoryActor, id: string, version: number): Promise<LandedCostDetailDto> {
    await this.prisma.$transaction(
      async (tx) => {
        const head = await tx.landedCost.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId }, include: { operations: true } });
        if (!head) throw new NotFoundException('Landed cost not found');
        if (head.status !== 'DRAFT') throw new BadRequestException('Only draft landed costs can be validated');
        if (head.version !== version) throw new ConflictException(CONCURRENCY);
        if (head.operations.length === 0) throw new BadRequestException('Select the transfers these additional costs apply to');

        // Products are locked like stock operations are, so no receipt or delivery is valued meanwhile
        const preLayers = await tx.stockValuationLayer.findMany({ where: { operationId: { in: head.operations.map((o) => o.operationId) } }, select: { productId: true } });
        await this.stockLedger.lockProducts(tx, actor.companyId, preLayers.map((l) => l.productId));

        // Compute when nothing was computed yet; refuse when the computed rows no longer match the cost lines
        if ((await tx.landedCostAdjustment.count({ where: { costId: id } })) === 0) await this.computeInTx(tx, actor, id);
        const cost = await tx.landedCost.findUniqueOrThrow({
          where: { id },
          include: { lines: true, adjustments: { include: { product: { select: { name: true, category: { select: { valuationMode: true, costingMethod: true } } } }, layer: true } } },
        });
        this.assertSums(cost.lines, cost.adjustments, cost.amountTotal);

        const now = new Date();
        const remaining = await this.remainingByLayer(tx, actor, cost.adjustments.map((a) => a.layer));

        // 1. Valuation layers, movements and the average cost
        const perLayer = new Map<string, Prisma.Decimal>();
        for (const a of cost.adjustments) perLayer.set(a.layerId, (perLayer.get(a.layerId) ?? ZERO).add(a.additionalCost));
        const stockShareByProduct = new Map<string, Prisma.Decimal>();
        const layers = new Map(cost.adjustments.map((a) => [a.layerId, a.layer]));
        for (const [layerId, added] of perLayer) {
          const layer = layers.get(layerId)!;
          const newTotal = layer.totalValue.add(added);
          const newUnit = layer.quantity.gt(0) ? newTotal.div(layer.quantity).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP) : layer.unitCost;
          await tx.stockValuationLayer.update({ where: { id: layerId }, data: { totalValue: newTotal, unitCost: newUnit, landedCostAmount: layer.landedCostAmount.add(added) } });
          await tx.stockMovement.update({ where: { id: layer.movementId }, data: { unitCost: newUnit, totalValue: newTotal } });
        }
        for (const a of cost.adjustments) {
          const rem = remaining.get(a.layerId) ?? ZERO;
          const stockShare = a.layer.quantity.gt(0) ? r2(a.additionalCost.mul(Prisma.Decimal.min(rem, a.layer.quantity)).div(a.layer.quantity)) : ZERO;
          await tx.landedCostAdjustment.update({ where: { id: a.id }, data: { remainingQty: rem } });
          stockShareByProduct.set(a.productId, (stockShareByProduct.get(a.productId) ?? ZERO).add(stockShare));
        }
        await this.refreshAverageCosts(tx, actor, stockShareByProduct, cost.adjustments);

        // 2. Journal entry (perpetual valuation only)
        let journalEntryId: string | null = null;
        const lines = await this.postingLines(tx, actor, cost, remaining);
        if (lines.length >= 2) {
          const invoicing = await tx.moduleInstallation.findUnique({ where: { tenantId_moduleId: { tenantId: actor.tenantId, moduleId: 'invoicing' } }, select: { status: true } });
          if (invoicing?.status === 'INSTALLED') {
            const journal = await this.ledger.journalByCode(tx, actor.companyId, 'STK');
            journalEntryId = await this.ledger.post(tx, {
              tenantId: actor.tenantId,
              companyId: actor.companyId,
              journalId: journal.id,
              sourceKey: `landed-cost:${id}`,
              date: cost.date,
              reference: head.documentNumber,
              createdById: actor.userId,
              lines,
            });
          }
        }

        const res = await tx.landedCost.updateMany({
          where: { id, version, status: 'DRAFT' },
          data: { status: 'POSTED', postedAt: now, postedById: actor.userId, journalEntryId, version: { increment: 1 } },
        });
        if (res.count === 0) throw new ConflictException(CONCURRENCY);
      },
      { isolationLevel: 'Serializable', timeout: 30_000 },
    );
    await this.log(actor, 'inventory.landed-cost.posted', id, {});
    return this.get(actor, id);
  }

  /** Every cost line must be fully spread, and the spread must equal the total (Odoo `_check_sum`). */
  private assertSums(
    lines: Array<{ id: string; amount: Prisma.Decimal }>,
    adjustments: Array<{ costLineId: string; additionalCost: Prisma.Decimal }>,
    total: Prisma.Decimal,
  ): void {
    const byLine = new Map<string, Prisma.Decimal>();
    for (const a of adjustments) byLine.set(a.costLineId, (byLine.get(a.costLineId) ?? ZERO).add(a.additionalCost));
    const sum = adjustments.reduce((s, a) => s.add(a.additionalCost), ZERO);
    if (!sum.equals(total) || lines.some((l) => !(byLine.get(l.id) ?? ZERO).equals(l.amount))) {
      throw new BadRequestException('Cost and adjustment lines do not match. Compute the landed cost again.');
    }
  }

  /**
   * Quantity of each receipt layer still in stock. FIFO products track it on the layer; for average cost the stock on
   * hand is assigned to the newest receipts first (the oldest are assumed sold first).
   */
  private async remainingByLayer(
    tx: Prisma.TransactionClient,
    actor: InventoryActor,
    layers: Array<{ id: string; productId: string; remainingQty: Prisma.Decimal }>,
  ): Promise<Map<string, Prisma.Decimal>> {
    const result = new Map<string, Prisma.Decimal>();
    const productIds = Array.from(new Set(layers.map((l) => l.productId)));
    const products = await tx.product.findMany({ where: { id: { in: productIds } }, select: { id: true, category: { select: { costingMethod: true } } } });
    const method = new Map(products.map((p) => [p.id, p.category?.costingMethod ?? 'AVCO']));
    for (const productId of productIds) {
      if (method.get(productId) === 'FIFO') {
        for (const l of layers.filter((x) => x.productId === productId)) result.set(l.id, l.remainingQty);
        continue;
      }
      const all = await tx.stockValuationLayer.findMany({
        where: { tenantId: actor.tenantId, companyId: actor.companyId, productId },
        select: { id: true, quantity: true },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      });
      let onHand = all.reduce((s, l) => s.add(l.quantity), ZERO);
      for (const l of all) {
        if (l.quantity.lte(0)) continue;
        const take = Prisma.Decimal.max(ZERO, Prisma.Decimal.min(l.quantity, onHand));
        result.set(l.id, take);
        onHand = onHand.sub(take);
      }
    }
    return result;
  }

  private async refreshAverageCosts(
    tx: Prisma.TransactionClient,
    actor: InventoryActor,
    stockShareByProduct: Map<string, Prisma.Decimal>,
    adjustments: Array<{ productId: string; layer: { unitCost: Prisma.Decimal } }>,
  ): Promise<void> {
    const products = await tx.product.findMany({ where: { id: { in: Array.from(stockShareByProduct.keys()) } }, select: { id: true, averageCost: true, category: { select: { costingMethod: true } } } });
    for (const p of products) {
      const share = stockShareByProduct.get(p.id) ?? ZERO;
      if (p.category?.costingMethod === 'FIFO') {
        const open = await tx.stockValuationLayer.findMany({ where: { companyId: actor.companyId, productId: p.id, remainingQty: { gt: 0 } }, select: { remainingQty: true, unitCost: true } });
        const qty = open.reduce((s, l) => s.add(l.remainingQty), ZERO);
        if (qty.gt(0)) {
          const value = open.reduce((s, l) => s.add(l.remainingQty.mul(l.unitCost)), ZERO);
          await tx.product.update({ where: { id: p.id }, data: { averageCost: value.div(qty).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP) } });
        }
        continue;
      }
      // Average cost: the share that is still in stock raises the average by share / quantity on hand
      const onHandRows = await tx.stockValuationLayer.aggregate({ where: { tenantId: actor.tenantId, companyId: actor.companyId, productId: p.id }, _sum: { quantity: true } });
      const onHand = D(onHandRows._sum.quantity);
      if (onHand.gt(0) && !share.isZero()) {
        await tx.product.update({ where: { id: p.id }, data: { averageCost: D(p.averageCost).add(share.div(onHand)).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP) } });
      }
    }
  }

  /** Dr inventory (share in stock), Dr cost of sales (share already sold), Cr the cost line account; negative costs reverse. */
  private async postingLines(
    tx: Prisma.TransactionClient,
    actor: InventoryActor,
    cost: {
      documentNumber?: string;
      lines: Array<{ id: string; name: string; accountId: string | null }>;
      adjustments: Array<{ costLineId: string; productId: string; additionalCost: Prisma.Decimal; layerId: string; layer: { quantity: Prisma.Decimal }; product: { name: string; category: { valuationMode: string } | null } }>;
    },
    remaining: Map<string, Prisma.Decimal>,
  ): Promise<PostingLine[]> {
    await this.ledger.ensureDefaults(actor.tenantId, actor.companyId, tx);
    const [inventory, cogs, clearing] = await Promise.all([
      this.ledger.accountByRole(tx, actor.companyId, 'INVENTORY_ASSET'),
      this.ledger.accountByRole(tx, actor.companyId, 'COGS'),
      this.ledger.accountByRole(tx, actor.companyId, 'LANDED_COST_CLEARING'),
    ]);
    const creditAccountOf = new Map(cost.lines.map((l) => [l.id, l.accountId ?? clearing.id]));
    const net = new Map<string, Prisma.Decimal>(); // account -> debit minus credit
    const bump = (accountId: string, amount: Prisma.Decimal) => net.set(accountId, (net.get(accountId) ?? ZERO).add(amount));
    for (const a of cost.adjustments) {
      if ((a.product.category?.valuationMode ?? 'AUTOMATED') !== 'AUTOMATED' || a.additionalCost.isZero()) continue;
      const rem = remaining.get(a.layerId) ?? ZERO;
      const stockShare = a.layer.quantity.gt(0) ? r2(a.additionalCost.mul(Prisma.Decimal.min(rem, a.layer.quantity)).div(a.layer.quantity)) : ZERO;
      const soldShare = a.additionalCost.sub(stockShare);
      bump(inventory.id, stockShare);
      bump(cogs.id, soldShare);
      bump(creditAccountOf.get(a.costLineId)!, a.additionalCost.neg());
    }
    const lines: PostingLine[] = [];
    for (const [accountId, amount] of net) {
      if (amount.isZero()) continue;
      lines.push({ accountId, label: 'Landed cost', ...(amount.gt(0) ? { debit: amount } : { credit: amount.abs() }) });
    }
    return lines;
  }

  // ---------------------------------------------------------------
  // HELPERS
  // ---------------------------------------------------------------

  private async draft(actor: InventoryActor, id: string, message = 'Only a draft landed cost can be changed') {
    const c = await this.prisma.landedCost.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId } });
    if (!c) throw new NotFoundException('Landed cost not found');
    if (c.status !== 'DRAFT') throw new BadRequestException(message);
    return c;
  }

  private async assertOperations(actor: InventoryActor, operationIds: string[]): Promise<void> {
    const ids = Array.from(new Set(operationIds));
    if (ids.length === 0) return;
    const count = await this.prisma.stockOperation.count({ where: { id: { in: ids }, tenantId: actor.tenantId, companyId: actor.companyId, type: 'RECEIPT', status: 'DONE' } });
    if (count !== ids.length) throw new BadRequestException('Landed costs can only be applied to done receipts of your company');
  }

  private async assertLines(actor: InventoryActor, lines: LineInput[]): Promise<void> {
    for (const l of lines) {
      if (new Prisma.Decimal(l.amount).isZero()) throw new BadRequestException('A cost line cannot be zero');
    }
    const productIds = Array.from(new Set(lines.map((l) => l.productId).filter((v): v is string => Boolean(v))));
    if (productIds.length) {
      const ok = await this.prisma.product.count({ where: { id: { in: productIds }, tenantId: actor.tenantId, companyId: actor.companyId, landedCostOk: true } });
      if (ok !== productIds.length) throw new BadRequestException('A cost line product must be marked as a landed cost product');
    }
    const accountIds = Array.from(new Set(lines.map((l) => l.accountId).filter((v): v is string => Boolean(v))));
    if (accountIds.length) {
      const [accounts, banks] = await Promise.all([
        this.prisma.financialAccount.findMany({ where: { id: { in: accountIds }, tenantId: actor.tenantId, companyId: actor.companyId, isActive: true }, select: { id: true, code: true, role: true } }),
        this.prisma.financialJournal.findMany({ where: { companyId: actor.companyId, type: { in: ['BANK', 'CASH'] }, defaultAccountId: { in: accountIds } }, select: { defaultAccountId: true } }),
      ]);
      if (accounts.length !== accountIds.length) throw new BadRequestException('A cost line account is missing, archived or belongs to another company');
      // The cost is credited to this account when the landed cost is validated: a receivable or payable control account is settled with
      // documents, and a bank or cash account with statements, so neither can be the counterpart of a cost line (as in a manual entry)
      const control = accounts.find((a) => isControlRole(a.role));
      if (control) throw new BadRequestException(`Account ${control.code} is a receivable or payable control account: it cannot be the account of a cost line`);
      if (banks.length > 0) throw new BadRequestException('A bank or cash account cannot be the account of a cost line');
    }
  }

  private lineData(actor: InventoryActor, lines: LineInput[]) {
    return lines.map((l, i) => ({
      tenantId: actor.tenantId,
      companyId: actor.companyId,
      sequence: i + 1,
      productId: l.productId ?? null,
      name: l.name.trim(),
      accountId: l.accountId ?? null,
      amount: r2(new Prisma.Decimal(l.amount)),
      splitMethod: l.splitMethod as LandedCostSplitMethod,
    }));
  }

  private totalOf(lines: LineInput[]): Prisma.Decimal {
    return lines.reduce((s, l) => s.add(r2(new Prisma.Decimal(l.amount))), ZERO);
  }

  private dateOf(value?: string): Date {
    return new Date((value ?? new Date().toISOString()).slice(0, 10));
  }

  private async nextNumber(tx: Prisma.TransactionClient, actor: InventoryActor): Promise<string> {
    const year = jakartaDay().getUTCFullYear();
    const seq = await tx.companyDocumentSequence.upsert({
      where: { companyId_type_year: { companyId: actor.companyId, type: 'LANDED_COST', year } },
      create: { tenantId: actor.tenantId, companyId: actor.companyId, type: 'LANDED_COST', year, lastNumber: 1 },
      update: { lastNumber: { increment: 1 } },
    });
    return `LC/${year}/${String(seq.lastNumber).padStart(6, '0')}`;
  }

  private log(actor: InventoryActor, action: string, entityId: string, payload: Record<string, unknown>) {
    return this.audit.log({ tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId, action, entity: 'LandedCost', entityId, payload });
  }
}
