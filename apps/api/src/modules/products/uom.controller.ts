import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Query,
  Body,
  UseGuards,
  HttpCode,
  HttpStatus,
  ParseUUIDPipe,
} from '@nestjs/common';
import { TenantContext } from '@nusa-erp/core-manifest';
import { UomService } from './uom.service';
import { CreateUomCategoryDto, CreateUomDto, UpdateUomDto, ConvertUomDto } from './dto/uom.dto';
import { AuthGuard } from '../../core/auth/guards/auth.guard';
import { PermissionsGuard } from '../../core/auth/guards/permissions.guard';
import { CurrentUser } from '../../core/auth/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/auth/decorators/require-permissions.decorator';

@Controller('uom')
@UseGuards(AuthGuard, PermissionsGuard)
export class UomController {
  constructor(private readonly uomService: UomService) {}

  /**
   * List all UoM categories with member units
   */
  @Get('categories')
  @RequirePermissions('products.read')
  async getCategories(@CurrentUser() user: TenantContext) {
    return this.uomService.getCategories(user.tenantId);
  }

  /**
   * Create a new UoM category
   */
  @Post('categories')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermissions('products.uom.manage')
  async createCategory(
    @CurrentUser() user: TenantContext,
    @Body() dto: CreateUomCategoryDto,
  ) {
    return this.uomService.createCategory(user.tenantId, user.userId, dto);
  }

  /**
   * List all units of measure
   */
  @Get()
  @RequirePermissions('products.read')
  async getUoms(
    @CurrentUser() user: TenantContext,
    @Query('categoryId') categoryId?: string,
    @Query('activeOnly') activeOnly?: string,
  ) {
    return this.uomService.getUoms(user.tenantId, categoryId, activeOnly === 'true');
  }

  /**
   * Create a new unit of measure
   */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePermissions('products.uom.manage')
  async createUom(
    @CurrentUser() user: TenantContext,
    @Body() dto: CreateUomDto,
  ) {
    return this.uomService.createUom(user.tenantId, user.userId, dto);
  }

  /**
   * Update an existing unit of measure
   */
  @Patch(':id')
  @RequirePermissions('products.uom.manage')
  async updateUom(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateUomDto,
  ) {
    return this.uomService.updateUom(user.tenantId, user.userId, id, dto);
  }

  /**
   * Delete an unused unit of measure (refuses base units or referenced units)
   */
  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('products.uom.manage')
  async deleteUom(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.uomService.deleteUom(user.tenantId, user.userId, id);
  }

  /**
   * Convert quantity between two UoMs in the same category
   */
  @Post('convert')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('products.read')
  async convert(
    @CurrentUser() user: TenantContext,
    @Body() dto: ConvertUomDto,
  ) {
    return this.uomService.convert(user.tenantId, dto);
  }
}
