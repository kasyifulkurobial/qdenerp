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

// PrismaModule and AuditModule are global
@Module({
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
    PdfService,
  ],
  // Shared ledger infrastructure for the Accounting module (no second ledger)
  exports: [LedgerService, OrderQuantitiesService, InvoicingRepository],
})
export class InvoicingModule {}
