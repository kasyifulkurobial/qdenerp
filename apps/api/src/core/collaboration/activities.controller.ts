import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/guards/auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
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
});

@Controller('activities')
@UseGuards(AuthGuard, PermissionsGuard)
export class ActivitiesController {
  constructor(private readonly service: ActivitiesService) {}

  // -------------------------------------------------------------
  // ACTIVITY TYPES MASTER
  // -------------------------------------------------------------

  @Get('types')
  listTypes(@CurrentUser() user: AuthenticatedRequestUser, @Query('includeInactive') includeInactive?: string) {
    return this.service.listActivityTypes(actorOf(user), includeInactive === 'true' || includeInactive === '1');
  }

  @Get('types/:id')
  getType(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.service.getActivityType(actorOf(user), id);
  }

  @Post('types')
  createType(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: CreateActivityTypeDto) {
    return this.service.createActivityType(actorOf(user), dto);
  }

  @Patch('types/:id')
  updateType(
    @CurrentUser() user: AuthenticatedRequestUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateActivityTypeDto,
  ) {
    return this.service.updateActivityType(actorOf(user), id, dto);
  }

  @Delete('types/:id')
  deleteType(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.service.deleteActivityType(actorOf(user), id);
  }

  // -------------------------------------------------------------
  // RECORD ACTIVITIES
  // -------------------------------------------------------------

  @Get('summary')
  getSummary(@CurrentUser() user: AuthenticatedRequestUser, @Query('myOnly') myOnly?: string) {
    return this.service.getActivitySummary(actorOf(user), myOnly === 'true' || myOnly === '1' || myOnly === undefined);
  }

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

  @Post()
  createActivity(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: CreateRecordActivityDto) {
    return this.service.createActivity(actorOf(user), dto);
  }

  @Patch(':id')
  updateActivity(
    @CurrentUser() user: AuthenticatedRequestUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateRecordActivityDto,
  ) {
    return this.service.updateActivity(actorOf(user), id, dto);
  }

  @Post(':id/mark-done')
  markDone(
    @CurrentUser() user: AuthenticatedRequestUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: MarkActivityDoneDto,
  ) {
    return this.service.markActivityDone(actorOf(user), id, dto);
  }

  @Post(':id/cancel')
  cancelActivity(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.service.cancelActivity(actorOf(user), id);
  }
}
