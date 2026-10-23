import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query, UseGuards } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuthGuard } from '../../core/auth/guards/auth.guard';
import { PermissionsGuard } from '../../core/auth/guards/permissions.guard';
import { CurrentUser, type AuthenticatedRequestUser } from '../../core/auth/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/auth/decorators/require-permissions.decorator';
import { ModuleActiveGuard, moduleActor } from '../../core/modules/module-active.guard';
import { companyUsers } from '../../core/modules/company-users';
import { ProjectsService } from './projects.service';
import { MilestoneDto, MoveTaskDto, ProjectDto, QueryProjectsDto, QueryTasksDto, QueryTimeEntriesDto, TaskDto, TimeEntryDto, TimeEntryStatusDto } from './dto/projects.dto';

export const ProjectsActiveGuard = ModuleActiveGuard('service-projects', 'Service Projects');
const uuid = new ParseUUIDPipe();
type User = AuthenticatedRequestUser;

// Static segments (tasks, time-entries, users, integrations) are declared before ':id' routes
@Controller('projects')
@UseGuards(AuthGuard, PermissionsGuard, ProjectsActiveGuard)
export class ProjectsController {
  constructor(
    private readonly projects: ProjectsService,
    private readonly prisma: PrismaService,
  ) {}

  @Get()
  @RequirePermissions('projects.read')
  list(@CurrentUser() user: User, @Query() q: QueryProjectsDto) {
    return this.projects.list(moduleActor(user), q);
  }

  @Post()
  @RequirePermissions('projects.manage')
  create(@CurrentUser() user: User, @Body() dto: ProjectDto) {
    return this.projects.save(moduleActor(user), null, dto);
  }

  @Get('tasks')
  @RequirePermissions('projects.read')
  myTasks(@CurrentUser() user: User, @Query() q: QueryTasksDto) {
    return this.projects.tasks(moduleActor(user), null, q);
  }

  @Get('tasks/:taskId')
  @RequirePermissions('projects.read')
  task(@CurrentUser() user: User, @Param('taskId', uuid) id: string) {
    return this.projects.task(moduleActor(user), id);
  }

  @Put('tasks/:taskId')
  @RequirePermissions('projects.tasks.update')
  updateTask(@CurrentUser() user: User, @Param('taskId', uuid) id: string, @Body() dto: TaskDto) {
    return this.projects.saveTask(moduleActor(user), null, id, dto);
  }

  @Post('tasks/:taskId/move')
  @RequirePermissions('projects.tasks.update')
  moveTask(@CurrentUser() user: User, @Param('taskId', uuid) id: string, @Body() dto: MoveTaskDto) {
    return this.projects.moveTask(moduleActor(user), id, dto);
  }

  @Get('time-entries')
  @RequirePermissions('projects.read')
  timeEntries(@CurrentUser() user: User, @Query() q: QueryTimeEntriesDto) {
    return this.projects.timeEntries(moduleActor(user), q);
  }

  @Post('time-entries/:entryId/status')
  @RequirePermissions('projects.time.approve')
  timeStatus(@CurrentUser() user: User, @Param('entryId', uuid) id: string, @Body() dto: TimeEntryStatusDto) {
    return this.projects.setTimeStatus(moduleActor(user), id, dto);
  }

  @Put('milestones/:milestoneId')
  @RequirePermissions('projects.manage')
  updateMilestone(@CurrentUser() user: User, @Param('milestoneId', uuid) id: string, @Body() dto: MilestoneDto) {
    return this.projects.updateMilestone(moduleActor(user), id, dto);
  }

  @Get('users')
  @RequirePermissions('projects.read')
  users(@CurrentUser() user: User) {
    const a = moduleActor(user);
    return companyUsers(this.prisma, a.tenantId, a.companyId);
  }

  @Get('integrations/contacts/:contactId')
  @RequirePermissions('projects.read')
  forContact(@CurrentUser() user: User, @Param('contactId', uuid) id: string) {
    return this.projects.forContact(moduleActor(user), id);
  }

  @Get(':id')
  @RequirePermissions('projects.read')
  get(@CurrentUser() user: User, @Param('id', uuid) id: string) {
    return this.projects.get(moduleActor(user), id);
  }

  @Put(':id')
  @RequirePermissions('projects.manage')
  update(@CurrentUser() user: User, @Param('id', uuid) id: string, @Body() dto: ProjectDto) {
    return this.projects.save(moduleActor(user), id, dto);
  }

  @Post(':id/milestones')
  @RequirePermissions('projects.manage')
  addMilestone(@CurrentUser() user: User, @Param('id', uuid) id: string, @Body() dto: MilestoneDto) {
    return this.projects.addMilestone(moduleActor(user), id, dto);
  }

  @Get(':id/tasks')
  @RequirePermissions('projects.read')
  tasks(@CurrentUser() user: User, @Param('id', uuid) id: string, @Query() q: QueryTasksDto) {
    return this.projects.tasks(moduleActor(user), id, q);
  }

  @Post(':id/tasks')
  @RequirePermissions('projects.manage')
  createTask(@CurrentUser() user: User, @Param('id', uuid) id: string, @Body() dto: TaskDto) {
    return this.projects.saveTask(moduleActor(user), id, null, dto);
  }

  @Post(':id/time-entries')
  @RequirePermissions('projects.time.log')
  logTime(@CurrentUser() user: User, @Param('id', uuid) id: string, @Body() dto: TimeEntryDto) {
    return this.projects.logTime(moduleActor(user), id, dto);
  }
}
