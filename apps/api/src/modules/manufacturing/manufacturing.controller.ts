import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query, UseGuards, UseInterceptors } from '@nestjs/common';
import { CostVisibility, CostVisibilityInterceptor } from '../../common/cost-visibility.interceptor';
import { AuthGuard } from '../../core/auth/guards/auth.guard';
import { PermissionsGuard } from '../../core/auth/guards/permissions.guard';
import { CurrentUser, type AuthenticatedRequestUser } from '../../core/auth/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/auth/decorators/require-permissions.decorator';
import { ModuleActiveGuard, moduleActor } from '../../core/modules/module-active.guard';
import { BomService } from './bom.service';
import { ProductionsService } from './productions.service';
import { SubcontractingService } from './subcontracting.service';
import { ResupplyDto, ScrapDto, BomDto, CancelProductionDto, CreateProductionDto, DoneProductionDto, QueryBomsDto, QueryProductionsDto, UpdateProductionDto, VersionDto, WorkCenterDto, WorkOrderActionDto } from './dto/manufacturing.dto';

export const ManufacturingActiveGuard = ModuleActiveGuard('manufacturing', 'Manufacturing');
const uuid = new ParseUUIDPipe();
type User = AuthenticatedRequestUser;

@Controller('manufacturing')
@UseGuards(AuthGuard, PermissionsGuard, ManufacturingActiveGuard)
// The cost of a bill of materials, of a work center and of a finished order is cost data: for stock managers and for those who manage manufacturing
@UseInterceptors(CostVisibilityInterceptor)
@CostVisibility({
  keys: ['lineCost', 'materialCost', 'laborCost', 'serviceCost', 'costPerHour', 'cost', 'costShare'],
  visibleTo: ['manufacturing.boms.manage', 'manufacturing.orders.manage', 'manufacturing.config.manage'],
})
export class ManufacturingController {
  constructor(
    private readonly boms: BomService,
    private readonly productions: ProductionsService,
    private readonly subcontracting: SubcontractingService,
  ) {}

  // ---- work centers ----
  @Get('work-centers')
  @RequirePermissions('manufacturing.read')
  workCenters(@CurrentUser() user: User) {
    return this.boms.workCenters(moduleActor(user));
  }

  @Post('work-centers')
  @RequirePermissions('manufacturing.config.manage')
  createWorkCenter(@CurrentUser() user: User, @Body() dto: WorkCenterDto) {
    return this.boms.saveWorkCenter(moduleActor(user), null, dto);
  }

  @Put('work-centers/:id')
  @RequirePermissions('manufacturing.config.manage')
  updateWorkCenter(@CurrentUser() user: User, @Param('id', uuid) id: string, @Body() dto: WorkCenterDto) {
    return this.boms.saveWorkCenter(moduleActor(user), id, dto);
  }

  // ---- bills of materials ----
  @Get('boms')
  @RequirePermissions('manufacturing.read')
  listBoms(@CurrentUser() user: User, @Query() q: QueryBomsDto) {
    return this.boms.list(moduleActor(user), q);
  }

  @Get('boms/:id')
  @RequirePermissions('manufacturing.read')
  getBom(@CurrentUser() user: User, @Param('id', uuid) id: string) {
    return this.boms.get(moduleActor(user), id);
  }

  @Post('boms')
  @RequirePermissions('manufacturing.boms.manage')
  createBom(@CurrentUser() user: User, @Body() dto: BomDto) {
    return this.boms.save(moduleActor(user), null, dto);
  }

  @Put('boms/:id')
  @RequirePermissions('manufacturing.boms.manage')
  updateBom(@CurrentUser() user: User, @Param('id', uuid) id: string, @Body() dto: BomDto) {
    return this.boms.save(moduleActor(user), id, dto);
  }

  @Get('boms/:id/revisions')
  @RequirePermissions('manufacturing.read')
  revisions(@CurrentUser() user: User, @Param('id', uuid) id: string) {
    return this.boms.revisions(moduleActor(user), id);
  }

  @Post('boms/:id/revisions/:revisionId/restore')
  @RequirePermissions('manufacturing.boms.manage')
  restoreRevision(@CurrentUser() user: User, @Param('id', uuid) id: string, @Param('revisionId', uuid) revisionId: string) {
    return this.boms.restore(moduleActor(user), id, revisionId);
  }

  // ---- subcontracting ----
  @Get('subcontracting/overview')
  @RequirePermissions('manufacturing.read')
  subcontractOverview(@CurrentUser() user: User) {
    return this.subcontracting.overview(moduleActor(user));
  }

  @Get('subcontracting/purchase-orders/:id')
  @RequirePermissions('manufacturing.read')
  subcontractRequirements(@CurrentUser() user: User, @Param('id', uuid) id: string) {
    return this.subcontracting.requirements(moduleActor(user), id);
  }

  @Post('subcontracting/resupply')
  @RequirePermissions('manufacturing.orders.manage')
  resupply(@CurrentUser() user: User, @Body() dto: ResupplyDto) {
    return this.subcontracting.resupply(moduleActor(user), dto);
  }

  // ---- manufacturing orders ----
  @Get('productions')
  @RequirePermissions('manufacturing.read')
  list(@CurrentUser() user: User, @Query() q: QueryProductionsDto) {
    return this.productions.list(moduleActor(user), q);
  }

  @Get('productions/lot-genealogy/:lotId')
  @RequirePermissions('manufacturing.read')
  lotGenealogy(@CurrentUser() user: User, @Param('lotId', uuid) lotId: string) {
    return this.productions.lotGenealogy(moduleActor(user), lotId);
  }

  @Get('productions/cost-analysis/:productId')
  @RequirePermissions('manufacturing.read')
  costAnalysis(@CurrentUser() user: User, @Param('productId', uuid) productId: string) {
    return this.productions.costAnalysis(moduleActor(user), productId);
  }

  @Get('productions/:id')
  @RequirePermissions('manufacturing.read')
  get(@CurrentUser() user: User, @Param('id', uuid) id: string) {
    return this.productions.get(moduleActor(user), id);
  }

  @Post('productions')
  @RequirePermissions('manufacturing.orders.manage')
  create(@CurrentUser() user: User, @Body() dto: CreateProductionDto) {
    return this.productions.create(moduleActor(user), dto);
  }

  @Put('productions/:id')
  @RequirePermissions('manufacturing.orders.manage')
  update(@CurrentUser() user: User, @Param('id', uuid) id: string, @Body() dto: UpdateProductionDto) {
    return this.productions.update(moduleActor(user), id, dto);
  }

  @Post('productions/:id/confirm')
  @RequirePermissions('manufacturing.orders.manage')
  confirm(@CurrentUser() user: User, @Param('id', uuid) id: string, @Body() dto: VersionDto) {
    return this.productions.confirm(moduleActor(user), id, dto);
  }

  @Post('productions/:id/reserve')
  @RequirePermissions('manufacturing.orders.manage')
  reserve(@CurrentUser() user: User, @Param('id', uuid) id: string) {
    return this.productions.reserve(moduleActor(user), id);
  }

  @Post('productions/:id/start')
  @RequirePermissions('manufacturing.orders.manage')
  start(@CurrentUser() user: User, @Param('id', uuid) id: string, @Body() dto: VersionDto) {
    return this.productions.start(moduleActor(user), id, dto);
  }

  @Post('productions/:id/work-orders/:workOrderId/start')
  @RequirePermissions('manufacturing.orders.manage')
  startWorkOrder(@CurrentUser() user: User, @Param('id', uuid) id: string, @Param('workOrderId', uuid) workOrderId: string, @Body() dto: WorkOrderActionDto) {
    return this.productions.workOrder(moduleActor(user), id, workOrderId, 'start', dto);
  }

  @Post('productions/:id/work-orders/:workOrderId/finish')
  @RequirePermissions('manufacturing.orders.manage')
  finishWorkOrder(@CurrentUser() user: User, @Param('id', uuid) id: string, @Param('workOrderId', uuid) workOrderId: string, @Body() dto: WorkOrderActionDto) {
    return this.productions.workOrder(moduleActor(user), id, workOrderId, 'finish', dto);
  }

  @Post('productions/:id/work-orders/:workOrderId/clock-in')
  @RequirePermissions('manufacturing.orders.manage')
  clockIn(@CurrentUser() user: User, @Param('id', uuid) id: string, @Param('workOrderId', uuid) workOrderId: string) {
    return this.productions.clock(moduleActor(user), id, workOrderId, 'in');
  }

  @Post('productions/:id/work-orders/:workOrderId/clock-out')
  @RequirePermissions('manufacturing.orders.manage')
  clockOut(@CurrentUser() user: User, @Param('id', uuid) id: string, @Param('workOrderId', uuid) workOrderId: string) {
    return this.productions.clock(moduleActor(user), id, workOrderId, 'out');
  }

  @Post('productions/:id/scrap')
  @RequirePermissions('manufacturing.orders.manage')
  scrapMaterial(@CurrentUser() user: User, @Param('id', uuid) id: string, @Body() dto: ScrapDto) {
    return this.productions.scrapMaterial(moduleActor(user), id, dto);
  }

  @Post('productions/:id/done')
  @RequirePermissions('manufacturing.orders.manage')
  done(@CurrentUser() user: User, @Param('id', uuid) id: string, @Body() dto: DoneProductionDto) {
    return this.productions.done(moduleActor(user), id, dto);
  }

  @Post('productions/:id/cancel')
  @RequirePermissions('manufacturing.orders.manage')
  cancel(@CurrentUser() user: User, @Param('id', uuid) id: string, @Body() dto: CancelProductionDto) {
    return this.productions.cancel(moduleActor(user), id, dto);
  }
}
