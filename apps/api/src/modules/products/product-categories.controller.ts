import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  UseGuards,
  HttpCode,
  HttpStatus,
  BadRequestException,
  ParseUUIDPipe,
} from '@nestjs/common';
import { TenantContext } from '@nusa-erp/core-manifest';
import { ProductCategoriesService } from './product-categories.service';
import { CreateProductCategoryDto, UpdateProductCategoryDto } from './dto/category.dto';
import { AuthGuard } from '../../core/auth/guards/auth.guard';
import { PermissionsGuard } from '../../core/auth/guards/permissions.guard';
import { CurrentUser } from '../../core/auth/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/auth/decorators/require-permissions.decorator';

@Controller('product-categories')
@UseGuards(AuthGuard, PermissionsGuard)
export class ProductCategoriesController {
  constructor(private readonly categoriesService: ProductCategoriesService) {}

  private getActiveCompanyId(user: any): string {
    const companyId = user?.activeCompanyId || user?.companyId;
    if (!companyId) {
      throw new BadRequestException('No active company found in your session.');
    }
    return companyId;
  }

  /**
   * List all categories for active company
   */
  @Get()
  @RequirePermissions('products.read')
  async findAll(@CurrentUser() user: TenantContext) {
    const companyId = this.getActiveCompanyId(user);
    return this.categoriesService.findAll(user.tenantId, companyId);
  }

  /**
   * Get category detail
   */
  @Get(':id')
  @RequirePermissions('products.read')
  async findById(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.categoriesService.findById(user.tenantId, companyId, id);
  }

  /**
   * Create category
   */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePermissions('products.categories.manage')
  async create(
    @CurrentUser() user: TenantContext,
    @Body() dto: CreateProductCategoryDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.categoriesService.create(user.tenantId, companyId, user.userId, dto);
  }

  /**
   * Update category
   */
  @Patch(':id')
  @RequirePermissions('products.categories.manage')
  async update(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateProductCategoryDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.categoriesService.update(user.tenantId, companyId, user.userId, id, dto);
  }

  /**
   * Delete category
   */
  @Delete(':id')
  @RequirePermissions('products.categories.manage')
  async delete(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.categoriesService.delete(user.tenantId, companyId, user.userId, id);
  }
}
