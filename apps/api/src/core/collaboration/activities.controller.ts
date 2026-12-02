import { Authenticated } from '../auth/decorators/authenticated.decorator';
import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/guards/auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
import { CurrentUser, AuthenticatedRequestUser } from '../auth/decorators/current-user.decorator';
import { ActivitiesService, CollaborationActor } from './activities.service';
import type {
  CreateActivityTypeDto,
  UpdateActivityTypeDto,
  CreateRecordActivityDto,
  UpdateRecordActivityDto,
  MarkActivityDoneDto,
  ActivityStatus,
} from '@nusa-erp/core-manifest';

const actorOf = (u: AuthenticatedRequestUser): CollaborationActor => ({
  tenantId: u.tenantId,
  companyId: u.activeCompanyId,
  userId: u.id,
  permissions: u.permissions,
  isSystemAdmin: u.roles.includes('system-admin'),
});

@Controller('activities')
@UseGuards(AuthGuard, PermissionsGuard)
export class ActivitiesController {
  constructor(private readonly service: ActivitiesService) {}

  // -------------------------------------------------------------
  // ACTIVITY TYPES MASTER
  // -------------------------------------------------------------

  @Authenticated()
  @Get('types')
  listTypes(@CurrentUser() user: AuthenticatedRequestUser, @Query('includeInactive') includeInactive?: string) {
    return this.service.listActivityTypes(actorOf(user), includeInactive === 'true' || includeInactive === '1');
  }

  @Authenticated()
  @Get('types/:id')
  getType(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.service.getActivityType(actorOf(user), id);
  }

  // The activity-type master is shared configuration: reading is open, changing it is not
  @Post('types')
  @RequirePermissions('crm.manage')
  createType(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: CreateActivityTypeDto) {
    return this.service.createActivityType(actorOf(user), dto);
  }

  @Patch('types/:id')
  @RequirePermissions('crm.manage')
  updateType(
    @CurrentUser() user: AuthenticatedRequestUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateActivityTypeDto,
  ) {
    return this.service.updateActivityType(actorOf(user), id, dto);
  }

  @Delete('types/:id')
  @RequirePermissions('crm.manage')
  deleteType(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.service.deleteActivityType(actorOf(user), id);
  }

  // -------------------------------------------------------------
  // RECORD ACTIVITIES
  // -------------------------------------------------------------

  @Authenticated()
  @Get('summary')
  getSummary(@CurrentUser() user: AuthenticatedRequestUser, @Query('myOnly') myOnly?: string) {
    return this.service.getActivitySummary(actorOf(user), myOnly === 'true' || myOnly === '1' || myOnly === undefined);
  }

  @Authenticated()
  @Get()
  listActivities(
    @CurrentUser() user: AuthenticatedRequestUser,
    @Query('documentType') documentType?: string,
    @Query('documentId') documentId?: string,
    @Query('assignedToId') assignedToId?: string,
    @Query('status') status?: ActivityStatus,
    @Query('myOnly') myOnly?: string,
  ) {
    return this.service.listActivities(actorOf(user), {
      documentType,
      documentId,
      assignedToId,
      status,
      myOnly: myOnly === 'true' || myOnly === '1',
    });
  }

  @Authenticated()
  @Post()
  createActivity(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: CreateRecordActivityDto) {
    return this.service.createActivity(actorOf(user), dto);
  }

  @Authenticated()
  @Patch(':id')
  updateActivity(
    @CurrentUser() user: AuthenticatedRequestUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateRecordActivityDto,
  ) {
    return this.service.updateActivity(actorOf(user), id, dto);
  }

  @Authenticated()
  @Post(':id/mark-done')
  markDone(
    @CurrentUser() user: AuthenticatedRequestUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: MarkActivityDoneDto,
  ) {
    return this.service.markActivityDone(actorOf(user), id, dto);
  }

  @Authenticated()
  @Post(':id/cancel')
  cancelActivity(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.service.cancelActivity(actorOf(user), id);
  }
}
