import {
  Body,
  Controller,
  Get,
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
import { InventoryActiveGuard, toActor } from './inventory-access';
import { LotsService } from './lots.service';
import { CreateLotSerialDto, QueryLotsDto, UpdateLotSerialDto } from './dto/inventory.dto';

@Controller('inventory/lots')
@UseGuards(AuthGuard, PermissionsGuard, InventoryActiveGuard)
export class LotsController {
  constructor(private readonly lotsService: LotsService) {}

  @Get()
  @RequirePermissions('inventory.read')
  findAll(@CurrentUser() user: AuthenticatedRequestUser, @Query() query: QueryLotsDto) {
    return this.lotsService.findAll(toActor(user), query);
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
