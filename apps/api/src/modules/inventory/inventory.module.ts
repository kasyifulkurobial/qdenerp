import { Module } from '@nestjs/common';
import { InventoryController } from './inventory.controller';
import { InventoryActiveGuard } from './inventory-access';
import { WarehousesService } from './warehouses.service';
import { StockOperationsService } from './stock-operations.service';
import { StockOperationsRepository } from './stock-operations.repository';
import { StockLedgerRepository } from './stock-ledger.repository';
import { InventoryReportsService } from './inventory-reports.service';
import { InventoryIntegrationListener } from './inventory-integration.listener';

// PrismaModule, AuditModule and DomainEventsModule are global
@Module({
  controllers: [InventoryController],
  providers: [
    InventoryActiveGuard,
    WarehousesService,
    StockOperationsService,
    StockOperationsRepository,
    StockLedgerRepository,
    InventoryReportsService,
    InventoryIntegrationListener,
  ],
  // Other modules post stock only through these services (POS: postImmediate, availability)
  exports: [StockOperationsService, StockLedgerRepository],
})
export class InventoryModule {}
