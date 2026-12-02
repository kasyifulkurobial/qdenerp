import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../../core/auth/guards/auth.guard';
import { PermissionsGuard } from '../../core/auth/guards/permissions.guard';
import { CurrentUser, type AuthenticatedRequestUser } from '../../core/auth/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/auth/decorators/require-permissions.decorator';
import { InventoryActiveGuard, toActor } from './inventory-access';
import { SaveStorageCategoryDto, StorageCategoriesService } from './storage-categories.service';

@Controller('inventory/storage-categories')
@UseGuards(AuthGuard, PermissionsGuard, InventoryActiveGuard)
export class StorageCategoriesController {
  constructor(private readonly categories: StorageCategoriesService) {}

  @Get()
  @RequirePermissions('inventory.read')
  list(@CurrentUser() user: AuthenticatedRequestUser, @Query('includeInactive') includeInactive?: string) {
    return this.categories.list(toActor(user), includeInactive === 'true');
  }

  @Get(':id')
  @RequirePermissions('inventory.read')
  get(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.categories.get(toActor(user), id);
  }

  @Post()
  @RequirePermissions('inventory.warehouses.manage')
  create(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: SaveStorageCategoryDto) {
    return this.categories.create(toActor(user), dto);
  }

  @Put(':id')
  @RequirePermissions('inventory.warehouses.manage')
  update(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SaveStorageCategoryDto) {
    return this.categories.update(toActor(user), id, dto);
  }

  @Delete(':id')
  @RequirePermissions('inventory.warehouses.manage')
  remove(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.categories.remove(toActor(user), id);
  }
}
