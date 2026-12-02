import { CompaniesModule } from '../../core/companies/companies.module';
import { TaxesModule } from '../../core/taxes/taxes.module';
import { Module } from '@nestjs/common';
import { PdfService } from '../../common/pdf/pdf.service';
import { InvoicingActiveGuard, InvoicingController } from './invoicing.controller';
import { InvoicingRepository } from './invoicing.repository';
import { LedgerService } from './ledger.service';
import { InvoicesService } from './invoices.service';
import { OrderQuantitiesService } from './order-quantities.service';
import { OrderInvoicingService } from './order-invoicing.service';
import { PaymentsService } from './payments.service';
import { InvoicingReportsService } from './invoicing-reports.service';
import { InvoicingPdfService } from './invoicing-pdf.service';
import { EfakturService } from './efaktur.service';
import { WithholdingService } from './withholding.service';
import { OrderCancelGuardService } from './order-cancel-guard.service';
import { OrderStatusListener } from './order-status.listener';

// PrismaModule and AuditModule are global
@Module({
  imports: [CompaniesModule, TaxesModule],
  controllers: [InvoicingController],
  providers: [
    InvoicingActiveGuard,
    InvoicingRepository,
    LedgerService,
    InvoicesService,
    OrderQuantitiesService,
    OrderInvoicingService,
    PaymentsService,
    InvoicingReportsService,
    InvoicingPdfService,
    EfakturService,
    WithholdingService,
    OrderCancelGuardService,
    OrderStatusListener,
    PdfService,
  ],
  // Shared ledger infrastructure for the Accounting module (no second ledger)
  exports: [LedgerService, OrderQuantitiesService, OrderInvoicingService, InvoicingRepository, InvoicingReportsService],
})
export class InvoicingModule {}
