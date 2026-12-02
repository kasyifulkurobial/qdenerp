import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { AuthGuard } from '../../core/auth/guards/auth.guard';
import { PermissionsGuard } from '../../core/auth/guards/permissions.guard';
import { CurrentUser, type AuthenticatedRequestUser } from '../../core/auth/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/auth/decorators/require-permissions.decorator';
import { PosActiveGuard, posActor } from './pos-access';
import { PosConfigService } from './pos-config.service';
import { PosSessionsService } from './pos-sessions.service';
import { PosOrdersService } from './pos-orders.service';
import { PosRefundsService } from './pos-refunds.service';
import { PosReportsService } from './pos-reports.service';
import { PosLoyaltyService } from './pos-loyalty.service';
import { PosLoyaltyAdminService } from './pos-loyalty-admin.service';
import {
  CalculateRewardsDto,
  LoyaltyProgramDto,
  CancelOrderDto,
  CheckoutDto,
  CloseSessionDto,
  LookupDto,
  OpenSessionDto,
  PaymentMethodDto,
  QueryCatalogDto,
  QueryOrdersDto,
  QueryPaymentsDto,
  QueryReportDto,
  QuerySessionsDto,
  RefundDto,
  RegisterDto,
  SessionVersionDto,
  ValidateCouponDto,
  VerifyPaymentDto,
} from './dto/pos.dto';

const uuid = new ParseUUIDPipe();
type User = AuthenticatedRequestUser;

@Controller('pos')
@UseGuards(AuthGuard, PermissionsGuard, PosActiveGuard)
export class PosController {
  constructor(
    private readonly config: PosConfigService,
    private readonly sessions: PosSessionsService,
    private readonly orders: PosOrdersService,
    private readonly refunds: PosRefundsService,
    private readonly reports: PosReportsService,
    private readonly loyalty: PosLoyaltyService,
    private readonly loyaltyAdmin: PosLoyaltyAdminService,
  ) {}

  @Get('overview')
  @RequirePermissions('pos.read')
  overview(@CurrentUser() user: User) {
    return this.reports.overview(posActor(user));
  }

  // -------------------------------------------------------------
  // CONFIGURATION
  // -------------------------------------------------------------

  @Get('registers')
  @RequirePermissions('pos.read')
  registers(@CurrentUser() user: User) {
    return this.config.registers(posActor(user));
  }

  @Get('registers/:id')
  @RequirePermissions('pos.read')
  register(@CurrentUser() user: User, @Param('id', uuid) id: string) {
    return this.config.register(posActor(user), id);
  }

  @Post('registers')
  @RequirePermissions('pos.config.manage')
  createRegister(@CurrentUser() user: User, @Body() dto: RegisterDto) {
    return this.config.createRegister(posActor(user), dto);
  }

  @Put('registers/:id')
  @RequirePermissions('pos.config.manage')
  updateRegister(@CurrentUser() user: User, @Param('id', uuid) id: string, @Body() dto: RegisterDto) {
    return this.config.updateRegister(posActor(user), id, dto);
  }

  @Get('registers/:id/catalog')
  @RequirePermissions('pos.sell')
  catalog(@CurrentUser() user: User, @Param('id', uuid) id: string, @Query() q: QueryCatalogDto) {
    return this.orders.catalog(posActor(user), id, q);
  }

  @Get('registers/:id/lots')
  @RequirePermissions('pos.sell')
  lots(@CurrentUser() user: User, @Param('id', uuid) id: string, @Query('productId', uuid) productId: string) {
    return this.orders.lots(posActor(user), id, productId);
  }

  @Get('registers/:id/lookup')
  @RequirePermissions('pos.sell')
  lookup(@CurrentUser() user: User, @Param('id', uuid) id: string, @Query() q: LookupDto) {
    return this.orders.lookup(posActor(user), id, q.code);
  }

  @Get('payment-methods')
  @RequirePermissions('pos.read')
  paymentMethods(@CurrentUser() user: User) {
    return this.config.paymentMethods(posActor(user));
  }

  @Post('payment-methods')
  @RequirePermissions('pos.config.manage')
  createPaymentMethod(@CurrentUser() user: User, @Body() dto: PaymentMethodDto) {
    return this.config.createPaymentMethod(posActor(user), dto);
  }

  @Put('payment-methods/:id')
  @RequirePermissions('pos.config.manage')
  updatePaymentMethod(@CurrentUser() user: User, @Param('id', uuid) id: string, @Body() dto: PaymentMethodDto) {
    return this.config.updatePaymentMethod(posActor(user), id, dto);
  }

  // -------------------------------------------------------------
  // LOYALTY & REWARDS (Odoo 19 pos_loyalty parity)
  // -------------------------------------------------------------

  @Get('loyalty/programs')
  @RequirePermissions('pos.read')
  loyaltyPrograms(@CurrentUser() user: User) {
    const actor = posActor(user);
    return this.loyalty.getPrograms(actor.tenantId, actor.companyId);
  }

  @Get('loyalty/manage')
  @RequirePermissions('pos.config.manage')
  manageList(@CurrentUser() user: User) {
    return this.loyaltyAdmin.list(posActor(user));
  }

  @Get('loyalty/manage/:id')
  @RequirePermissions('pos.config.manage')
  manageGet(@CurrentUser() user: User, @Param('id', uuid) id: string) {
    return this.loyaltyAdmin.get(posActor(user), id);
  }

  @Post('loyalty/manage')
  @RequirePermissions('pos.config.manage')
  manageCreate(@CurrentUser() user: User, @Body() dto: LoyaltyProgramDto) {
    return this.loyaltyAdmin.save(posActor(user), null, dto);
  }

  @Put('loyalty/manage/:id')
  @RequirePermissions('pos.config.manage')
  manageUpdate(@CurrentUser() user: User, @Param('id', uuid) id: string, @Body() dto: LoyaltyProgramDto) {
    return this.loyaltyAdmin.save(posActor(user), id, dto);
  }

  @Post('loyalty/validate-coupon')
  @RequirePermissions('pos.sell')
  validateCoupon(@CurrentUser() user: User, @Body() dto: ValidateCouponDto) {
    const actor = posActor(user);
    return this.loyalty.validateCoupon(actor.tenantId, actor.companyId, dto);
  }

  @Post('loyalty/calculate-rewards')
  @RequirePermissions('pos.sell')
  calculateRewards(@CurrentUser() user: User, @Body() dto: CalculateRewardsDto) {
    const actor = posActor(user);
    return this.loyalty.calculateRewards(actor.tenantId, actor.companyId, dto);
  }

  // -------------------------------------------------------------
  // SESSIONS
  // -------------------------------------------------------------

  @Get('sessions')
  @RequirePermissions('pos.read')
  listSessions(@CurrentUser() user: User, @Query() q: QuerySessionsDto) {
    return this.sessions.list(posActor(user), q);
  }

  @Get('sessions/:id')
  @RequirePermissions('pos.read')
  session(@CurrentUser() user: User, @Param('id', uuid) id: string) {
    return this.sessions.summary(posActor(user), id);
  }

  @Post('sessions')
  @RequirePermissions('pos.sessions.open')
  openSession(@CurrentUser() user: User, @Body() dto: OpenSessionDto) {
    return this.sessions.open(posActor(user), dto);
  }

  @Post('sessions/:id/closing')
  @RequirePermissions('pos.sessions.close')
  startClosing(@CurrentUser() user: User, @Param('id', uuid) id: string, @Body() dto: SessionVersionDto) {
    return this.sessions.setClosing(posActor(user), id, dto.version, true);
  }

  @Post('sessions/:id/resume')
  @RequirePermissions('pos.sessions.close')
  resume(@CurrentUser() user: User, @Param('id', uuid) id: string, @Body() dto: SessionVersionDto) {
    return this.sessions.setClosing(posActor(user), id, dto.version, false);
  }

  @Post('sessions/:id/close')
  @RequirePermissions('pos.sessions.close')
  closeSession(@CurrentUser() user: User, @Param('id', uuid) id: string, @Body() dto: CloseSessionDto) {
    return this.sessions.close(posActor(user), id, dto);
  }

  // -------------------------------------------------------------
  // ORDERS & PAYMENTS
  // -------------------------------------------------------------

  @Get('orders')
  @RequirePermissions('pos.read')
  listOrders(@CurrentUser() user: User, @Query() q: QueryOrdersDto) {
    return this.orders.list(posActor(user), q);
  }

  @Get('orders/by-key/:key')
  @RequirePermissions('pos.sell')
  orderByKey(@CurrentUser() user: User, @Param('key', uuid) key: string) {
    return this.orders.getByKey(posActor(user), key);
  }

  @Get('orders/:id')
  @RequirePermissions('pos.read')
  order(@CurrentUser() user: User, @Param('id', uuid) id: string) {
    return this.orders.get(posActor(user), id);
  }

  @Get('orders/:id/pdf')
  @RequirePermissions('pos.read')
  async receiptPdf(@CurrentUser() user: User, @Param('id', uuid) id: string, @Res() res: Response) {
    const file = await this.reports.receiptPdf(posActor(user), id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${file.filename}"`);
    res.send(file.buffer);
  }

  @Post('orders')
  @RequirePermissions('pos.sell')
  checkout(@CurrentUser() user: User, @Body() dto: CheckoutDto) {
    return this.orders.checkout(posActor(user), dto);
  }

  @Post('orders/:id/payments/:paymentId/verify')
  @RequirePermissions('pos.payments.verify')
  verifyPayment(@CurrentUser() user: User, @Param('id', uuid) id: string, @Param('paymentId', uuid) paymentId: string, @Body() dto: VerifyPaymentDto) {
    return this.orders.verifyPayment(posActor(user), id, paymentId, dto);
  }

  @Post('orders/:id/cancel')
  @RequirePermissions('pos.sell')
  cancelOrder(@CurrentUser() user: User, @Param('id', uuid) id: string, @Body() dto: CancelOrderDto) {
    return this.orders.cancel(posActor(user), id, dto);
  }

  @Post('orders/:id/refunds')
  @RequirePermissions('pos.orders.refund')
  refund(@CurrentUser() user: User, @Param('id', uuid) id: string, @Body() dto: RefundDto) {
    return this.refunds.refund(posActor(user), id, dto);
  }

  @Get('payments')
  @RequirePermissions('pos.read')
  payments(@CurrentUser() user: User, @Query() q: QueryPaymentsDto) {
    return this.reports.payments(posActor(user), q);
  }

  // -------------------------------------------------------------
  // REPORTS & INTEGRATIONS
  // -------------------------------------------------------------

  @Get('reports/summary')
  @RequirePermissions('pos.reports.read')
  report(@CurrentUser() user: User, @Query() q: QueryReportDto) {
    return this.reports.report(posActor(user), q);
  }

  @Get('integrations/products/:id')
  @RequirePermissions('pos.read')
  productOrders(@CurrentUser() user: User, @Param('id', uuid) id: string) {
    return this.reports.relatedCount(posActor(user), { productId: id });
  }

  @Get('integrations/contacts/:id')
  @RequirePermissions('pos.read')
  contactOrders(@CurrentUser() user: User, @Param('id', uuid) id: string) {
    return this.reports.relatedCount(posActor(user), { customerId: id });
  }
}
