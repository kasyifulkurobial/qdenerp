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
} from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { StockLedgerRepository } from './stock-ledger.repository';
import { StockOperationsRepository } from './stock-operations.repository';
import { InventoryValuationService } from './inventory-valuation.service';
import { QueryMovementsDto, QueryStockDto, QueryValuationDto, QueryValuationLayersDto } from './dto/inventory.dto';
import { buildOperationCards } from './operation-dashboard';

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
}
