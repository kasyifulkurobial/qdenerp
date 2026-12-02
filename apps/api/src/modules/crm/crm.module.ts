import { Module } from '@nestjs/common';
import { CrmController } from './crm.controller';
import { CrmService } from './crm.service';
import { CrmRepository } from './crm.repository';
import { PrismaModule } from '../../core/prisma/prisma.module';
import { AuditModule } from '../../core/audit/audit.module';
import { ContactsModule } from '../contacts/contacts.module';
import { CrmIntegrationListener } from './crm-integration.listener';
import { CrmAssignmentScheduler } from './crm-assignment.scheduler';

@Module({
  imports: [PrismaModule, AuditModule, ContactsModule],
  controllers: [CrmController],
  providers: [CrmService, CrmRepository, CrmIntegrationListener, CrmAssignmentScheduler],
  exports: [CrmService, CrmRepository],
})
export class CrmModule {}
