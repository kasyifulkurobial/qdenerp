import { Module } from '@nestjs/common';
import { ProductsController } from './products.controller';
import { ProductCategoriesController } from './product-categories.controller';
import { UomController } from './uom.controller';
import { ProductsService } from './products.service';
import { ProductsRepository } from './products.repository';
import { ProductCategoriesService } from './product-categories.service';
import { UomService } from './uom.service';
import { ProductVariantsController } from './product-variants.controller';
import { ProductVariantsService } from './product-variants.service';
import { ProductPackagingsController } from './product-packagings.controller';
import { ProductPackagingsService } from './product-packagings.service';
import { PrismaModule } from '../../core/prisma/prisma.module';
import { AuditModule } from '../../core/audit/audit.module';
import { TaxesModule } from '../../core/taxes/taxes.module';

@Module({
  imports: [PrismaModule, AuditModule, TaxesModule],
  controllers: [
    ProductsController,
    ProductCategoriesController,
    UomController,
    ProductVariantsController,
    ProductPackagingsController,
  ],
  providers: [
    ProductsService,
    ProductsRepository,
    ProductCategoriesService,
    UomService,
    ProductVariantsService,
    ProductPackagingsService,
  ],
  exports: [
    ProductsService,
    ProductsRepository,
    ProductCategoriesService,
    UomService,
    ProductVariantsService,
    ProductPackagingsService,
  ],
})
export class ProductsModule {}
