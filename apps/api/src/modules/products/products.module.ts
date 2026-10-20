import { Module } from '@nestjs/common';
import { ProductsController } from './products.controller';
import { ProductCategoriesController } from './product-categories.controller';
import { UomController } from './uom.controller';
import { ProductsService } from './products.service';
import { ProductsRepository } from './products.repository';
import { ProductCategoriesService } from './product-categories.service';
import { UomService } from './uom.service';
import { PrismaModule } from '../../core/prisma/prisma.module';
import { AuditModule } from '../../core/audit/audit.module';

@Module({
  imports: [PrismaModule, AuditModule],
  controllers: [
    ProductsController,
    ProductCategoriesController,
    UomController,
  ],
  providers: [
    ProductsService,
    ProductsRepository,
    ProductCategoriesService,
    UomService,
  ],
  exports: [
    ProductsService,
    ProductsRepository,
    ProductCategoriesService,
    UomService,
  ],
})
export class ProductsModule {}
