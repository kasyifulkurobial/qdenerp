import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  InventoryOverviewDto,
  LinkedOperationsSummaryDto,
  PaginatedResult,
  ProductStockSummaryDto,
  StockBalanceRowDto,
  StockMovementDto,
  StockOperationType,
  StockValuationLayerDto,
  StockValuationResponseDto,
  StockMovesAnalysisDto,
} from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { StockLedgerRepository } from './stock-ledger.repository';
import { StockOperationsRepository } from './stock-operations.repository';
import { InventoryValuationService } from './inventory-valuation.service';
import { QueryMovementsDto, QueryStockDto, QueryValuationDto, QueryValuationLayersDto, QueryMovesAnalysisDto } from './dto/inventory.dto';
import { buildOperationCards } from './operation-dashboard';
import { endOfLocalDay, startOfLocalDay } from '../../common/date-range';

@Injectable()
export class InventoryReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: StockLedgerRepository,
    private readonly operations: StockOperationsRepository,
    private readonly valuation: InventoryValuationService,
  ) {}

  async overview(tenantId: string, companyId: string): Promise<InventoryOverviewDto> {
    const [warehouseCount, stockedProductCount, warehouses, openOperations, recentMovements, configs] =
      await Promise.all([
        this.prisma.warehouse.count({ where: { tenantId, companyId, isActive: true } }),
        this.ledger.countStockedProducts(this.prisma, companyId),
        this.prisma.warehouse.findMany({
          where: { tenantId, companyId, isActive: true },
          select: { id: true, name: true, code: true },
          orderBy: { code: 'asc' },
        }),
        this.prisma.stockOperation.findMany({
          where: {
            tenantId,
            companyId,
            status: { in: ['DRAFT', 'READY'] },
          },
          select: {
            id: true,
            type: true,
            status: true,
            warehouseId: true,
            operationTypeId: true,
            scheduledDate: true,
            backorderOfId: true,
          },
        }),
        this.operations.recentMovements(tenantId, companyId, 8),
        this.prisma.operationTypeConfig.findMany({
          where: { tenantId, companyId, isActive: true },
          select: {
            id: true,
            warehouseId: true,
            warehouse: { select: { name: true, code: true } },
            type: true,
            name: true,
            sequencePrefix: true,
            showOnDashboard: true,
            sequence: true,
          },
          orderBy: [{ sequence: 'asc' }, { sequencePrefix: 'asc' }],
        }),
      ]);

    const countByType = (type: StockOperationType) => openOperations.filter((op) => op.type === type).length;

    const mappedConfigs = configs.map((c) => ({
      id: c.id,
      warehouseId: c.warehouseId,
      warehouseName: c.warehouse?.name ?? null,
      warehouseCode: c.warehouse?.code ?? null,
      type: c.type,
      name: c.name,
      sequencePrefix: c.sequencePrefix,
      showOnDashboard: c.showOnDashboard,
      sequence: c.sequence,
    }));

    return {
      warehouseCount,
      stockedProductCount,
      pendingReceipts: countByType('RECEIPT'),
      pendingDeliveries: countByType('DELIVERY'),
      pendingTransfers: countByType('INTERNAL_TRANSFER'),
      pendingAdjustments: countByType('ADJUSTMENT'),
      recentMovements,
      operationCards: buildOperationCards(warehouses, openOperations, mappedConfigs),
    };
  }

  async stock(companyId: string, q: QueryStockDto): Promise<PaginatedResult<StockBalanceRowDto>> {
    const groupBy = q.groupBy ?? 'product';
    const page = q.page ?? 1;
    const limit = q.limit ?? 50;
    const { rows, total } = await this.ledger.stockReport(companyId, groupBy, {
      warehouseId: q.warehouseId,
      locationId: q.locationId,
      productId: q.productId,
      search: q.search?.trim() || undefined,
      page,
      limit,
    });
    return {
      items: rows.map((r) => ({
        key: [r.productId, r.warehouseId, r.locationId].filter(Boolean).join(':') || 'unassigned',
        productId: r.productId,
        productName: r.productName,
        productSku: r.productSku,
        baseUomSymbol: r.baseUomSymbol,
        warehouseId: r.warehouseId,
        warehouseCode: r.warehouseCode,
        warehouseName: r.warehouseName,
        locationId: r.locationId,
        locationCode: r.locationCode,
        onHand: r.onHand.toString(),
        reserved: r.reserved.toString(),
        available: r.onHand.sub(r.reserved).toString(),
        incoming: r.incoming.toString(),
        outgoing: r.outgoing.toString(),
        forecasted: r.onHand.add(r.incoming).sub(r.outgoing).toString(),
      })),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  movements(tenantId: string, companyId: string, q: QueryMovementsDto): Promise<PaginatedResult<StockMovementDto>> {
    return this.operations.findMovements(tenantId, companyId, q);
  }

  async productSummary(tenantId: string, companyId: string, productId: string): Promise<ProductStockSummaryDto> {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, tenantId, companyId },
      select: { id: true, productType: true, baseUom: { select: { symbol: true } } },
    });
    if (!product) throw new NotFoundException('Product not found');

    const [totals, movementCount] = await Promise.all([
      this.ledger.productTotals(this.prisma, companyId, productId),
      this.prisma.stockMovement.count({ where: { tenantId, companyId, productId } }),
    ]);
    return {
      productId,
      isStockable: product.productType === 'GOODS',
      baseUomSymbol: product.baseUom.symbol,
      onHand: totals.onHand.toString(),
      reserved: totals.reserved.toString(),
      available: totals.onHand.sub(totals.reserved).toString(),
      movementCount,
    };
  }

  linkedToSalesOrder(tenantId: string, companyId: string, salesOrderId: string): Promise<LinkedOperationsSummaryDto> {
    return this.operations.linkedSummary(tenantId, companyId, { salesOrderId });
  }

  linkedToPurchaseOrder(tenantId: string, companyId: string, purchaseOrderId: string): Promise<LinkedOperationsSummaryDto> {
    return this.operations.linkedSummary(tenantId, companyId, { purchaseOrderId });
  }

  valuationReport(tenantId: string, companyId: string, q: QueryValuationDto): Promise<StockValuationResponseDto> {
    return this.valuation.getValuationReport(tenantId, companyId, q);
  }

  valuationLayers(tenantId: string, companyId: string, q: QueryValuationLayersDto): Promise<PaginatedResult<StockValuationLayerDto>> {
    return this.valuation.getValuationLayers(tenantId, companyId, q);
  }

  async movesAnalysis(tenantId: string, companyId: string, q: QueryMovesAnalysisDto): Promise<StockMovesAnalysisDto> {
    const where: any = {
      tenantId,
      companyId,
      // One range: two separate spreads of `effectiveAt` overwrote each other, so a start date was lost when an end date was given.
      // A date without a time covers its whole day.
      ...(q.startDate || q.endDate
        ? {
            effectiveAt: {
              ...(q.startDate ? { gte: startOfLocalDay(q.startDate) } : {}),
              ...(q.endDate ? { lte: endOfLocalDay(q.endDate) } : {}),
            },
          }
        : {}),
      ...(q.categoryId ? { product: { categoryId: q.categoryId } } : {}),
      ...(q.warehouseId
        ? {
            OR: [
              { sourceLocation: { warehouseId: q.warehouseId } },
              { destinationLocation: { warehouseId: q.warehouseId } },
            ],
          }
        : {}),
    };

    const movements = await this.prisma.stockMovement.findMany({
      where,
      include: {
        product: { select: { id: true, name: true, internalReference: true, categoryId: true, category: { select: { id: true, name: true } } } },
        sourceLocation: { select: { type: true, warehouseId: true, warehouse: { select: { id: true, name: true, code: true } } } },
        destinationLocation: { select: { type: true, warehouseId: true, warehouse: { select: { id: true, name: true, code: true } } } },
      },
      orderBy: { effectiveAt: 'asc' },
    });

    const isOwned = (t: string) => t === 'INTERNAL' || t === 'TRANSIT';

    let totalInQty = 0;
    let totalOutQty = 0;
    const monthlyMap = new Map<string, { inQty: number; outQty: number; netQty: number }>();
    const categoryMap = new Map<string, { categoryId: string; categoryName: string; totalMovements: number; inQty: number; outQty: number; totalQty: number }>();
    const productMap = new Map<string, { productId: string; productName: string; sku: string | null; inQty: number; outQty: number; netQty: number }>();
    const warehouseMap = new Map<string, { warehouseId: string; warehouseName: string; warehouseCode: string; totalMovements: number; inQty: number; outQty: number }>();

    for (const m of movements) {
      const isOwnedSource = isOwned(m.sourceLocation.type);
      const isOwnedDest = isOwned(m.destinationLocation.type);
      const qty = Number(m.baseQuantity);

      const isIn = isOwnedDest && !isOwnedSource;
      const isOut = isOwnedSource && !isOwnedDest;
      if (isIn) totalInQty += qty;
      if (isOut) totalOutQty += qty;

      // 1. Monthly (boundary flows only so internal transfers do not inflate In/Out)
      const period = new Date(m.effectiveAt.getTime() + 7 * 3_600_000).toISOString().slice(0, 7); // YYYY-MM of the Jakarta day
      const mon = monthlyMap.get(period) ?? { inQty: 0, outQty: 0, netQty: 0 };
      if (isIn) mon.inQty += qty;
      if (isOut) mon.outQty += qty;
      mon.netQty = mon.inQty - mon.outQty;
      monthlyMap.set(period, mon);

      // 2. Category
      const catId = m.product.category?.id || 'uncategorized';
      const catName = m.product.category?.name || 'Uncategorized';
      const cat = categoryMap.get(catId) ?? { categoryId: catId, categoryName: catName, totalMovements: 0, inQty: 0, outQty: 0, totalQty: 0 };
      cat.totalMovements += 1;
      if (isIn) cat.inQty += qty;
      if (isOut) cat.outQty += qty;
      cat.totalQty += qty;
      categoryMap.set(catId, cat);

      // 3. Product
      const prod = productMap.get(m.productId) ?? {
        productId: m.productId,
        productName: m.product.name,
        sku: m.product.internalReference,
        inQty: 0,
        outQty: 0,
        netQty: 0,
      };
      if (isIn) prod.inQty += qty;
      if (isOut) prod.outQty += qty;
      prod.netQty = prod.inQty - prod.outQty;
      productMap.set(m.productId, prod);

      // 4. Warehouse (for inter-warehouse transfers, credit destination inQty and source outQty)
      const srcWh = m.sourceLocation.warehouse;
      const dstWh = m.destinationLocation.warehouse;
      const touchWh = (wh: { id: string; name: string; code: string }, dir: 'in' | 'out' | 'internal') => {
        const wEntry = warehouseMap.get(wh.id) ?? {
          warehouseId: wh.id,
          warehouseName: wh.name,
          warehouseCode: wh.code,
          totalMovements: 0,
          inQty: 0,
          outQty: 0,
        };
        wEntry.totalMovements += 1;
        if (dir === 'in') wEntry.inQty += qty;
        else if (dir === 'out') wEntry.outQty += qty;
        warehouseMap.set(wh.id, wEntry);
      };

      if (srcWh && dstWh && srcWh.id !== dstWh.id) {
        touchWh(srcWh, 'out');
        touchWh(dstWh, 'in');
      } else if (dstWh && isIn) {
        touchWh(dstWh, 'in');
      } else if (srcWh && isOut) {
        touchWh(srcWh, 'out');
      } else if (dstWh || srcWh) {
        touchWh((dstWh ?? srcWh)!, 'internal');
      }
    }

    const netChangeQty = totalInQty - totalOutQty;
    const turnoverRate = totalInQty + totalOutQty > 0
      ? Math.round((totalOutQty / (totalInQty + totalOutQty)) * 100)
      : 0;

    const monthlyTrajectory = Array.from(monthlyMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([period, d]) => ({ period, inQty: Math.round(d.inQty), outQty: Math.round(d.outQty), netQty: Math.round(d.netQty) }));

    const totalCatQty = Array.from(categoryMap.values()).reduce((sum, c) => sum + c.totalQty, 0);
    const categoryBreakdown = Array.from(categoryMap.values())
      .map((c) => ({
        ...c,
        percentage: totalCatQty > 0 ? Math.round((c.totalQty / totalCatQty) * 100) : 0,
      }))
      .sort((a, b) => b.totalQty - a.totalQty);

    const productBreakdown = Array.from(productMap.values())
      .sort((a, b) => (b.inQty + b.outQty) - (a.inQty + a.outQty))
      .slice(0, 50);

    const warehouseBreakdown = Array.from(warehouseMap.values())
      .sort((a, b) => b.totalMovements - a.totalMovements);

    return {
      kpis: {
        totalMovements: movements.length,
        totalInQty: Math.round(totalInQty),
        totalOutQty: Math.round(totalOutQty),
        netChangeQty: Math.round(netChangeQty),
        turnoverRate,
      },
      monthlyTrajectory,
      categoryBreakdown,
      productBreakdown,
      warehouseBreakdown,
    };
  }

}
