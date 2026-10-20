import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AuditModule } from '../audit/audit.module';
import { ModulesService } from './modules.service';
import { EntitlementService } from './entitlement.service';
import { ModulesController } from './modules.controller';

@Module({
  imports: [PrismaModule, AuditModule],
  controllers: [ModulesController],
  providers: [ModulesService, EntitlementService],
  exports: [ModulesService],
})
export class ModulesModule {}
