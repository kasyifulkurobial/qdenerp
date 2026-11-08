import { Module } from '@nestjs/common';
import { PosModule } from '../pos/pos.module';
import { RestaurantActiveGuard, RestaurantController } from './restaurant.controller';
import { RestaurantService } from './restaurant.service';
import { RestaurantIntegrationListener } from './restaurant-integration.listener';

// Payment and stock go through the POS checkout; Restaurant only owns tables, orders and kitchen tickets
@Module({
  imports: [PosModule],
  controllers: [RestaurantController],
  providers: [RestaurantActiveGuard, RestaurantService, RestaurantIntegrationListener],
})
export class RestaurantModule {}
