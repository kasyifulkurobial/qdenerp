import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../../core/auth/guards/auth.guard';
import { PermissionsGuard } from '../../core/auth/guards/permissions.guard';
import { CurrentUser, type AuthenticatedRequestUser } from '../../core/auth/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/auth/decorators/require-permissions.decorator';
import { InventoryActiveGuard, toActor } from './inventory-access';
import { ReorderingRulesService } from './reordering-rules.service';
import {
  CreateReorderingRuleDto,
  QueryReorderingRulesDto,
  RunReplenishmentDto,
  UpdateReorderingRuleDto,
} from './dto/inventory.dto';

@Controller('inventory')
@UseGuards(AuthGuard, PermissionsGuard, InventoryActiveGuard)
export class ReorderingRulesController {
  constructor(private readonly reorderingRulesService: ReorderingRulesService) {}

  @Get('reordering-rules')
  @RequirePermissions('inventory.read')
  findAll(@CurrentUser() user: AuthenticatedRequestUser, @Query() query: QueryReorderingRulesDto) {
    return this.reorderingRulesService.findAll(toActor(user), query);
  }

  @Post('reordering-rules')
  @RequirePermissions('inventory.warehouses.manage')
  create(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: CreateReorderingRuleDto) {
    return this.reorderingRulesService.create(toActor(user), dto);
  }

  @Get('reordering-rules/:id')
  @RequirePermissions('inventory.read')
  findById(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.reorderingRulesService.findById(toActor(user), id);
  }

  @Put('reordering-rules/:id')
  @RequirePermissions('inventory.warehouses.manage')
  update(
    @CurrentUser() user: AuthenticatedRequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateReorderingRuleDto,
  ) {
    return this.reorderingRulesService.update(toActor(user), id, dto);
  }

  @Delete('reordering-rules/:id')
  @RequirePermissions('inventory.warehouses.manage')
  remove(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.reorderingRulesService.remove(toActor(user), id);
  }

  @Get('replenishment')
  @RequirePermissions('inventory.read')
  getReplenishmentSuggestions(@CurrentUser() user: AuthenticatedRequestUser) {
    return this.reorderingRulesService.getReplenishmentSuggestions(toActor(user));
  }

  // It creates purchase orders: the purchase permission is needed too
  @Post('replenishment/order')
  @RequirePermissions('inventory.warehouses.manage', 'purchase.create')
  runReplenishment(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: RunReplenishmentDto) {
    return this.reorderingRulesService.runReplenishment(toActor(user), dto);
  }
}

