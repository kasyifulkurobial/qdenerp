import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AuditModule } from '../audit/audit.module';
import { TaxesController } from './taxes.controller';
import { TaxesService } from './taxes.service';

/** PPN tax codes (Phase 17.2), shared by Invoicing now and by Sales, Purchase and POS next. */
@Module({
  imports: [PrismaModule, AuditModule],
  controllers: [TaxesController],
  providers: [TaxesService],
  exports: [TaxesService],
})
export class TaxesModule {}
