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
  ForbiddenException,
  Res,
  ParseUUIDPipe,
} from '@nestjs/common';
import type { Response } from 'express';
import type { PurchaseBulkAction } from '@nusa-erp/core-manifest';
import { TenantContext } from '@nusa-erp/core-manifest';
import { PurchaseService } from './purchase.service.js';
import {
  CreatePurchaseOrderDto,
  UpdatePurchaseOrderDto,
  ConfirmPurchaseOrderDto,
  CancelPurchaseOrderDto,
  PurchaseSettingsDto,
  PurchaseBulkActionDto,
  CreateAlternativeRfqDto,
  CreateVendorProductPriceDto,
  UpdateVendorProductPriceDto,
} from './dto/purchase.dto.js';
import { AuthGuard } from '../../core/auth/guards/auth.guard.js';
import { PermissionsGuard } from '../../core/auth/guards/permissions.guard.js';
import { ModuleActiveGuard } from '../../core/modules/module-active.guard.js';
import { CurrentUser } from '../../core/auth/decorators/current-user.decorator.js';
import { RequirePermissions } from '../../core/auth/decorators/require-permissions.decorator.js';
import { PurchaseOrderInvoiceStatus, PurchaseOrderReceiptStatus, PurchaseOrderStatus } from '@prisma/client';
import { PURCHASE_SORT } from './purchase-sort.js';

/** Disabling the Purchase app stops its API too, not only its menus. */
export const PurchaseActiveGuard = ModuleActiveGuard('purchase', 'Purchase');
const PURCHASE_ORDER_STATUSES: PurchaseOrderStatus[] = Object.values(PurchaseOrderStatus);

@Controller('purchase')
@UseGuards(AuthGuard, PermissionsGuard, PurchaseActiveGuard)
export class PurchaseController {
  constructor(private readonly purchaseService: PurchaseService) {}

  private getActiveCompanyId(user: any): string {
    const companyId = user?.activeCompanyId || user?.companyId;
    if (!companyId) {
      throw new BadRequestException('No active company was found in your session.');
    }
    return companyId;
  }

  private hasPermission(user: TenantContext, code: string): boolean {
    return user.permissions.includes(code) || user.permissions.includes('purchase.manage') || user.permissions.includes('*');
  }

  /** Approving (skipping double validation) is its own permission: purchase.manage does not imply it, as on the approve route itself */
  private canApprove(user: TenantContext): boolean {
    return user.permissions.includes('purchase.approve') || user.permissions.includes('*') || user.roles.includes('system-admin');
  }

  // -------------------------------------------------------------
  // OVERVIEW & METRICS
  // -------------------------------------------------------------

  @Get('kpis')
  @RequirePermissions('purchase.read')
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
    @Query('status') status?: string,
    @Query('vendorId') vendorId?: string,
    @Query('search') search?: string,
    @Query('isRfq') isRfq?: string,
    @Query('receiptStatus') receiptStatus?: string,
    @Query('invoiceStatus') invoiceStatus?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('sortBy') sortBy?: string,
    @Query('sortOrder') sortOrder?: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    // One value or a comma-separated list, each a known status (an unknown one is a 400, not an empty list)
    const receiptStatuses = parseStatusList(receiptStatus, Object.values(PurchaseOrderReceiptStatus), 'receiptStatus');
    const invoiceStatuses = parseStatusList(invoiceStatus, Object.values(PurchaseOrderInvoiceStatus), 'invoiceStatus');
    // An unknown status or sort key is a 400 here, not a database error further down
    if (status && !PURCHASE_ORDER_STATUSES.includes(status as PurchaseOrderStatus)) {
      throw new BadRequestException(`Invalid status "${status}". Use one of: ${PURCHASE_ORDER_STATUSES.join(', ')}`);
    }
    if (startDate && Number.isNaN(Date.parse(startDate))) throw new BadRequestException('Invalid startDate');
    if (endDate && Number.isNaN(Date.parse(endDate))) throw new BadRequestException('Invalid endDate');
    if (sortBy && !Object.prototype.hasOwnProperty.call(PURCHASE_SORT, sortBy)) {
      throw new BadRequestException(`Cannot sort by "${sortBy}". Sort by one of: ${Object.keys(PURCHASE_SORT).join(', ')}`);
    }
    if (sortOrder && sortOrder !== 'asc' && sortOrder !== 'desc') throw new BadRequestException('sortOrder must be asc or desc');
    const pageNumber = Number.parseInt(page ?? '', 10);
    const limitNumber = Number.parseInt(limit ?? '', 10);
    return this.purchaseService.getOrders(user.tenantId, companyId, {
      page: Number.isFinite(pageNumber) && pageNumber > 0 ? pageNumber : 1,
      limit: Number.isFinite(limitNumber) && limitNumber > 0 ? limitNumber : 20,
      status: status as PurchaseOrderStatus | undefined,
      vendorId,
      search,
      isRfq: isRfq !== undefined ? isRfq === 'true' : undefined,
      receiptStatuses,
      invoiceStatuses,
      startDate,
      endDate,
      sortBy,
      sortOrder,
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
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.purchaseService.getOrderById(user.tenantId, companyId, id);
  }

  @Put('orders/:id')
  @RequirePermissions('purchase.update')
  async updateOrder(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: UpdatePurchaseOrderDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.purchaseService.updateOrder(
      user.tenantId,
      companyId,
      user.userId,
      id,
      body,
      this.canApprove(user),
    );
  }

  @Post('orders/:id/send')
  @RequirePermissions('purchase.update')
  async markAsSent(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.purchaseService.markAsSent(user.tenantId, companyId, user.userId, id);
  }

  @Post('orders/:id/confirm')
  @RequirePermissions('purchase.confirm')
  async confirmOrder(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body?: ConfirmPurchaseOrderDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.purchaseService.confirmOrder(user.tenantId, companyId, user.userId, id, this.canApprove(user), {
      cancelAlternatives: body?.cancelAlternatives === true,
    });
  }

  @Post('orders/:id/approve')
  @RequirePermissions('purchase.approve')
  async approveOrder(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.purchaseService.approveOrder(user.tenantId, companyId, user.userId, id);
  }

  @Post('orders/:id/lock')
  @RequirePermissions('purchase.update')
  async lockOrder(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.purchaseService.lockOrder(user.tenantId, this.getActiveCompanyId(user), user.userId, id);
  }

  @Post('orders/:id/unlock')
  @RequirePermissions('purchase.manage')
  async unlockOrder(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.purchaseService.unlockOrder(user.tenantId, this.getActiveCompanyId(user), user.userId, id);
  }

  @Post('orders/:id/reset-to-draft')
  @RequirePermissions('purchase.update')
  async resetToDraft(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.purchaseService.resetToDraft(user.tenantId, this.getActiveCompanyId(user), user.userId, id);
  }

  @Post('orders/:id/duplicate')
  @RequirePermissions('purchase.create')
  async duplicateOrder(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.purchaseService.duplicateOrder(user.tenantId, this.getActiveCompanyId(user), user.userId, id);
  }

  @Delete('orders/:id')
  @RequirePermissions('purchase.cancel')
  async deleteOrder(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.purchaseService.deleteOrder(user.tenantId, this.getActiveCompanyId(user), user.userId, id);
  }

  /** Mass action from the list: send | confirm | approve | cancel. Per-order results; permission checked per action. */
  @Post('orders-bulk/:action')
  @RequirePermissions('purchase.read')
  async bulkAction(
    @CurrentUser() user: TenantContext,
    @Param('action') action: string,
    @Body() body: PurchaseBulkActionDto,
  ) {
    const required: Record<string, string> = {
      send: 'purchase.update',
      confirm: 'purchase.confirm',
      approve: 'purchase.approve',
      cancel: 'purchase.cancel',
    };
    const permission = required[action];
    if (!permission) throw new BadRequestException('Unknown mass action');
    if (!(action === 'approve' ? this.canApprove(user) : this.hasPermission(user, permission))) {
      throw new ForbiddenException('You do not have permission to run this action');
    }
    if (action === 'cancel' && (!body.reason || body.reason.trim().length < 3)) {
      throw new BadRequestException('The cancellation reason must be at least 3 characters');
    }
    const companyId = this.getActiveCompanyId(user);
    return this.purchaseService.bulkAction(user.tenantId, companyId, user.userId, action as PurchaseBulkAction, body.ids, {
      reason: body.reason,
      canApprove: this.canApprove(user),
    });
  }

  @Get('settings')
  @RequirePermissions('purchase.read')
  async getSettings(@CurrentUser() user: TenantContext) {
    return this.purchaseService.getSettings(user.tenantId, this.getActiveCompanyId(user));
  }

  @Put('settings')
  @RequirePermissions('purchase.manage')
  async saveSettings(@CurrentUser() user: TenantContext, @Body() body: PurchaseSettingsDto) {
    return this.purchaseService.saveSettings(user.tenantId, this.getActiveCompanyId(user), user.userId, body);
  }

  /** Purchase analysis (Odoo purchase.report): groupBy purchase (monthly) | vendor | product | buyer */
  @Get('reports/analysis')
  @RequirePermissions('purchase.reports.read')
  async getAnalysis(
    @CurrentUser() user: TenantContext,
    @Query('groupBy') groupBy?: 'purchase' | 'vendor' | 'product' | 'buyer',
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.purchaseService.getAnalysis(user.tenantId, this.getActiveCompanyId(user), { groupBy, startDate, endDate });
  }

  @Post('orders/:id/cancel')
  @RequirePermissions('purchase.cancel')
  async cancelOrder(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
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
    @Param('id', new ParseUUIDPipe()) id: string,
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
    return this.purchaseService.createVendorPrice(user.tenantId, companyId, user.userId, body);
  }

  @Put('pricelists/:id')
  @RequirePermissions('purchase.pricelists.manage')
  async updateVendorPrice(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: UpdateVendorProductPriceDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.purchaseService.updateVendorPrice(user.tenantId, companyId, user.userId, id, body);
  }

  @Delete('pricelists/:id')
  @RequirePermissions('purchase.pricelists.manage')
  async deleteVendorPrice(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.purchaseService.deleteVendorPrice(user.tenantId, companyId, user.userId, id);
  }

  @Get('pricelists/suggest')
  @RequirePermissions('purchase.read')
  async getSuggestedPrice(
    @CurrentUser() user: TenantContext,
    @Query('vendorId') vendorId: string,
    @Query('productId') productId: string,
    @Query('quantity') quantity?: string,
    @Query('uomId') uomId?: string,
    @Query('date') date?: string,
    @Query('currencyCode') currencyCode?: string,
  ) {
    if (!vendorId || !productId) {
      throw new BadRequestException('The vendorId and productId parameters are required');
    }
    if (uomId && !/^[0-9a-f-]{36}$/i.test(uomId)) throw new BadRequestException('Invalid unit of measure ID');
    if (date && Number.isNaN(Date.parse(date))) throw new BadRequestException('Invalid date');
    if (currencyCode && !/^[A-Za-z]{3,10}$/.test(currencyCode)) throw new BadRequestException('Invalid currency code');
    const companyId = this.getActiveCompanyId(user);
    const qty = quantity ? Number(quantity) : 1;
    if (!Number.isFinite(qty) || qty <= 0) throw new BadRequestException('The quantity must be a number greater than 0');
    return this.purchaseService.getSuggestedVendorPrice(
      user.tenantId,
      companyId,
      vendorId,
      productId,
      qty,
      { uomId: uomId || null, date: date ? new Date(date) : undefined, currencyCode: currencyCode?.toUpperCase() },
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
    @Param('alternativeGroupId', new ParseUUIDPipe()) alternativeGroupId: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.purchaseService.getPriceComparison(
      user.tenantId,
      companyId,
      alternativeGroupId,
    );
  }
}

function parseStatusList<T extends string>(value: string | undefined, allowed: T[], name: string): T[] | undefined {
  if (!value) return undefined;
  const list = value.split(',').map((v) => v.trim()).filter(Boolean);
  const unknown = list.find((v) => !allowed.includes(v as T));
  if (unknown) throw new BadRequestException(`Invalid ${name} "${unknown}". Use one of: ${allowed.join(', ')}`);
  return list as T[];
}
