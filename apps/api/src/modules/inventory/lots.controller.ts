import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../../core/auth/guards/auth.guard';
import { PermissionsGuard } from '../../core/auth/guards/permissions.guard';
import { CurrentUser, type AuthenticatedRequestUser } from '../../core/auth/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/auth/decorators/require-permissions.decorator';
import { InventoryActiveGuard, assertOperationPermission, toActor } from './inventory-access';
import { LotsService } from './lots.service';
import { LotFefoService } from './lot-fefo.service';
import { CreateLotSerialDto, QueryFefoDto, QueryLotsDto, UpdateLotSerialDto } from './dto/inventory.dto';

@Controller('inventory/lots')
@UseGuards(AuthGuard, PermissionsGuard, InventoryActiveGuard)
export class LotsController {
  constructor(
    private readonly lotsService: LotsService,
    private readonly fefo: LotFefoService,
  ) {}

  @Get()
  @RequirePermissions('inventory.read')
  findAll(@CurrentUser() user: AuthenticatedRequestUser, @Query() query: QueryLotsDto) {
    return this.lotsService.findAll(toActor(user), query);
  }

  /** FEFO suggestion: which lots to take, earliest removal date first */
  @Get('fefo')
  @RequirePermissions('inventory.read')
  suggest(@CurrentUser() user: AuthenticatedRequestUser, @Query() query: QueryFefoDto) {
    return this.fefo.suggest(toActor(user), query);
  }

  /** Splits the lot-less lines of a draft delivery or transfer into one line per lot, FEFO order */
  @Post('assign-fefo/:operationId')
  @HttpCode(200)
  @RequirePermissions('inventory.read')
  async assignFefo(@CurrentUser() user: AuthenticatedRequestUser, @Param('operationId', ParseUUIDPipe) operationId: string) {
    const actor = toActor(user);
    assertOperationPermission(user, await this.fefo.operationType(actor, operationId), 'create');
    return this.fefo.assign(actor, operationId);
  }

  @Post()
  @RequirePermissions('inventory.warehouses.manage')
  create(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: CreateLotSerialDto) {
    return this.lotsService.create(toActor(user), dto);
  }

  @Get(':id')
  @RequirePermissions('inventory.read')
  findById(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.lotsService.findById(toActor(user), id);
  }

  @Patch(':id')
  @RequirePermissions('inventory.warehouses.manage')
  update(
    @CurrentUser() user: AuthenticatedRequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateLotSerialDto,
  ) {
    return this.lotsService.update(toActor(user), id, dto);
  }

  @Get(':id/traceability')
  @RequirePermissions('inventory.read')
  getTraceability(
    @CurrentUser() user: AuthenticatedRequestUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.lotsService.getTraceability(toActor(user), id);
  }
}
