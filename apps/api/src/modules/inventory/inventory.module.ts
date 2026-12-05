import { InventoryReferenceGuardService } from './inventory-reference-guard.service';
import { Module } from '@nestjs/common';
import { InventoryController } from './inventory.controller';
import { LotsController } from './lots.controller';
import { LotsService } from './lots.service';
import { LotFefoService } from './lot-fefo.service';
import { StockHoldService } from './stock-hold.service';
import { ReorderingRulesController } from './reordering-rules.controller';
import { ReorderingRulesService } from './reordering-rules.service';
import { ScrapController } from './scrap.controller';
import { LandedCostsController } from './landed-costs.controller';
import { LandedCostsService } from './landed-costs.service';
import { ScrapService } from './scrap.service';
import { OperationTypesController } from './operation-types.controller';
import { PutawayRulesController } from './putaway-rules.controller';
import { StorageCategoriesController } from './storage-categories.controller';
import { StorageCategoriesService } from './storage-categories.service';
import { PutawayRulesService } from './putaway-rules.service';
import { OperationTypesService } from './operation-types.service';
import { InventoryActiveGuard } from './inventory-access';
import { WarehousesService } from './warehouses.service';
import { StockOperationsService } from './stock-operations.service';
import { StockOperationsRepository } from './stock-operations.repository';
import { StockLedgerRepository } from './stock-ledger.repository';
import { InventoryReportsService } from './inventory-reports.service';
import { InventoryIntegrationListener } from './inventory-integration.listener';
import { InventoryReservationScheduler } from './inventory-reservation.scheduler';
import { InventoryValuationService } from './inventory-valuation.service';
import { InventoryRevaluationService } from './inventory-revaluation.service';
import { InventoryPdfService } from './inventory-pdf.service';
import { CompaniesModule } from '../../core/companies/companies.module';
import { InvoicingModule } from '../invoicing/invoicing.module';
import { PurchaseModule } from '../purchase/purchase.module';

// PrismaModule, AuditModule and DomainEventsModule are global
@Module({
  imports: [CompaniesModule, InvoicingModule, PurchaseModule],
  controllers: [InventoryController, LotsController, ReorderingRulesController, ScrapController, OperationTypesController, LandedCostsController, PutawayRulesController, StorageCategoriesController],
  providers: [
    InventoryActiveGuard,
    InventoryReferenceGuardService,
    LotsService,
    LotFefoService,
    StockHoldService,
    ReorderingRulesService,
    ScrapService,
    LandedCostsService,
    OperationTypesService,
    PutawayRulesService,
    StorageCategoriesService,
    WarehousesService,
    StockOperationsService,
    StockOperationsRepository,
    StockLedgerRepository,
    InventoryReportsService,
    InventoryValuationService,
    InventoryRevaluationService,
    InventoryPdfService,
    InventoryIntegrationListener,
    InventoryReservationScheduler,
  ],
  // Other modules post stock only through these services (POS: postImmediate, availability)
  exports: [StockOperationsService, StockLedgerRepository, WarehousesService, InventoryValuationService, LotsService, LotFefoService, StockHoldService, ReorderingRulesService, ScrapService, OperationTypesService, PutawayRulesService],
})
export class InventoryModule {}
