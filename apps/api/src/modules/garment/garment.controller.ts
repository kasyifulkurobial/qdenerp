import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuthGuard } from '../../core/auth/guards/auth.guard';
import { PermissionsGuard } from '../../core/auth/guards/permissions.guard';
import { CurrentUser, type AuthenticatedRequestUser } from '../../core/auth/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/auth/decorators/require-permissions.decorator';
import { ModuleActiveGuard, moduleActor } from '../../core/modules/module-active.guard';
import { companyUsers } from '../../core/modules/company-users';
import { GarmentService } from './garment.service';
import { GarmentModelDto, MatrixOrderDto, QueryWorkOrdersDto, WorkOrderDto, WorkOrderProgressDto, WorkOrderStatusDto } from './dto/garment.dto';

export const GarmentActiveGuard = ModuleActiveGuard('garment', 'Garment');
const uuid = new ParseUUIDPipe();
type User = AuthenticatedRequestUser;

@Controller('garment')
@UseGuards(AuthGuard, PermissionsGuard, GarmentActiveGuard)
export class GarmentController {
  constructor(
    private readonly garment: GarmentService,
    private readonly prisma: PrismaService,
  ) {}

  @Get('models')
  @RequirePermissions('garment.read')
  models(@CurrentUser() user: User) {
    return this.garment.models(moduleActor(user));
  }

  @Get('models/:id')
  @RequirePermissions('garment.read')
  model(@CurrentUser() user: User, @Param('id', uuid) id: string) {
    return this.garment.model(moduleActor(user), id);
  }

  @Post('models')
  @RequirePermissions('garment.models.manage')
  createModel(@CurrentUser() user: User, @Body() dto: GarmentModelDto) {
    return this.garment.createModel(moduleActor(user), dto);
  }

  @Post('models/:id/sales-orders')
  @RequirePermissions('garment.orders.create', 'sales.create')
  matrixOrder(@CurrentUser() user: User, @Param('id', uuid) id: string, @Body() dto: MatrixOrderDto) {
    return this.garment.createMatrixOrder(moduleActor(user), id, dto);
  }

  @Get('work-orders')
  @RequirePermissions('garment.read')
  workOrders(@CurrentUser() user: User, @Query() q: QueryWorkOrdersDto) {
    return this.garment.workOrders(moduleActor(user), q);
  }

  @Get('work-orders/:id')
  @RequirePermissions('garment.read')
  workOrder(@CurrentUser() user: User, @Param('id', uuid) id: string) {
    return this.garment.workOrder(moduleActor(user), id);
  }

  @Post('work-orders')
  @RequirePermissions('garment.production.manage')
  createWorkOrder(@CurrentUser() user: User, @Body() dto: WorkOrderDto) {
    return this.garment.createWorkOrder(moduleActor(user), dto);
  }

  @Post('work-orders/:id/status')
  @RequirePermissions('garment.production.manage')
  status(@CurrentUser() user: User, @Param('id', uuid) id: string, @Body() dto: WorkOrderStatusDto) {
    return this.garment.setStatus(moduleActor(user), id, dto);
  }

  @Post('work-orders/:id/progress')
  @RequirePermissions('garment.production.manage')
  progress(@CurrentUser() user: User, @Param('id', uuid) id: string, @Body() dto: WorkOrderProgressDto) {
    return this.garment.progress(moduleActor(user), id, dto);
  }

  @Get('users')
  @RequirePermissions('garment.read')
  users(@CurrentUser() user: User) {
    const a = moduleActor(user);
    return companyUsers(this.prisma, a.tenantId, a.companyId);
  }

  @Get('integrations/sales-orders/:id')
  @RequirePermissions('garment.read')
  forSalesOrder(@CurrentUser() user: User, @Param('id', uuid) id: string) {
    return this.garment.forSalesOrder(moduleActor(user), id);
  }
}
