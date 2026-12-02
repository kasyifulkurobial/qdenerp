import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards, UseInterceptors } from '@nestjs/common';
import { CostVisibility, CostVisibilityInterceptor } from '../../common/cost-visibility.interceptor';
import { AuthGuard } from '../../core/auth/guards/auth.guard';
import { PermissionsGuard } from '../../core/auth/guards/permissions.guard';
import { CurrentUser, type AuthenticatedRequestUser } from '../../core/auth/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/auth/decorators/require-permissions.decorator';
import { InventoryActiveGuard, toActor } from './inventory-access';
import { LandedCostsService } from './landed-costs.service';
import { CreateLandedCostDto, LandedCostVersionDto, QueryEligibleOperationsDto, QueryLandedCostsDto, UpdateLandedCostDto } from './dto/landed-costs.dto';

const uuid = new ParseUUIDPipe();

/** Inventory > Operations > Landed Costs (Odoo stock_landed_costs). */
@Controller('inventory/landed-costs')
@UseGuards(AuthGuard, PermissionsGuard, InventoryActiveGuard)
// What a landed cost adds to the cost of received goods is cost data: for stock managers and those who manage landed costs
@UseInterceptors(CostVisibilityInterceptor)
@CostVisibility({ keys: ['amountTotal', 'amount', 'formerCost', 'additionalCost', 'finalCost', 'value'], visibleTo: ['inventory.landed-costs.manage'] })
export class LandedCostsController {
  constructor(private readonly landedCosts: LandedCostsService) {}

  @Get()
  @RequirePermissions('inventory.read')
  findAll(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: QueryLandedCostsDto) {
    return this.landedCosts.findAll(toActor(user), q);
  }

  @Get('eligible-operations')
  @RequirePermissions('inventory.read')
  eligible(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: QueryEligibleOperationsDto) {
    return this.landedCosts.eligibleOperations(toActor(user), q);
  }

  @Get('bill-status/:invoiceId')
  @RequirePermissions('inventory.read')
  billStatus(@CurrentUser() user: AuthenticatedRequestUser, @Param('invoiceId', uuid) invoiceId: string) {
    return this.landedCosts.billStatus(toActor(user), invoiceId);
  }

  @Post()
  @RequirePermissions('inventory.landed-costs.manage')
  create(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: CreateLandedCostDto) {
    return this.landedCosts.create(toActor(user), dto);
  }

  @Post('from-bill/:invoiceId')
  @RequirePermissions('inventory.landed-costs.manage')
  fromBill(@CurrentUser() user: AuthenticatedRequestUser, @Param('invoiceId', uuid) invoiceId: string) {
    return this.landedCosts.createFromBill(toActor(user), invoiceId);
  }

  @Get(':id')
  @RequirePermissions('inventory.read')
  get(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string) {
    return this.landedCosts.get(toActor(user), id);
  }

  @Patch(':id')
  @RequirePermissions('inventory.landed-costs.manage')
  update(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: UpdateLandedCostDto) {
    return this.landedCosts.update(toActor(user), id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('inventory.landed-costs.manage')
  async remove(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string) {
    await this.landedCosts.remove(toActor(user), id);
  }

  @Post(':id/compute')
  @HttpCode(200)
  @RequirePermissions('inventory.landed-costs.manage')
  compute(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string) {
    return this.landedCosts.compute(toActor(user), id);
  }

  @Post(':id/validate')
  @HttpCode(200)
  @RequirePermissions('inventory.landed-costs.manage')
  validate(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: LandedCostVersionDto) {
    return this.landedCosts.validate(toActor(user), id, dto.version);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermissions('inventory.landed-costs.manage')
  cancel(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: LandedCostVersionDto) {
    return this.landedCosts.cancel(toActor(user), id, dto.version);
  }
}
