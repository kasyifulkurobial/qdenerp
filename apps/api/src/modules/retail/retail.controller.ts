import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../../core/auth/guards/auth.guard';
import { PermissionsGuard } from '../../core/auth/guards/permissions.guard';
import { CurrentUser, type AuthenticatedRequestUser } from '../../core/auth/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/auth/decorators/require-permissions.decorator';
import { ModuleActiveGuard, moduleActor } from '../../core/modules/module-active.guard';
import { RetailService } from './retail.service';
import { PriceListDto, RetailCatalogQueryDto } from './dto/retail.dto';

export const RetailActiveGuard = ModuleActiveGuard('retail', 'Retail');
const uuid = new ParseUUIDPipe();
const optionalUuid = new ParseUUIDPipe({ optional: true });
type User = AuthenticatedRequestUser;

@Controller('retail')
@UseGuards(AuthGuard, PermissionsGuard, RetailActiveGuard)
export class RetailController {
  constructor(private readonly retail: RetailService) {}

  @Get('catalog')
  @RequirePermissions('retail.read')
  catalog(@CurrentUser() user: User, @Query() q: RetailCatalogQueryDto) {
    return this.retail.catalog(moduleActor(user), q);
  }

  @Get('lookup')
  @RequirePermissions('retail.read')
  lookup(@CurrentUser() user: User, @Query('code') code: string, @Query('registerId', optionalUuid) registerId?: string) {
    return this.retail.lookup(moduleActor(user), String(code ?? '').slice(0, 100), registerId ?? null);
  }

  @Get('price-preview')
  @RequirePermissions('retail.read')
  pricePreview(@CurrentUser() user: User, @Query('productId', uuid) productId: string, @Query('registerId', optionalUuid) registerId?: string) {
    return this.retail.pricePreview(moduleActor(user), productId, registerId ?? null);
  }

  @Get('price-lists')
  @RequirePermissions('retail.read')
  priceLists(@CurrentUser() user: User) {
    return this.retail.priceLists(moduleActor(user));
  }

  @Get('price-lists/:id')
  @RequirePermissions('retail.read')
  priceList(@CurrentUser() user: User, @Param('id', uuid) id: string) {
    return this.retail.priceList(moduleActor(user), id);
  }

  @Post('price-lists')
  @RequirePermissions('retail.pricelists.manage')
  createPriceList(@CurrentUser() user: User, @Body() dto: PriceListDto) {
    return this.retail.savePriceList(moduleActor(user), null, dto);
  }

  @Put('price-lists/:id')
  @RequirePermissions('retail.pricelists.manage')
  updatePriceList(@CurrentUser() user: User, @Param('id', uuid) id: string, @Body() dto: PriceListDto) {
    return this.retail.savePriceList(moduleActor(user), id, dto);
  }
}
