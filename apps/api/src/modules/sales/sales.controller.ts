import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Query,
  Body,
  UseGuards,
  BadRequestException,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { TenantContext } from '@nusa-erp/core-manifest';
import { SalesService } from './sales.service';
import {
  CreateSalesOrderDto,
  UpdateSalesOrderDto,
  CancelSalesOrderDto,
  QuerySalesOrderDto,
  SendOrderEmailDto,
} from './dto/sales.dto';
import { AuthGuard } from '../../core/auth/guards/auth.guard';
import { PermissionsGuard } from '../../core/auth/guards/permissions.guard';
import { CurrentUser } from '../../core/auth/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/auth/decorators/require-permissions.decorator';

@Controller('sales')
@UseGuards(AuthGuard, PermissionsGuard)
export class SalesController {
  constructor(private readonly salesService: SalesService) {}

  private getActiveCompanyId(user: any): string {
    const companyId = user?.activeCompanyId || user?.companyId;
    if (!companyId) {
      throw new BadRequestException('No active company found in your session');
    }
    return companyId;
  }

  // -------------------------------------------------------------
  // DASHBOARD METRICS
  // -------------------------------------------------------------

  @Get('dashboard')
  @RequirePermissions('sales.reports.read')
  async getDashboard(@CurrentUser() user: TenantContext) {
    const companyId = this.getActiveCompanyId(user);
    return this.salesService.getDashboardMetrics(user.tenantId, companyId);
  }

  // -------------------------------------------------------------
  // QUOTATIONS
  // -------------------------------------------------------------

  @Get('quotations')
  @RequirePermissions('sales.read')
  async findQuotations(
    @CurrentUser() user: TenantContext,
    @Query() query: QuerySalesOrderDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.salesService.findQuotations(user.tenantId, companyId, query);
  }

  // -------------------------------------------------------------
  // ORDERS
  // -------------------------------------------------------------

  @Get('orders')
  @RequirePermissions('sales.read')
  async findOrders(
    @CurrentUser() user: TenantContext,
    @Query() query: QuerySalesOrderDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.salesService.findOrders(user.tenantId, companyId, query);
  }

  @Get('orders/to-invoice')
  @RequirePermissions('sales.read')
  async findOrdersToInvoice(
    @CurrentUser() user: TenantContext,
    @Query() query: QuerySalesOrderDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.salesService.findOrders(user.tenantId, companyId, {
      ...query,
      invoiceStatus: 'TO_INVOICE',
    });
  }

  @Get('orders/:id')
  @RequirePermissions('sales.read')
  async findById(
    @CurrentUser() user: TenantContext,
    @Param('id') id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.salesService.findById(user.tenantId, companyId, id);
  }

  @Post('orders')
  @RequirePermissions('sales.create')
  async createSalesOrder(
    @CurrentUser() user: TenantContext,
    @Body() dto: CreateSalesOrderDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.salesService.createSalesOrder(
      user.tenantId,
      companyId,
      user.userId,
      dto,
    );
  }

  @Patch('orders/:id')
  @RequirePermissions('sales.update')
  async updateSalesOrder(
    @CurrentUser() user: TenantContext,
    @Param('id') id: string,
    @Body() dto: UpdateSalesOrderDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.salesService.updateSalesOrder(
      user.tenantId,
      companyId,
      user.userId,
      id,
      dto,
    );
  }

  @Post('orders/:id/mark-sent')
  @RequirePermissions('sales.update')
  async markAsSent(
    @CurrentUser() user: TenantContext,
    @Param('id') id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.salesService.markAsSent(
      user.tenantId,
      companyId,
      user.userId,
      id,
    );
  }

  @Post('orders/:id/confirm')
  @RequirePermissions('sales.confirm')
  async confirmOrder(
    @CurrentUser() user: TenantContext,
    @Param('id') id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.salesService.confirmOrder(
      user.tenantId,
      companyId,
      user.userId,
      id,
    );
  }

  @Post('orders/:id/cancel')
  @RequirePermissions('sales.cancel')
  async cancelOrder(
    @CurrentUser() user: TenantContext,
    @Param('id') id: string,
    @Body() dto: CancelSalesOrderDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.salesService.cancelOrder(
      user.tenantId,
      companyId,
      user.userId,
      id,
      dto,
    );
  }

  @Get('orders/:id/pdf')
  @RequirePermissions('sales.read')
  async getOrderPdf(
    @CurrentUser() user: TenantContext,
    @Param('id') id: string,
    @Query('type') type: 'quotation' | 'order',
    @Res() res: Response,
  ) {
    const companyId = this.getActiveCompanyId(user);
    const pdfBuffer = await this.salesService.generateOrderPdf(
      user.tenantId,
      companyId,
      id,
      type || 'quotation',
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="sales-${id}.pdf"`);
    res.end(pdfBuffer);
  }

  @Post('orders/:id/lock')
  @RequirePermissions('sales.update')
  async lockOrder(
    @CurrentUser() user: TenantContext,
    @Param('id') id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.salesService.lockOrder(user.tenantId, companyId, user.userId, id);
  }

  @Post('orders/:id/unlock')
  @RequirePermissions('sales.update')
  async unlockOrder(
    @CurrentUser() user: TenantContext,
    @Param('id') id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.salesService.unlockOrder(user.tenantId, companyId, user.userId, id);
  }

  @Post('orders/:id/set-to-quotation')
  @RequirePermissions('sales.update')
  async setToQuotation(
    @CurrentUser() user: TenantContext,
    @Param('id') id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.salesService.setToQuotation(user.tenantId, companyId, user.userId, id);
  }

  @Post('orders/:id/send-email')
  @RequirePermissions('sales.update')
  async sendOrderEmail(
    @CurrentUser() user: TenantContext,
    @Param('id') id: string,
    @Body() dto: SendOrderEmailDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.salesService.sendOrderEmail(user.tenantId, companyId, user.userId, id, dto);
  }

  @Get('orders/:id/whatsapp-share')
  @RequirePermissions('sales.read')
  async getWhatsAppShare(
    @CurrentUser() user: TenantContext,
    @Param('id') id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.salesService.getWhatsAppShare(user.tenantId, companyId, id);
  }
}

