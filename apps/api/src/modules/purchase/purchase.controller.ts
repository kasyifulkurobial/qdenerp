import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Param,
  Query,
  Body,
  UseGuards,
  BadRequestException,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { TenantContext } from '@nusa-erp/core-manifest';
import { PurchaseService } from './purchase.service.js';
import {
  CreatePurchaseOrderDto,
  UpdatePurchaseOrderDto,
  CancelPurchaseOrderDto,
  CreateAlternativeRfqDto,
  CreateVendorProductPriceDto,
  UpdateVendorProductPriceDto,
} from './dto/purchase.dto.js';
import { AuthGuard } from '../../core/auth/guards/auth.guard.js';
import { PermissionsGuard } from '../../core/auth/guards/permissions.guard.js';
import { CurrentUser } from '../../core/auth/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../core/auth/decorators/require-permissions.decorator.js';

@Controller('purchase')
@UseGuards(AuthGuard, PermissionsGuard)
export class PurchaseController {
  constructor(private readonly purchaseService: PurchaseService) {}

  private getActiveCompanyId(user: any): string {
    const companyId = user?.activeCompanyId || user?.companyId;
    if (!companyId) {
      throw new BadRequestException('Konteks perusahaan aktif tidak ditemukan dalam sesi login Anda.');
    }
    return companyId;
  }

  // -------------------------------------------------------------
  // OVERVIEW & METRICS
  // -------------------------------------------------------------

  @Get('kpis')
  @RequirePermissions('purchase.reports.read')
  async getKpis(@CurrentUser() user: TenantContext) {
    const companyId = this.getActiveCompanyId(user);
    return this.purchaseService.getKpis(user.tenantId, companyId);
  }

  // -------------------------------------------------------------
  // PURCHASE ORDERS / RFQS
  // -------------------------------------------------------------

  @Get('orders')
  @RequirePermissions('purchase.read')
  async getOrders(
    @CurrentUser() user: TenantContext,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('status') status?: any,
    @Query('vendorId') vendorId?: string,
    @Query('search') search?: string,
    @Query('isRfq') isRfq?: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.purchaseService.getOrders(user.tenantId, companyId, {
      page: page ? parseInt(page, 10) : 1,
      limit: limit ? parseInt(limit, 10) : 20,
      status,
      vendorId,
      search,
      isRfq: isRfq !== undefined ? isRfq === 'true' : undefined,
    });
  }

  @Post('orders')
  @RequirePermissions('purchase.create')
  async createOrder(
    @CurrentUser() user: TenantContext,
    @Body() body: CreatePurchaseOrderDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.purchaseService.createOrder(
      user.tenantId,
      companyId,
      user.userId,
      body,
    );
  }

  @Get('orders/:id')
  @RequirePermissions('purchase.read')
  async getOrder(
    @CurrentUser() user: TenantContext,
    @Param('id') id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.purchaseService.getOrderById(user.tenantId, companyId, id);
  }

  @Put('orders/:id')
  @RequirePermissions('purchase.update')
  async updateOrder(
    @CurrentUser() user: TenantContext,
    @Param('id') id: string,
    @Body() body: UpdatePurchaseOrderDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.purchaseService.updateOrder(
      user.tenantId,
      companyId,
      user.userId,
      id,
      body,
    );
  }

  @Post('orders/:id/send')
  @RequirePermissions('purchase.update')
  async markAsSent(
    @CurrentUser() user: TenantContext,
    @Param('id') id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.purchaseService.markAsSent(user.tenantId, companyId, user.userId, id);
  }

  @Post('orders/:id/confirm')
  @RequirePermissions('purchase.confirm')
  async confirmOrder(
    @CurrentUser() user: TenantContext,
    @Param('id') id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.purchaseService.confirmOrder(user.tenantId, companyId, user.userId, id);
  }

  @Post('orders/:id/cancel')
  @RequirePermissions('purchase.cancel')
  async cancelOrder(
    @CurrentUser() user: TenantContext,
    @Param('id') id: string,
    @Body() body: CancelPurchaseOrderDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.purchaseService.cancelOrder(
      user.tenantId,
      companyId,
      user.userId,
      id,
      body.reason,
    );
  }

  @Get('orders/:id/pdf')
  @RequirePermissions('purchase.read')
  async getOrderPdf(
    @CurrentUser() user: TenantContext,
    @Param('id') id: string,
    @Query('type') type: 'rfq' | 'po',
    @Res() res: Response,
  ) {
    const companyId = this.getActiveCompanyId(user);
    const pdfBuffer = await this.purchaseService.generateOrderPdf(
      user.tenantId,
      companyId,
      id,
      type || 'rfq',
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="purchase-${id}.pdf"`);
    res.end(pdfBuffer);
  }

  // -------------------------------------------------------------
  // VENDOR PRICE LISTS
  // -------------------------------------------------------------

  @Get('pricelists')
  @RequirePermissions('purchase.read')
  async getVendorPrices(
    @CurrentUser() user: TenantContext,
    @Query('vendorId') vendorId?: string,
    @Query('productId') productId?: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.purchaseService.getVendorPrices(user.tenantId, companyId, {
      vendorId,
      productId,
    });
  }

  @Post('pricelists')
  @RequirePermissions('purchase.pricelists.manage')
  async createVendorPrice(
    @CurrentUser() user: TenantContext,
    @Body() body: CreateVendorProductPriceDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.purchaseService.createVendorPrice(user.tenantId, companyId, body);
  }

  @Put('pricelists/:id')
  @RequirePermissions('purchase.pricelists.manage')
  async updateVendorPrice(
    @CurrentUser() user: TenantContext,
    @Param('id') id: string,
    @Body() body: UpdateVendorProductPriceDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.purchaseService.updateVendorPrice(user.tenantId, companyId, id, body);
  }

  @Delete('pricelists/:id')
  @RequirePermissions('purchase.pricelists.manage')
  async deleteVendorPrice(
    @CurrentUser() user: TenantContext,
    @Param('id') id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.purchaseService.deleteVendorPrice(user.tenantId, companyId, id);
  }

  @Get('pricelists/suggest')
  @RequirePermissions('purchase.read')
  async getSuggestedPrice(
    @CurrentUser() user: TenantContext,
    @Query('vendorId') vendorId: string,
    @Query('productId') productId: string,
    @Query('quantity') quantity?: string,
  ) {
    if (!vendorId || !productId) {
      throw new BadRequestException('Parameter vendorId dan productId wajib diisi');
    }
    const companyId = this.getActiveCompanyId(user);
    const qty = quantity ? parseFloat(quantity) : 1;
    return this.purchaseService.getSuggestedVendorPrice(
      user.tenantId,
      companyId,
      vendorId,
      productId,
      qty,
    );
  }

  // -------------------------------------------------------------
  // ALTERNATIVES & PRICE COMPARISON
  // -------------------------------------------------------------

  @Post('alternatives')
  @RequirePermissions('purchase.create')
  async createAlternative(
    @CurrentUser() user: TenantContext,
    @Body() body: CreateAlternativeRfqDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.purchaseService.createAlternativeRfq(
      user.tenantId,
      companyId,
      user.userId,
      body,
    );
  }

  @Get('comparison/:alternativeGroupId')
  @RequirePermissions('purchase.read')
  async getPriceComparison(
    @CurrentUser() user: TenantContext,
    @Param('alternativeGroupId') alternativeGroupId: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.purchaseService.getPriceComparison(
      user.tenantId,
      companyId,
      alternativeGroupId,
    );
  }
}
