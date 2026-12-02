import { Module } from '@nestjs/common';
import { ContactsController } from './contacts.controller';
import { ContactsService } from './contacts.service';
import { ContactsRepository } from './contacts.repository';
import { ContactMergeService } from './contact-merge.service';
import { PrismaModule } from '../../core/prisma/prisma.module';
import { AuditModule } from '../../core/audit/audit.module';

@Module({
  imports: [PrismaModule, AuditModule],
  controllers: [ContactsController],
  providers: [ContactsService, ContactsRepository, ContactMergeService],
  exports: [ContactsService, ContactsRepository],
})
export class ContactsModule {}
