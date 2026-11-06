import { CompaniesModule } from '../../core/companies/companies.module';
import { Module } from '@nestjs/common';
import { PdfService } from '../../common/pdf/pdf.service';
import { InvoicingModule } from '../invoicing/invoicing.module';
import { InventoryModule } from '../inventory/inventory.module';
import { PosController } from './pos.controller';
import { PosActiveGuard } from './pos-access';
import { PosConfigService } from './pos-config.service';
import { PosSessionsService } from './pos-sessions.service';
import { PosOrdersService } from './pos-orders.service';
import { PosRefundsService } from './pos-refunds.service';
import { PosReportsService } from './pos-reports.service';
import { PosLoyaltyService } from './pos-loyalty.service';
import { PosLoyaltyAdminService } from './pos-loyalty-admin.service';

// Stock through Inventory (postImmediate), money through the Invoicing ledger; neither depends on POS
@Module({
  imports: [CompaniesModule, InvoicingModule, InventoryModule],
  controllers: [PosController],
  providers: [
    PosActiveGuard,
    PosConfigService,
    PosSessionsService,
    PosOrdersService,
    PosRefundsService,
    PosReportsService,
    PosLoyaltyService,
    PosLoyaltyAdminService,
    PdfService,
  ],
  // Restaurant pays through the idempotent POS checkout instead of a second payment path
  exports: [PosOrdersService, PosLoyaltyService],
})
export class PosModule {}
