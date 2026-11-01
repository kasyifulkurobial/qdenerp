import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AuditModule } from '../audit/audit.module';
import { SalesTeamsService } from './sales-teams.service';
import { SalesTeamsController } from './sales-teams.controller';
import { TagsService } from './tags.service';
import { TagsController } from './tags.controller';
import { UtmService } from './utm.service';
import { UtmController } from './utm.controller';
import { CrmLostReasonsService } from './crm-lost-reasons.service';
import { CrmLostReasonsController } from './crm-lost-reasons.controller';

@Module({
  imports: [PrismaModule, AuditModule],
  providers: [SalesTeamsService, TagsService, UtmService, CrmLostReasonsService],
  controllers: [SalesTeamsController, TagsController, UtmController, CrmLostReasonsController],
  exports: [SalesTeamsService, TagsService, UtmService, CrmLostReasonsService],
})
export class CommercialModule {}
