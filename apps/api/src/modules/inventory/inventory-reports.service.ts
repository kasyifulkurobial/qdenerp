import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  InventoryOverviewDto,
  LinkedOperationsSummaryDto,
  PaginatedResult,
  ProductStockSummaryDto,
  StockBalanceRowDto,
  StockMovementDto,
} from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { StockLedgerRepository } from './stock-ledger.repository';
import { StockOperationsRepository } from './stock-operations.repository';
import { QueryMovementsDto, QueryStockDto } from './dto/inventory.dto';

@Injectable()
export class InventoryReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: StockLedgerRepository,
    private readonly operations: StockOperationsRepository,
  ) {}

  async overview(tenantId: string, companyId: string): Promise<InventoryOverviewDto> {
    const pending = (type: 'RECEIPT' | 'DELIVERY' | 'INTERNAL_TRANSFER' | 'ADJUSTMENT') =>
      this.prisma.stockOperation.count({ where: { tenantId, companyId, type, status: { in: ['DRAFT', 'READY'] } } });

    const [warehouseCount, stockedProductCount, pendingReceipts, pendingDeliveries, pendingTransfers, pendingAdjustments, recentMovements] =
      await Promise.all([
        this.prisma.warehouse.count({ where: { tenantId, companyId, isActive: true } }),
        this.ledger.countStockedProducts(this.prisma, companyId),
        pending('RECEIPT'),
        pending('DELIVERY'),
        pending('INTERNAL_TRANSFER'),
        pending('ADJUSTMENT'),
        this.operations.recentMovements(tenantId, companyId, 8),
      ]);
    return { warehouseCount, stockedProductCount, pendingReceipts, pendingDeliveries, pendingTransfers, pendingAdjustments, recentMovements };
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
    if (!product) throw new NotFoundException('Produk tidak ditemukan');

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
}
