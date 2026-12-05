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
  BadRequestException,
  ParseUUIDPipe,
} from '@nestjs/common';
import { TenantContext } from '@nusa-erp/core-manifest';
import { ProductsService } from './products.service';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { QueryProductsDto } from './dto/query-products.dto';
import { AuthGuard } from '../../core/auth/guards/auth.guard';
import { PermissionsGuard } from '../../core/auth/guards/permissions.guard';
import { CurrentUser } from '../../core/auth/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/auth/decorators/require-permissions.decorator';

@Controller('products')
@UseGuards(AuthGuard, PermissionsGuard)
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  private getActiveCompanyId(user: any): string {
    const companyId = user?.activeCompanyId || user?.companyId;
    if (!companyId) {
      throw new BadRequestException('No active company found in your session.');
    }
    return companyId;
  }

  /**
   * List products with search, pagination, category & type filters
   */
  @Get()
  @RequirePermissions('products.read')
  async findAll(
    @CurrentUser() user: TenantContext,
    @Query() query: QueryProductsDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.productsService.findAll(user.tenantId, companyId, query);
  }

  /**
   * Get single product detail
   */
  @Get(':id')
  @RequirePermissions('products.read')
  async findById(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.productsService.findById(user.tenantId, companyId, id);
  }

  /**
   * Create product
   */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePermissions('products.create')
  async create(
    @CurrentUser() user: TenantContext,
    @Body() dto: CreateProductDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.productsService.create(user.tenantId, companyId, user.userId, dto);
  }

  /**
   * Update product
   */
  @Patch(':id')
  @RequirePermissions('products.update')
  async update(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateProductDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.productsService.update(user.tenantId, companyId, user.userId, id, dto);
  }

  /**
   * Archive product (soft-delete)
   */
  @Post(':id/archive')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('products.archive')
  async archive(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.productsService.archive(user.tenantId, companyId, user.userId, id);
  }

  /**
   * Restore archived product
   */
  @Post(':id/restore')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('products.archive')
  async restore(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.productsService.restore(user.tenantId, companyId, user.userId, id);
  }

  /**
   * Duplicate a product (Odoo 19 ProductTemplate.copy())
   */
  @Post(':id/duplicate')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermissions('products.create')
  async duplicate(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.productsService.duplicate(user.tenantId, companyId, user.userId, id);
  }

  /**
   * Permanently delete an unused product (refuses if referenced by documents or stock)
   */
  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('products.archive')
  async remove(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.productsService.remove(user.tenantId, companyId, user.userId, id);
  }
}
