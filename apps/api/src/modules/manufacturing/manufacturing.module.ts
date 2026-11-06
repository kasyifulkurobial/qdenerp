import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module';
import { BomService } from './bom.service';
import { ManufacturingActiveGuard, ManufacturingController } from './manufacturing.controller';
import { ProductionsService } from './productions.service';

// Stock and cost postings go through Inventory (StockOperationsService.postProduction); Manufacturing owns recipes and orders
@Module({
  imports: [InventoryModule],
  controllers: [ManufacturingController],
  providers: [ManufacturingActiveGuard, BomService, ProductionsService],
})
export class ManufacturingModule {}
