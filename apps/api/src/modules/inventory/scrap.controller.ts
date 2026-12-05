import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { AuthGuard } from '../../core/auth/guards/auth.guard';
import { PermissionsGuard } from '../../core/auth/guards/permissions.guard';
import { CurrentUser, type AuthenticatedRequestUser } from '../../core/auth/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/auth/decorators/require-permissions.decorator';
import { InventoryActiveGuard, CostVisibilityInterceptor, toActor } from './inventory-access';
import { ScrapService } from './scrap.service';
import {
  CreateScrapOrderDto,
  QueryScrapOrdersDto,
  ValidateScrapOrderDto,
} from './dto/inventory.dto';

@Controller('inventory/scraps')
@UseGuards(AuthGuard, PermissionsGuard, InventoryActiveGuard)
@UseInterceptors(CostVisibilityInterceptor)
export class ScrapController {
  constructor(private readonly scrapService: ScrapService) {}

  @Get()
  @RequirePermissions('inventory.read')
  findAll(@CurrentUser() user: AuthenticatedRequestUser, @Query() query: QueryScrapOrdersDto) {
    return this.scrapService.findAll(toActor(user), query);
  }

  @Post()
  @RequirePermissions('inventory.adjustments.manage')
  create(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: CreateScrapOrderDto) {
    return this.scrapService.create(toActor(user), dto);
  }

  @Get(':id')
  @RequirePermissions('inventory.read')
  findById(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.scrapService.findById(toActor(user), id);
  }

  @Post(':id/validate')
  @RequirePermissions('inventory.adjustments.manage')
  validate(
    @CurrentUser() user: AuthenticatedRequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ValidateScrapOrderDto,
  ) {
    return this.scrapService.validate(toActor(user), id, dto);
  }

  @Post(':id/cancel')
  @RequirePermissions('inventory.adjustments.manage')
  cancel(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.scrapService.cancel(toActor(user), id);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('inventory.adjustments.manage')
  async remove(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.scrapService.remove(toActor(user), id);
  }
}

