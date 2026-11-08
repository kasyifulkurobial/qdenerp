import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/guards/auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RequireAnyPermission } from '../auth/decorators/require-permissions.decorator';
import { CurrentUser, AuthenticatedRequestUser } from '../auth/decorators/current-user.decorator';
import { CommercialActor, SalesTeamsService } from './sales-teams.service';
import type { CreateSalesTeamDto, UpdateSalesTeamDto } from '@nusa-erp/core-manifest';

const actorOf = (u: AuthenticatedRequestUser): CommercialActor => ({
  tenantId: u.tenantId,
  companyId: u.activeCompanyId,
  userId: u.id,
});

@Controller('sales-teams')
@UseGuards(AuthGuard, PermissionsGuard)
export class SalesTeamsController {
  constructor(private readonly service: SalesTeamsService) {}

  // Teams and their members' contacts are for the people who work with sales or CRM, not for every signed-in user
  @Get()
  @RequireAnyPermission('sales.read', 'crm.read')
  list(@CurrentUser() user: AuthenticatedRequestUser, @Query('includeInactive') includeInactive?: string) {
    return this.service.list(actorOf(user), includeInactive === 'true' || includeInactive === '1');
  }

  @Get('users')
  @RequireAnyPermission('sales.read', 'crm.read')
  getCompanyUsers(@CurrentUser() user: AuthenticatedRequestUser) {
    return this.service.getCompanyUsers(actorOf(user));
  }

  @Get(':id')
  @RequireAnyPermission('sales.read', 'crm.read')
  get(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.service.get(actorOf(user), id);
  }

  @Post()
  @RequireAnyPermission('sales.manage', 'crm.manage')
  create(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: CreateSalesTeamDto) {
    return this.service.create(actorOf(user), dto);
  }

  @Patch(':id')
  @RequireAnyPermission('sales.manage', 'crm.manage')
  update(
    @CurrentUser() user: AuthenticatedRequestUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateSalesTeamDto,
  ) {
    return this.service.update(actorOf(user), id, dto);
  }

  @Delete(':id')
  @RequireAnyPermission('sales.manage', 'crm.manage')
  delete(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.service.delete(actorOf(user), id);
  }
}
