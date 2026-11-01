import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { MailService } from '../../common/mail/mail.service';
import { ActivitiesService } from './activities.service';
import { ActivitiesController } from './activities.controller';
import { ChatterService } from './chatter.service';
import { ChatterController } from './chatter.controller';

@Module({
  imports: [PrismaModule],
  controllers: [ActivitiesController, ChatterController],
  providers: [ActivitiesService, ChatterService, MailService],
  exports: [ActivitiesService, ChatterService],
})
export class CollaborationModule {}
