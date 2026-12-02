import { Authenticated } from '../auth/decorators/authenticated.decorator';
import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/guards/auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RequireAnyPermission } from '../auth/decorators/require-permissions.decorator';
import { CurrentUser, AuthenticatedRequestUser } from '../auth/decorators/current-user.decorator';
import { CommercialActor } from './sales-teams.service';
import { TagsService } from './tags.service';
import type { CreateTagDto, UpdateTagDto } from '@nusa-erp/core-manifest';

const actorOf = (u: AuthenticatedRequestUser): CommercialActor => ({
  tenantId: u.tenantId,
  companyId: u.activeCompanyId,
  userId: u.id,
});

@Controller('tags')
@UseGuards(AuthGuard, PermissionsGuard)
export class TagsController {
  constructor(private readonly service: TagsService) {}

  @Authenticated()
  @Get()
  list(@CurrentUser() user: AuthenticatedRequestUser) {
    return this.service.list(actorOf(user));
  }

  @Post()
  @RequireAnyPermission('sales.manage', 'crm.manage')
  create(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: CreateTagDto) {
    return this.service.create(actorOf(user), dto);
  }

  @Patch(':id')
  @RequireAnyPermission('sales.manage', 'crm.manage')
  update(
    @CurrentUser() user: AuthenticatedRequestUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateTagDto,
  ) {
    return this.service.update(actorOf(user), id, dto);
  }

  @Delete(':id')
  @RequireAnyPermission('sales.manage', 'crm.manage')
  delete(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.service.delete(actorOf(user), id);
  }
}
