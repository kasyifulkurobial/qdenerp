import {
  BadRequestException,
  Body,
  CanActivate,
  Controller,
  Delete,
  ExecutionContext,
  ForbiddenException,
  Get,
  Injectable,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuthGuard } from '../../core/auth/guards/auth.guard';
import { PermissionsGuard } from '../../core/auth/guards/permissions.guard';
import { CurrentUser, type AuthenticatedRequestUser } from '../../core/auth/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/auth/decorators/require-permissions.decorator';
import { INVOICING_MODULE_ID } from './invoicing.constants';
import { InvoicesService, InvoicingActor } from './invoices.service';
import { PaymentsService } from './payments.service';
import { OrderInvoicingService } from './order-invoicing.service';
import { InvoicingReportsService } from './invoicing-reports.service';
import { InvoicingPdfService } from './invoicing-pdf.service';
import { EfakturService } from './efaktur.service';
import { WithholdingService } from './withholding.service';
import {
  ApplyCreditDto,
  CancelDto,
  CreateFromPurchaseOrderDto,
  CreateFromSalesOrderDto,
  CreateInvoiceDto,
  CreatePaymentJournalDto,
  ExportEfakturDto,
  QueryEfakturDto,
  UpdateEfakturDto,
  QueryInvoicesDto,
  QueryPaymentsDto,
  RefundPaymentDto,
  RegisterPaymentDto,
  UpdateAccountDto,
  UpdateInvoiceDto,
  VersionDto,
  OptionalVersionDto,
  QueryAgedBalancesDto,
  QueryPartnerLedgerDto,
  QueryWithholdingCertificatesDto,
  UpdateWithholdingCertificateDto,
} from './dto/invoicing.dto';

/** Rejects every invoicing request while the module is not installed for the tenant. Runs after AuthGuard. */
@Injectable()
export class InvoicingActiveGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const user = context.switchToHttp().getRequest().user as AuthenticatedRequestUser | undefined;
    if (!user) throw new ForbiddenException('Akses ditolak: Autentikasi diperlukan');
    const inst = await this.prisma.moduleInstallation.findUnique({
      where: { tenantId_moduleId: { tenantId: user.tenantId, moduleId: INVOICING_MODULE_ID } },
      select: { status: true },
    });
    if (inst?.status !== 'INSTALLED') throw new ForbiddenException('The Invoicing module is not installed or is disabled for this tenant.');
    return true;
  }
}

function actor(user: AuthenticatedRequestUser): InvoicingActor {
  if (!user?.activeCompanyId) throw new BadRequestException('No active company was found in your session.');
  return { tenantId: user.tenantId, companyId: user.activeCompanyId, userId: user.id ?? null };
}

function sendPdf(res: Response, file: { buffer: Buffer; filename: string }) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${file.filename}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.end(file.buffer);
}

const uuid = new ParseUUIDPipe();

@Controller('invoicing')
@UseGuards(AuthGuard, PermissionsGuard, InvoicingActiveGuard)
export class InvoicingController {
  constructor(
    private readonly invoices: InvoicesService,
    private readonly payments: PaymentsService,
    private readonly orders: OrderInvoicingService,
    private readonly reports: InvoicingReportsService,
    private readonly pdf: InvoicingPdfService,
    private readonly efaktur: EfakturService,
    private readonly withholding: WithholdingService,
  ) {}

  // -------------------------------------------------------------
  // OVERVIEW & REPORTS
  // -------------------------------------------------------------

  @Get('overview')
  @RequirePermissions('invoicing.read')
  overview(@CurrentUser() user: AuthenticatedRequestUser) {
    return this.reports.overview(actor(user));
  }

  @Get('reports/partner-balances')
  @RequirePermissions('invoicing.reports.read')
  partnerBalances(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: QueryAgedBalancesDto) {
    return this.reports.partnerBalances(actor(user), q.side === 'VENDOR' ? 'VENDOR' : 'CUSTOMER', q.asOf);
  }

  @Get('reports/aged-balances')
  @RequirePermissions('invoicing.reports.read')
  agedBalances(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: QueryAgedBalancesDto) {
    return this.reports.agedBalances(actor(user), q.side === 'VENDOR' ? 'VENDOR' : 'CUSTOMER', q.asOf);
  }

  @Get('reports/partner-ledger')
  @RequirePermissions('invoicing.reports.read')
  partnerLedger(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: QueryPartnerLedgerDto) {
    return this.reports.partnerLedger(actor(user), {
      side: q.side ?? 'ALL',
      partnerId: q.partnerId,
      dateFrom: q.dateFrom,
      dateTo: q.dateTo,
    });
  }

  // -------------------------------------------------------------
  // DOCUMENTS (invoices, bills, credit notes)
  // -------------------------------------------------------------

  @Get('invoices')
  @RequirePermissions('invoicing.read')
  list(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: QueryInvoicesDto) {
    return this.invoices.list(actor(user), q);
  }

  @Get('invoices/:id')
  @RequirePermissions('invoicing.read')
  get(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string) {
    return this.invoices.get(actor(user), id);
  }

  @Post('invoices')
  @RequirePermissions('invoicing.create')
  create(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: CreateInvoiceDto) {
    return this.invoices.create(actor(user), dto);
  }

  @Put('invoices/:id')
  @RequirePermissions('invoicing.update')
  update(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: UpdateInvoiceDto) {
    return this.invoices.update(actor(user), id, dto);
  }

  @Post('invoices/:id/post')
  @RequirePermissions('invoicing.post')
  post(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: VersionDto) {
    return this.invoices.post(actor(user), id, dto.version);
  }

  @Post('invoices/:id/cancel')
  @RequirePermissions('invoicing.cancel')
  cancel(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: CancelDto) {
    return this.invoices.cancel(actor(user), id, dto);
  }

  @Post('invoices/:id/credit-note')
  @RequirePermissions('invoicing.create')
  creditNote(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string) {
    return this.invoices.createCreditNote(actor(user), id);
  }

  @Delete('invoices/:id')
  @RequirePermissions('invoicing.update')
  deleteDraft(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string) {
    return this.invoices.deleteDraft(actor(user), id);
  }

  @Post('invoices/:id/duplicate')
  @RequirePermissions('invoicing.create')
  duplicate(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string) {
    return this.invoices.duplicate(actor(user), id);
  }

  @Post('invoices/:id/reset-to-draft')
  @RequirePermissions('invoicing.cancel')
  resetToDraft(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: OptionalVersionDto) {
    return this.invoices.resetToDraft(actor(user), id, dto?.version);
  }

  @Get('invoices/:id/pdf')
  @RequirePermissions('invoicing.read')
  async invoicePdf(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Res() res: Response) {
    sendPdf(res, await this.pdf.invoicePdf(actor(user), id));
  }

  // -------------------------------------------------------------
  // e-FAKTUR CORETAX (Phase 17.3): XML for manual upload, NSFP recorded back
  // -------------------------------------------------------------

  @Get('efaktur')
  @RequirePermissions('invoicing.read')
  efakturList(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: QueryEfakturDto) {
    return this.efaktur.list(actor(user), q.from, q.to);
  }

  @Post('efaktur/export')
  @RequirePermissions('invoicing.post')
  efakturExport(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: ExportEfakturDto) {
    return this.efaktur.exportXml(actor(user), dto.invoiceIds);
  }

  @Patch('invoices/:id/efaktur')
  @RequirePermissions('invoicing.post')
  efakturUpdate(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: UpdateEfakturDto) {
    return this.efaktur.update(actor(user), id, dto);
  }

  // -------------------------------------------------------------
  // PPh WITHHOLDING & REGISTER BUKTI POTONG (Phase 18.4a)
  // -------------------------------------------------------------

  @Get('withholding-certificates')
  @RequirePermissions('invoicing.read')
  withholdingList(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: QueryWithholdingCertificatesDto) {
    return this.withholding.list(actor(user), q);
  }

  @Get('withholding-certificates/summary')
  @RequirePermissions('invoicing.read')
  withholdingSummary(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: QueryEfakturDto) {
    return this.withholding.summary(actor(user), q.from, q.to);
  }

  @Patch('withholding-certificates/:id')
  @RequirePermissions('invoicing.post')
  withholdingUpdate(
    @CurrentUser() user: AuthenticatedRequestUser,
    @Param('id', uuid) id: string,
    @Body() dto: UpdateWithholdingCertificateDto,
  ) {
    return this.withholding.update(actor(user), id, dto);
  }

  @Get('invoices/:id/credits')
  @RequirePermissions('invoicing.read')
  outstandingCredits(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string) {
    return this.invoices.outstandingCredits(actor(user), id);
  }

  @Post('invoices/:id/credits')
  @RequirePermissions('invoicing.payments.register')
  applyCredit(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: ApplyCreditDto) {
    return this.invoices.applyCredit(actor(user), id, dto);
  }

  @Post('invoices/:id/credits/:allocationId/remove')
  @RequirePermissions('invoicing.payments.register')
  removeCredit(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Param('allocationId', uuid) allocationId: string) {
    return this.invoices.removeCredit(actor(user), id, allocationId);
  }

  // -------------------------------------------------------------
  // PAYMENTS
  // -------------------------------------------------------------

  @Get('payments')
  @RequirePermissions('invoicing.payments.read')
  listPayments(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: QueryPaymentsDto) {
    return this.payments.list(actor(user), q);
  }

  @Get('payments/:id')
  @RequirePermissions('invoicing.payments.read')
  getPayment(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string) {
    return this.payments.get(actor(user), id);
  }

  @Post('payments')
  @RequirePermissions('invoicing.payments.register')
  registerPayment(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: RegisterPaymentDto) {
    return this.payments.register(actor(user), dto);
  }

  @Post('payments/:id/refund')
  @RequirePermissions('invoicing.payments.register')
  refundPayment(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: RefundPaymentDto) {
    return this.payments.refund(actor(user), id, dto);
  }

  @Post('payments/:id/cancel')
  @RequirePermissions('invoicing.cancel', 'invoicing.payments.register')
  cancelPayment(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: CancelDto) {
    return this.payments.cancel(actor(user), id, dto);
  }

  @Get('payments/:id/pdf')
  @RequirePermissions('invoicing.payments.read')
  async paymentPdf(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Res() res: Response) {
    sendPdf(res, await this.pdf.paymentPdf(actor(user), id));
  }

  // -------------------------------------------------------------
  // SALES / PURCHASE / CONTACT INTEGRATION
  // -------------------------------------------------------------

  @Get('integrations/sales-orders/:id')
  @RequirePermissions('invoicing.read')
  salesOrderSummary(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string) {
    return this.orders.orderSummary(actor(user), 'sales', id);
  }

  @Post('integrations/sales-orders/:id/invoice')
  @RequirePermissions('invoicing.create')
  invoiceSalesOrder(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: CreateFromSalesOrderDto) {
    return this.orders.fromSalesOrder(actor(user), id, dto);
  }

  @Get('integrations/purchase-orders/:id')
  @RequirePermissions('invoicing.read')
  purchaseOrderSummary(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string) {
    return this.orders.orderSummary(actor(user), 'purchase', id);
  }

  @Post('integrations/purchase-orders/:id/bill')
  @RequirePermissions('invoicing.create')
  billPurchaseOrder(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: CreateFromPurchaseOrderDto) {
    return this.orders.fromPurchaseOrder(actor(user), id, dto);
  }

  @Get('integrations/contacts/:id')
  @RequirePermissions('invoicing.read')
  contactSummary(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string) {
    return this.orders.contactSummary(actor(user), id);
  }

  // -------------------------------------------------------------
  // CONFIGURATION
  // -------------------------------------------------------------

  @Get('accounts')
  @RequirePermissions('invoicing.read')
  accounts(@CurrentUser() user: AuthenticatedRequestUser) {
    const mayReadLedger = user.roles.includes('system-admin') || user.permissions.some((p) => p === 'accounting.read' || p === 'accounting.reports.read');
    return this.reports.accounts(actor(user), mayReadLedger);
  }

  @Put('accounts/:id')
  @RequirePermissions('invoicing.manage')
  renameAccount(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: UpdateAccountDto) {
    const mayReadLedger = user.roles.includes('system-admin') || user.permissions.some((p) => p === 'accounting.read' || p === 'accounting.reports.read');
    return this.reports.renameAccount(actor(user), id, dto, mayReadLedger);
  }

  @Get('journals')
  @RequirePermissions('invoicing.read')
  journals(@CurrentUser() user: AuthenticatedRequestUser) {
    return this.reports.journals(actor(user));
  }

  @Post('journals')
  @RequirePermissions('invoicing.manage')
  createJournal(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: CreatePaymentJournalDto) {
    return this.reports.createPaymentJournal(actor(user), dto);
  }
}
