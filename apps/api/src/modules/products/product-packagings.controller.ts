import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  UseGuards,
  BadRequestException,
  ParseUUIDPipe,
} from '@nestjs/common';
import { TenantContext } from '@nusa-erp/core-manifest';
import { ProductPackagingsService } from './product-packagings.service';
import {
  CreateProductPackagingDto,
  UpdateProductPackagingDto,
} from './dto/product-packaging.dto';
import { AuthGuard } from '../../core/auth/guards/auth.guard';
import { PermissionsGuard } from '../../core/auth/guards/permissions.guard';
import { ModuleActiveGuard } from '../../core/modules/module-active.guard';
import { CurrentUser } from '../../core/auth/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/auth/decorators/require-permissions.decorator';

export const ProductPackagingsActiveGuard = ModuleActiveGuard('products', 'Products');

@Controller('products')
@UseGuards(AuthGuard, PermissionsGuard, ProductPackagingsActiveGuard)
export class ProductPackagingsController {
  constructor(private readonly packagingService: ProductPackagingsService) {}

  private getActiveCompanyId(user: any): string {
    const companyId = user?.activeCompanyId || user?.companyId;
    if (!companyId) {
      throw new BadRequestException('No active company found in your session.');
    }
    return companyId;
  }

  /**
   * Fast Barcode Scanner Lookup (detects either direct product barcode or packaging barcode)
   */
  @Get('lookup-barcode/:barcode')
  @RequirePermissions('products.read')
  async lookupBarcode(
    @CurrentUser() user: TenantContext,
    @Param('barcode') barcode: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.packagingService.lookupBarcode(user.tenantId, companyId, barcode);
  }

  /**
   * List packagings for a specific product
   */
  @Get(':productId/packagings')
  @RequirePermissions('products.read')
  async findByProductId(
    @CurrentUser() user: TenantContext,
    @Param('productId', new ParseUUIDPipe()) productId: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.packagingService.findByProductId(user.tenantId, companyId, productId);
  }

  /**
   * Create new packaging for a product
   */
  @Post(':productId/packagings')
  @RequirePermissions('products.update')
  async create(
    @CurrentUser() user: TenantContext,
    @Param('productId', new ParseUUIDPipe()) productId: string,
    @Body() dto: CreateProductPackagingDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.packagingService.create(user.tenantId, companyId, user.userId, productId, dto);
  }

  /**
   * Get single packaging by ID
   */
  @Get('packagings/:id')
  @RequirePermissions('products.read')
  async findById(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.packagingService.findById(user.tenantId, companyId, id);
  }

  /**
   * Update packaging
   */
  @Patch('packagings/:id')
  @RequirePermissions('products.update')
  async update(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateProductPackagingDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.packagingService.update(user.tenantId, companyId, user.userId, id, dto);
  }

  /**
   * Delete packaging
   */
  @Delete('packagings/:id')
  @RequirePermissions('products.update')
  async delete(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.packagingService.delete(user.tenantId, companyId, user.userId, id);
  }
}

