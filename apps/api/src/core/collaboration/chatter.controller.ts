import { Authenticated } from '../auth/decorators/authenticated.decorator';
import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/guards/auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { CurrentUser, AuthenticatedRequestUser } from '../auth/decorators/current-user.decorator';
import { ChatterService } from './chatter.service';
import { CollaborationActor } from './activities.service';
import type { CreateChatterMessageDto, CreateChatterAttachmentDto } from '@nusa-erp/core-manifest';

const actorOf = (u: AuthenticatedRequestUser): CollaborationActor => ({
  tenantId: u.tenantId,
  companyId: u.activeCompanyId,
  userId: u.id,
  permissions: u.permissions,
  isSystemAdmin: u.roles.includes('system-admin'),
});

@Controller('chatter')
@UseGuards(AuthGuard, PermissionsGuard)
export class ChatterController {
  constructor(private readonly service: ChatterService) {}

  @Authenticated()
  @Get('feed')
  getFeed(
    @CurrentUser() user: AuthenticatedRequestUser,
    @Query('documentType') documentType: string,
    @Query('documentId') documentId: string,
  ) {
    return this.service.getDocumentFeed(actorOf(user), documentType, documentId);
  }

  @Authenticated()
  @Post('messages')
  createMessage(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: CreateChatterMessageDto) {
    return this.service.createMessage(actorOf(user), dto);
  }

  @Authenticated()
  @Post('attachments')
  createAttachment(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: CreateChatterAttachmentDto) {
    return this.service.createAttachment(actorOf(user), dto);
  }

  @Authenticated()
  @Get('attachments/:id')
  getAttachment(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.service.getAttachment(actorOf(user), id);
  }

  @Authenticated()
  @Delete('attachments/:id')
  deleteAttachment(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.service.deleteAttachment(actorOf(user), id);
  }
}
