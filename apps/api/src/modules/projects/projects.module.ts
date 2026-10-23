import { Module } from '@nestjs/common';
import { ProjectsActiveGuard, ProjectsController } from './projects.controller';
import { ProjectsService } from './projects.service';

// Depends only on Contacts; Sales Order and invoice links are read when those records exist
@Module({
  controllers: [ProjectsController],
  providers: [ProjectsActiveGuard, ProjectsService],
})
export class ProjectsModule {}
