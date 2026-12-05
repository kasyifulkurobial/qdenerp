import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Res, UseGuards, UseInterceptors } from '@nestjs/common';
import type { Response } from 'express';
import { AuthGuard } from '../../core/auth/guards/auth.guard';
import { PermissionsGuard } from '../../core/auth/guards/permissions.guard';
import { CurrentUser, type AuthenticatedRequestUser } from '../../core/auth/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/auth/decorators/require-permissions.decorator';
import { InventoryActiveGuard, CostVisibilityInterceptor, assertOperationPermission, toActor } from './inventory-access';
import { WarehousesService } from './warehouses.service';
import { StockOperationsService } from './stock-operations.service';
import { InventoryReportsService } from './inventory-reports.service';
import { CreateRevaluationDto } from './dto/putaway.dto';
import { InventoryRevaluationService } from './inventory-revaluation.service';
import { InventoryPdfService } from './inventory-pdf.service';
import {
  CancelStockOperationDto,
  CreateReturnOperationDto,
  CreateStockLocationDto,
  CreateStockOperationDto,
  CreateWarehouseDto,
  OperationVersionDto,
  QueryLocationsDto,
  QueryMovementsDto,
  QueryMovesAnalysisDto,
  QueryOperationsDto,
  QueryStockDto,
  QueryValuationDto,
  QueryValuationLayersDto,
  UpdateStockLocationDto,
  UpdateStockOperationDto,
  UpdateWarehouseDto,
  ValidateStockOperationDto,
} from './dto/inventory.dto';

const uuid = new ParseUUIDPipe();

@Controller('inventory')
@UseGuards(AuthGuard, PermissionsGuard, InventoryActiveGuard)
@UseInterceptors(CostVisibilityInterceptor)
export class InventoryController {
  constructor(
    private readonly warehouses: WarehousesService,
    private readonly operations: StockOperationsService,
    private readonly reports: InventoryReportsService,
    private readonly revaluation: InventoryRevaluationService,
    private readonly pdf: InventoryPdfService,
  ) {}

  // -------------------------------------------------------------
  // OVERVIEW & REPORTS
  // -------------------------------------------------------------

  @Get('overview')
  @RequirePermissions('inventory.read')
  overview(@CurrentUser() user: AuthenticatedRequestUser) {
    const a = toActor(user);
    return this.reports.overview(a.tenantId, a.companyId);
  }

  @Get('stock')
  @RequirePermissions('inventory.reports.read')
  stock(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: QueryStockDto) {
    return this.reports.stock(toActor(user).companyId, q);
  }

  @Get('valuation')
  @RequirePermissions('inventory.reports.read')
  valuation(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: QueryValuationDto) {
    const a = toActor(user);
    return this.reports.valuationReport(a.tenantId, a.companyId, q);
  }

  @Get('valuation/revaluations')
  @RequirePermissions('inventory.reports.read')
  revaluations(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: QueryValuationLayersDto) {
    return this.revaluation.list(toActor(user), q);
  }

  @Post('valuation/revaluations')
  @RequirePermissions('inventory.manage')
  revalue(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: CreateRevaluationDto) {
    return this.revaluation.revalueManually(toActor(user), dto);
  }

  @Get('valuation/layers')
  @RequirePermissions('inventory.reports.read')
  valuationLayers(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: QueryValuationLayersDto) {
    const a = toActor(user);
    return this.reports.valuationLayers(a.tenantId, a.companyId, q);
  }

  @Get('movements')
  @RequirePermissions('inventory.read')
  movements(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: QueryMovementsDto) {
    const a = toActor(user);
    return this.reports.movements(a.tenantId, a.companyId, q);
  }

  @Get('reports/moves-analysis')
  @RequirePermissions('inventory.reports.read')
  movesAnalysis(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: QueryMovesAnalysisDto) {
    const a = toActor(user);
    return this.reports.movesAnalysis(a.tenantId, a.companyId, q);
  }

  @Get('products/:id/stock-summary')
  @RequirePermissions('inventory.read')
  productSummary(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string) {
    const a = toActor(user);
    return this.reports.productSummary(a.tenantId, a.companyId, id);
  }

  // -------------------------------------------------------------
  // WAREHOUSES & LOCATIONS
  // -------------------------------------------------------------

  @Get('warehouses')
  @RequirePermissions('inventory.read')
  listWarehouses(@CurrentUser() user: AuthenticatedRequestUser, @Query('includeInactive') includeInactive?: string) {
    const a = toActor(user);
    return this.warehouses.listWarehouses(a.tenantId, a.companyId, includeInactive === 'true');
  }

  @Get('warehouses/:id')
  @RequirePermissions('inventory.read')
  getWarehouse(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string) {
    const a = toActor(user);
    return this.warehouses.getWarehouse(a.tenantId, a.companyId, id);
  }

  @Post('warehouses')
  @RequirePermissions('inventory.warehouses.manage')
  createWarehouse(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: CreateWarehouseDto) {
    const a = toActor(user);
    return this.warehouses.createWarehouse(a.tenantId, a.companyId, a.userId, dto);
  }

  @Put('warehouses/:id')
  @RequirePermissions('inventory.warehouses.manage')
  updateWarehouse(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: UpdateWarehouseDto) {
    const a = toActor(user);
    return this.warehouses.updateWarehouse(a.tenantId, a.companyId, a.userId, id, dto);
  }

  @Get('locations')
  @RequirePermissions('inventory.read')
  listLocations(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: QueryLocationsDto) {
    const a = toActor(user);
    return this.warehouses.listLocations(a.tenantId, a.companyId, q);
  }

  @Get('locations/:id')
  @RequirePermissions('inventory.read')
  getLocation(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string) {
    const a = toActor(user);
    return this.warehouses.getLocation(a.tenantId, a.companyId, id);
  }

  @Post('locations')
  @RequirePermissions('inventory.warehouses.manage')
  createLocation(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: CreateStockLocationDto) {
    const a = toActor(user);
    return this.warehouses.createLocation(a.tenantId, a.companyId, a.userId, dto);
  }

  @Put('locations/:id')
  @RequirePermissions('inventory.warehouses.manage')
  updateLocation(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: UpdateStockLocationDto) {
    const a = toActor(user);
    return this.warehouses.updateLocation(a.tenantId, a.companyId, a.userId, id, dto);
  }

  // -------------------------------------------------------------
  // STOCK OPERATIONS
  // -------------------------------------------------------------

  @Get('operations')
  @RequirePermissions('inventory.read')
  listOperations(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: QueryOperationsDto) {
    return this.operations.listOperations(toActor(user), q);
  }

  /** Odoo "Run scheduler": reserve the operations of a type that reserves by date and are now due */
  @Post('operations/reserve-due')
  @RequirePermissions('inventory.read')
  async reserveDue(@CurrentUser() user: AuthenticatedRequestUser) {
    assertOperationPermission(user, 'DELIVERY', 'create');
    const actor = toActor(user);
    return { reserved: await this.operations.reserveDueOperations({ tenantId: actor.tenantId, companyId: actor.companyId }) };
  }

  @Get('operations/:id')
  @RequirePermissions('inventory.read')
  getOperation(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string) {
    return this.operations.getOperation(toActor(user), id);
  }

  @Get('operations/:id/pdf')
  @RequirePermissions('inventory.read')
  async operationPdf(
    @CurrentUser() user: AuthenticatedRequestUser,
    @Param('id', uuid) id: string,
    @Query('format') format: string | undefined,
    @Res() res: Response,
  ) {
    const { buffer, filename } = await this.pdf.operationPdf(toActor(user), id, format);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${filename}"`,
      'Content-Length': buffer.length,
    });
    res.end(buffer);
  }

  @Delete('operations/:id')
  @HttpCode(204)
  @RequirePermissions('inventory.read')
  async deleteOperation(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string) {
    const actor = toActor(user);
    assertOperationPermission(user, await this.operations.getOperationType(actor, id), 'create');
    await this.operations.remove(actor, id);
  }

  @Post('operations')
  @RequirePermissions('inventory.read')
  createOperation(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: CreateStockOperationDto) {
    assertOperationPermission(user, dto.type, 'create');
    return this.operations.create(toActor(user), dto);
  }

  @Put('operations/:id')
  @RequirePermissions('inventory.read')
  async updateOperation(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: UpdateStockOperationDto) {
    const actor = toActor(user);
    assertOperationPermission(user, await this.operations.getOperationType(actor, id), 'create');
    return this.operations.update(actor, id, dto);
  }

  @Post('operations/:id/ready')
  @RequirePermissions('inventory.read')
  async markReady(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: OperationVersionDto) {
    const actor = toActor(user);
    assertOperationPermission(user, await this.operations.getOperationType(actor, id), 'create');
    return this.operations.markReady(actor, id, dto.version);
  }

  @Post('operations/:id/unreserve')
  @RequirePermissions('inventory.read')
  async unreserve(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: OperationVersionDto) {
    const actor = toActor(user);
    assertOperationPermission(user, await this.operations.getOperationType(actor, id), 'create');
    return this.operations.unreserve(actor, id, dto.version);
  }

  @Post('operations/:id/validate')
  @RequirePermissions('inventory.read')
  async validate(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: ValidateStockOperationDto) {
    const actor = toActor(user);
    assertOperationPermission(user, await this.operations.getOperationType(actor, id), 'validate');
    return this.operations.validate(actor, id, dto);
  }

  @Post('operations/:id/cancel')
  @RequirePermissions('inventory.read')
  async cancel(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: CancelStockOperationDto) {
    const actor = toActor(user);
    assertOperationPermission(user, await this.operations.getOperationType(actor, id), 'cancel');
    return this.operations.cancel(actor, id, dto);
  }

  @Post('operations/:id/return')
  @RequirePermissions('inventory.read')
  async createReturn(
    @CurrentUser() user: AuthenticatedRequestUser,
    @Param('id', uuid) id: string,
    @Body() dto: CreateReturnOperationDto,
  ) {
    const actor = toActor(user);
    // A return is a new receipt (of a delivery), a new delivery (of a receipt) or a reversed transfer: whoever may not create
    // that kind of document may not create it through a return either (inventory.read used to be enough)
    const sourceType = await this.operations.getOperationType(actor, id);
    const returnType = sourceType === 'DELIVERY' ? 'RECEIPT' : sourceType === 'RECEIPT' ? 'DELIVERY' : sourceType;
    assertOperationPermission(user, returnType, 'create');
    return this.operations.createReturn(actor, id, dto);
  }


  // -------------------------------------------------------------
  // SALES / PURCHASE INTEGRATION (Smart Buttons)
  // -------------------------------------------------------------

  @Get('integrations/sales-orders/:id')
  @RequirePermissions('inventory.read')
  salesOrderSummary(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string) {
    const a = toActor(user);
    return this.reports.linkedToSalesOrder(a.tenantId, a.companyId, id);
  }

  @Get('integrations/purchase-orders/:id')
  @RequirePermissions('inventory.read')
  purchaseOrderSummary(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string) {
    const a = toActor(user);
    return this.reports.linkedToPurchaseOrder(a.tenantId, a.companyId, id);
  }

  @Post('integrations/sales-orders/:id/delivery')
  @RequirePermissions('inventory.deliveries.create')
  createDeliveryForOrder(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string) {
    return this.operations.ensureOperationForOrder(toActor(user), 'sales', id);
  }

  @Post('integrations/purchase-orders/:id/receipt')
  @RequirePermissions('inventory.receipts.create')
  createReceiptForOrder(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string) {
    return this.operations.ensureOperationForOrder(toActor(user), 'purchase', id);
  }
}
