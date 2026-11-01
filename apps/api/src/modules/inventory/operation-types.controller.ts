import {
  Body,
  Controller,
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
import { OperationTypesService } from './operation-types.service';
import {
  CreateOperationTypeConfigDto,
  QueryOperationTypesDto,
  UpdateOperationTypeConfigDto,
} from './dto/inventory.dto';

@Controller('inventory/operation-types')
@UseGuards(AuthGuard, PermissionsGuard, InventoryActiveGuard)
export class OperationTypesController {
  constructor(private readonly operationTypes: OperationTypesService) {}

  @Get()
  @RequirePermissions('inventory.read')
  list(@CurrentUser() user: AuthenticatedRequestUser, @Query() query: QueryOperationTypesDto) {
    const a = toActor(user);
    return this.operationTypes.list(a.tenantId, a.companyId, query);
  }

  @Get(':id')
  @RequirePermissions('inventory.read')
  get(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', ParseUUIDPipe) id: string) {
    const a = toActor(user);
    return this.operationTypes.get(a.tenantId, a.companyId, id);
  }

  @Post()
  @RequirePermissions('inventory.warehouses.manage')
  create(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: CreateOperationTypeConfigDto) {
    const a = toActor(user);
    return this.operationTypes.create(a.tenantId, a.companyId, a.userId, dto);
  }

  @Put(':id')
  @RequirePermissions('inventory.warehouses.manage')
  update(
    @CurrentUser() user: AuthenticatedRequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOperationTypeConfigDto,
  ) {
    const a = toActor(user);
    return this.operationTypes.update(a.tenantId, a.companyId, a.userId, id, dto);
  }
}

