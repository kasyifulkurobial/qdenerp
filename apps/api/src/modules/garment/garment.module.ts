import { Module } from '@nestjs/common';
import { SalesModule } from '../sales/sales.module';
import { GarmentActiveGuard, GarmentController } from './garment.controller';
import { GarmentService } from './garment.service';

// Quotations are created through SalesService; variants are the shared Product templates
@Module({
  imports: [SalesModule],
  controllers: [GarmentController],
  providers: [GarmentActiveGuard, GarmentService],
})
export class GarmentModule {}
