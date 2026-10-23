import { Module } from '@nestjs/common';
import { InvoicingModule } from '../invoicing/invoicing.module';
import { AccountingActiveGuard, AccountingController } from './accounting.controller';
import { AccountsService } from './accounts.service';
import { EntriesService } from './entries.service';
import { ReportsService } from './reports.service';
import { BankService } from './bank.service';
import { MatchingService } from './matching.service';

// Builds on the Invoicing ledger (LedgerService, OrderQuantitiesService); never the other way round
@Module({
  imports: [InvoicingModule],
  controllers: [AccountingController],
  providers: [AccountingActiveGuard, AccountsService, EntriesService, ReportsService, BankService, MatchingService],
})
export class AccountingModule {}
