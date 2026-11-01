import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AuditModule } from '../audit/audit.module';
import { PaymentTermsService } from './payment-terms.service';
import { PaymentTermsController } from './payment-terms.controller';

@Module({
  imports: [PrismaModule, AuditModule],
  providers: [PaymentTermsService],
  controllers: [PaymentTermsController],
  exports: [PaymentTermsService],
})
export class PaymentTermsModule {}
