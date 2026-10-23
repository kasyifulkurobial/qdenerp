import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module';
import { RetailActiveGuard, RetailController } from './retail.controller';
import { RetailService } from './retail.service';

// Price lists reach POS through the core PriceResolverService; POS never imports Retail
@Module({
  imports: [InventoryModule],
  controllers: [RetailController],
  providers: [RetailActiveGuard, RetailService],
})
export class RetailModule {}
