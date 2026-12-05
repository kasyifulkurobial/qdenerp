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
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuthGuard } from '../../core/auth/guards/auth.guard';
import { PermissionsGuard } from '../../core/auth/guards/permissions.guard';
import { CurrentUser, type AuthenticatedRequestUser } from '../../core/auth/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/auth/decorators/require-permissions.decorator';
import { ACCOUNTING_MODULE_ID } from './accounting.constants';
import { AccountingActor, AccountsService } from './accounts.service';
import { EntriesService } from './entries.service';
import { ReportsService } from './reports.service';
import { BankService } from './bank.service';
import { ReconcileModelsService } from './reconcile-models.service';
import { ApplyReconcileModelDto, AutoMatchDto, CreateReconcileModelDto, UpdateLockDatesDto, UpdateReconcileModelDto } from './dto/reconcile.dto';
import { MatchingService } from './matching.service';
import { InvoicingReportsService } from '../invoicing/invoicing-reports.service';
import { QueryAgedBalancesDto, QueryPartnerLedgerDto } from '../invoicing/dto/invoicing.dto';
import {
  ApproveMatchDto,
  CreateAccountDto,
  CreateManualEntryDto,
  CreateMatchDto,
  CreatePeriodDto,
  CreateStatementLinesDto,
  ImportBankCsvDto,
  QueryAccountsDto,
  QueryAsOfDto,
  QueryEntriesDto,
  QueryLedgerDto,
  QueryMatchingBillsDto,
  QueryRangeDto,
  QueryStatementLinesDto,
  ReverseEntryDto,
  OptionalVersionDto,
  UnlockPeriodDto,
  UpdateAccountDto,
  UpdateJournalDto,
  UpdateManualEntryDto,
  UpdateMatchPolicyDto,
  VersionDto,
} from './dto/accounting.dto';

/** Rejects every accounting request while the module is not installed for the tenant. Runs after AuthGuard. */
@Injectable()
export class AccountingActiveGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const user = context.switchToHttp().getRequest().user as AuthenticatedRequestUser | undefined;
    if (!user) throw new ForbiddenException('Access denied: authentication required');
    const inst = await this.prisma.moduleInstallation.findUnique({
      where: { tenantId_moduleId: { tenantId: user.tenantId, moduleId: ACCOUNTING_MODULE_ID } },
      select: { status: true },
    });
    if (inst?.status !== 'INSTALLED') throw new ForbiddenException('The Accounting module is not installed or is disabled for this tenant.');
    return true;
  }
}

function actor(user: AuthenticatedRequestUser): AccountingActor {
  if (!user?.activeCompanyId) throw new BadRequestException('No active company was found in your session.');
  return { tenantId: user.tenantId, companyId: user.activeCompanyId, userId: user.id ?? null };
}

const uuid = new ParseUUIDPipe();

@Controller('accounting')
@UseGuards(AuthGuard, PermissionsGuard, AccountingActiveGuard)
export class AccountingController {
  constructor(
    private readonly accounts: AccountsService,
    private readonly entries: EntriesService,
    private readonly reports: ReportsService,
    private readonly bank: BankService,
    private readonly reconcileModelsService: ReconcileModelsService,
    private readonly matching: MatchingService,
    private readonly invoicingReports: InvoicingReportsService,
  ) {}

  // -------------------------------------------------------------
  // OVERVIEW & REPORTS
  // -------------------------------------------------------------

  @Get('overview')
  @RequirePermissions('accounting.read')
  async overview(@CurrentUser() user: AuthenticatedRequestUser) {
    const a = actor(user);
    return this.reports.overview(a, await this.matching.countDraftsNeedingReview(a));
  }

  @Get('ledger')
  @RequirePermissions('accounting.read')
  ledger(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: QueryLedgerDto) {
    return this.reports.generalLedger(actor(user), q);
  }

  @Get('reports/trial-balance')
  @RequirePermissions('accounting.reports.read')
  trialBalance(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: QueryRangeDto) {
    return this.reports.trialBalance(actor(user), q.dateFrom, q.dateTo);
  }

  @Get('reports/profit-loss')
  @RequirePermissions('accounting.reports.read')
  profitLoss(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: QueryRangeDto) {
    return this.reports.profitLoss(actor(user), q.dateFrom, q.dateTo, q.compare ?? false);
  }

  @Get('reports/balance-sheet')
  @RequirePermissions('accounting.reports.read')
  balanceSheet(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: QueryAsOfDto) {
    return this.reports.balanceSheet(actor(user), q.asOf);
  }

  @Get('reports/aged-balances')
  @RequirePermissions('accounting.reports.read')
  agedBalances(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: QueryAgedBalancesDto) {
    return this.invoicingReports.agedBalances(actor(user), q.side === 'VENDOR' ? 'VENDOR' : 'CUSTOMER', q.asOf);
  }

  @Get('reports/partner-ledger')
  @RequirePermissions('accounting.reports.read')
  partnerLedger(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: QueryPartnerLedgerDto) {
    return this.invoicingReports.partnerLedger(actor(user), {
      side: q.side ?? 'ALL',
      partnerId: q.partnerId,
      dateFrom: q.dateFrom,
      dateTo: q.dateTo,
    });
  }

  // -------------------------------------------------------------
  // CHART OF ACCOUNTS & JOURNALS
  // -------------------------------------------------------------

  @Get('accounts')
  @RequirePermissions('accounting.read')
  listAccounts(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: QueryAccountsDto) {
    return this.accounts.list(actor(user), q);
  }

  @Get('accounts/:id')
  @RequirePermissions('accounting.read')
  getAccount(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string) {
    return this.accounts.get(actor(user), id);
  }

  @Post('accounts')
  @RequirePermissions('accounting.accounts.manage')
  createAccount(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: CreateAccountDto) {
    return this.accounts.create(actor(user), dto);
  }

  @Put('accounts/:id')
  @RequirePermissions('accounting.accounts.manage')
  updateAccount(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: UpdateAccountDto) {
    return this.accounts.update(actor(user), id, dto);
  }

  @Post('accounts/starter-chart')
  @RequirePermissions('accounting.accounts.manage')
  starterChart(@CurrentUser() user: AuthenticatedRequestUser) {
    return this.accounts.installStarterChart(actor(user));
  }

  @Get('journals')
  @RequirePermissions('accounting.read')
  journals(@CurrentUser() user: AuthenticatedRequestUser) {
    return this.accounts.journals(actor(user));
  }

  @Put('journals/:id')
  @RequirePermissions('accounting.journals.manage')
  updateJournal(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: UpdateJournalDto) {
    return this.accounts.updateJournal(actor(user), id, dto);
  }

  // -------------------------------------------------------------
  // MANUAL JOURNAL ENTRIES
  // -------------------------------------------------------------

  @Get('entries')
  @RequirePermissions('accounting.read')
  listEntries(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: QueryEntriesDto) {
    return this.entries.list(actor(user), q);
  }

  @Get('entries/:id')
  @RequirePermissions('accounting.read')
  getEntry(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string) {
    return this.entries.get(actor(user), id);
  }

  @Post('entries')
  @RequirePermissions('accounting.entries.create')
  createEntry(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: CreateManualEntryDto) {
    return this.entries.create(actor(user), dto);
  }

  @Put('entries/:id')
  @RequirePermissions('accounting.entries.create')
  updateEntry(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: UpdateManualEntryDto) {
    return this.entries.update(actor(user), id, dto);
  }

  @Post('entries/:id/post')
  @RequirePermissions('accounting.entries.post')
  postEntry(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: VersionDto) {
    return this.entries.post(actor(user), id, dto.version);
  }

  @Post('entries/:id/reverse')
  @RequirePermissions('accounting.entries.reverse')
  reverseEntry(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: ReverseEntryDto) {
    return this.entries.reverse(actor(user), id, dto);
  }

  @Delete('entries/:id')
  @RequirePermissions('accounting.entries.create')
  deleteEntry(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string) {
    return this.entries.deleteDraft(actor(user), id);
  }

  @Post('entries/:id/duplicate')
  @RequirePermissions('accounting.entries.create')
  duplicateEntry(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string) {
    return this.entries.duplicate(actor(user), id);
  }

  @Post('entries/:id/reset-to-draft')
  @RequirePermissions('accounting.entries.create')
  resetEntryToDraft(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: OptionalVersionDto) {
    return this.entries.resetToDraft(actor(user), id, dto?.version);
  }

  @Post('entries/:id/cancel')
  @RequirePermissions('accounting.entries.create')
  cancelEntry(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: VersionDto) {
    return this.entries.cancel(actor(user), id, dto.version);
  }

  // -------------------------------------------------------------
  // PERIODS
  // -------------------------------------------------------------

  @Get('periods')
  @RequirePermissions('accounting.read')
  periods(@CurrentUser() user: AuthenticatedRequestUser) {
    return this.accounts.periods(actor(user));
  }

  @Post('periods')
  @RequirePermissions('accounting.periods.manage')
  createPeriod(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: CreatePeriodDto) {
    return this.accounts.createPeriod(actor(user), dto);
  }

  @Get('lock-dates')
  @RequirePermissions('accounting.read')
  lockDates(@CurrentUser() user: AuthenticatedRequestUser) {
    return this.accounts.lockDates(actor(user));
  }

  @Put('lock-dates')
  @RequirePermissions('accounting.periods.manage')
  setLockDates(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: UpdateLockDatesDto) {
    return this.accounts.setLockDates(actor(user), dto);
  }

  @Post('periods/:id/lock')
  @RequirePermissions('accounting.periods.manage')
  lockPeriod(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string) {
    return this.accounts.setPeriodStatus(actor(user), id, 'LOCKED');
  }

  @Post('periods/:id/unlock')
  @RequirePermissions('accounting.periods.manage')
  unlockPeriod(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: UnlockPeriodDto) {
    return this.accounts.setPeriodStatus(actor(user), id, 'OPEN', dto.reason.trim());
  }

  // -------------------------------------------------------------
  // BANK & RECONCILIATION
  // -------------------------------------------------------------

  @Get('bank/statement-lines')
  @RequirePermissions('accounting.read')
  statementLines(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: QueryStatementLinesDto) {
    return this.bank.list(actor(user), q);
  }

  @Post('bank/statement-lines')
  @RequirePermissions('accounting.reconcile')
  createStatementLines(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: CreateStatementLinesDto) {
    return this.bank.create(actor(user), dto);
  }

  @Post('bank/import-csv')
  @RequirePermissions('accounting.reconcile')
  importBankCsv(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: ImportBankCsvDto) {
    return this.bank.importCsv(actor(user), dto);
  }

  @Get('bank/statement-lines/:id')
  @RequirePermissions('accounting.read')
  statementLine(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string) {
    return this.bank.get(actor(user), id);
  }

  @Delete('bank/statement-lines/:id')
  @RequirePermissions('accounting.reconcile')
  deleteStatementLine(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string) {
    return this.bank.remove(actor(user), id);
  }

  @Get('bank/statement-lines/:id/candidates')
  @RequirePermissions('accounting.reconcile')
  candidates(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string) {
    return this.bank.candidates(actor(user), id);
  }

  @Post('bank/matches')
  @RequirePermissions('accounting.reconcile')
  match(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: CreateMatchDto) {
    return this.bank.match(actor(user), dto);
  }

  @Post('bank/auto-match')
  @RequirePermissions('accounting.reconcile')
  autoMatch(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: AutoMatchDto) {
    return this.bank.autoMatch(actor(user), dto.journalId);
  }

  @Post('bank/statement-lines/:id/apply-model')
  @RequirePermissions('accounting.reconcile')
  applyModel(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: ApplyReconcileModelDto) {
    return this.bank.applyModel(actor(user), id, dto.modelId);
  }

  @Get('reconcile-models')
  @RequirePermissions('accounting.read')
  reconcileModels(@CurrentUser() user: AuthenticatedRequestUser, @Query('includeInactive') includeInactive?: string) {
    return this.reconcileModelsService.list(actor(user), includeInactive === 'true');
  }

  @Get('reconcile-models/:id')
  @RequirePermissions('accounting.read')
  reconcileModel(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string) {
    return this.reconcileModelsService.get(actor(user), id);
  }

  @Post('reconcile-models')
  @RequirePermissions('accounting.journals.manage')
  createReconcileModel(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: CreateReconcileModelDto) {
    return this.reconcileModelsService.create(actor(user), dto);
  }

  @Put('reconcile-models/:id')
  @RequirePermissions('accounting.journals.manage')
  updateReconcileModel(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: UpdateReconcileModelDto) {
    return this.reconcileModelsService.update(actor(user), id, dto);
  }

  @Post('bank/matches/:id/unmatch')
  @RequirePermissions('accounting.reconcile')
  unmatch(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string) {
    return this.bank.unmatch(actor(user), id);
  }

  // -------------------------------------------------------------
  // THREE-WAY BILL MATCHING
  // -------------------------------------------------------------

  @Get('matching/policy')
  @RequirePermissions('accounting.read')
  policy(@CurrentUser() user: AuthenticatedRequestUser) {
    return this.matching.getPolicy(actor(user));
  }

  @Put('matching/policy')
  @RequirePermissions('accounting.journals.manage')
  updatePolicy(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: UpdateMatchPolicyDto) {
    return this.matching.updatePolicy(actor(user), dto);
  }

  @Get('matching/bills')
  @RequirePermissions('accounting.read')
  matchingBills(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: QueryMatchingBillsDto) {
    return this.matching.listBills(actor(user), q);
  }

  @Get('matching/bills/:id')
  @RequirePermissions('accounting.read')
  matchingBill(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string) {
    return this.matching.getBill(actor(user), id);
  }

  @Post('matching/approvals')
  // Approving an exception lifts the block on posting a mismatching vendor bill: its own permission, not the bank reconciliation one
  @RequirePermissions('accounting.matching.approve')
  approve(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: ApproveMatchDto) {
    return this.matching.approve(actor(user), dto);
  }

  @Get('matching/purchase-orders/:id')
  @RequirePermissions('accounting.read')
  purchaseOrderMatch(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string) {
    return this.matching.purchaseOrder(actor(user), id);
  }
}
