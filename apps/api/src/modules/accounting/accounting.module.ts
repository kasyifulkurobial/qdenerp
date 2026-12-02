import { Module } from '@nestjs/common';
import { InvoicingModule } from '../invoicing/invoicing.module';
import { CompaniesModule } from '../../core/companies/companies.module';
import { PdfService } from '../../common/pdf/pdf.service';
import { AccountingActiveGuard, AccountingController } from './accounting.controller';
import { AccountsService } from './accounts.service';
import { EntriesService } from './entries.service';
import { ReportsService } from './reports.service';
import { BankService } from './bank.service';
import { ReconcileModelsService } from './reconcile-models.service';
import { MatchingService } from './matching.service';
import { AnalyticController } from './analytic.controller';
import { CashFlowController } from './cash-flow.controller';
import { CashFlowService } from './cash-flow.service';
import { AnalyticService } from './analytic.service';
import { FollowUpsService } from './follow-ups.service';
import { MailService } from '../../common/mail/mail.service';

// Builds on the Invoicing ledger (LedgerService, OrderQuantitiesService); never the other way round
@Module({
  imports: [InvoicingModule, CompaniesModule],
  controllers: [AccountingController, AnalyticController, CashFlowController],
  providers: [AccountingActiveGuard, AccountsService, EntriesService, ReportsService, BankService, ReconcileModelsService, MatchingService, AnalyticService, FollowUpsService, CashFlowService, MailService, PdfService],
})
export class AccountingModule {}
