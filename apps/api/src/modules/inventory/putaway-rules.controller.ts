import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../../core/auth/guards/auth.guard';
import { PermissionsGuard } from '../../core/auth/guards/permissions.guard';
import { CurrentUser, type AuthenticatedRequestUser } from '../../core/auth/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/auth/decorators/require-permissions.decorator';
import { InventoryActiveGuard, toActor } from './inventory-access';
import { PutawayRulesService } from './putaway-rules.service';
import { CreatePutawayRuleDto, QueryPutawayRulesDto, UpdatePutawayRuleDto } from './dto/putaway.dto';

@Controller('inventory/putaway-rules')
@UseGuards(AuthGuard, PermissionsGuard, InventoryActiveGuard)
export class PutawayRulesController {
  constructor(private readonly rules: PutawayRulesService) {}

  @Get()
  @RequirePermissions('inventory.read')
  list(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: QueryPutawayRulesDto) {
    return this.rules.list(toActor(user), q);
  }

  @Get(':id')
  @RequirePermissions('inventory.read')
  get(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.rules.get(toActor(user), id);
  }

  @Post()
  @RequirePermissions('inventory.warehouses.manage')
  create(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: CreatePutawayRuleDto) {
    return this.rules.create(toActor(user), dto);
  }

  @Put(':id')
  @RequirePermissions('inventory.warehouses.manage')
  update(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdatePutawayRuleDto) {
    return this.rules.update(toActor(user), id, dto);
  }

  @Delete(':id')
  @RequirePermissions('inventory.warehouses.manage')
  remove(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.rules.remove(toActor(user), id);
  }
}
