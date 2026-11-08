import { SalesReferenceGuardService } from './sales-reference-guard.service';
import { CompaniesModule } from '../../core/companies/companies.module';
import { TaxesModule } from '../../core/taxes/taxes.module';
import { Module } from '@nestjs/common';
import { SalesController } from './sales.controller';
import { SalesService } from './sales.service';
import { SalesRepository } from './sales.repository';
import { PrismaModule } from '../../core/prisma/prisma.module';
import { AuditModule } from '../../core/audit/audit.module';
import { ContactsModule } from '../contacts/contacts.module';
import { ProductsModule } from '../products/products.module';
import { InvoicingModule } from '../invoicing/invoicing.module';

import { PdfService } from '../../common/pdf/pdf.service.js';
import { MailService } from '../../common/mail/mail.service.js';
import { QuotationTemplatesController } from './quotation-templates.controller';
import { QuotationTemplatesService } from './quotation-templates.service';
import { SubscriptionsController } from './subscriptions.controller';
import { SubscriptionsService } from './subscriptions.service';

@Module({
  imports: [
    CompaniesModule,
    TaxesModule,
    PrismaModule,
    AuditModule,
    ContactsModule,
    ProductsModule,
    InvoicingModule,
  ],
  controllers: [
    SalesController,
    QuotationTemplatesController,
    SubscriptionsController,
  ],
  providers: [
    SalesService,
    SalesReferenceGuardService,
    SalesRepository,
    PdfService,
    MailService,
    QuotationTemplatesService,
    SubscriptionsService,
  ],
  exports: [
    SalesService,
    SalesRepository,
    MailService,
    QuotationTemplatesService,
    SubscriptionsService,
  ],
})
export class SalesModule {}
