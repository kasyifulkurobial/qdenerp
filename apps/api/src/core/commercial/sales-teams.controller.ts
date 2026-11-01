import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/guards/auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator';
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

  @Get()
  list(@CurrentUser() user: AuthenticatedRequestUser, @Query('includeInactive') includeInactive?: string) {
    return this.service.list(actorOf(user), includeInactive === 'true' || includeInactive === '1');
  }

  @Get('users')
  getCompanyUsers(@CurrentUser() user: AuthenticatedRequestUser) {
    return this.service.getCompanyUsers(actorOf(user));
  }

  @Get(':id')
  get(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.service.get(actorOf(user), id);
  }

  @Post()
  @RequirePermissions('sales.manage', 'crm.manage')
  create(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: CreateSalesTeamDto) {
    return this.service.create(actorOf(user), dto);
  }

  @Patch(':id')
  @RequirePermissions('sales.manage', 'crm.manage')
  update(
    @CurrentUser() user: AuthenticatedRequestUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateSalesTeamDto,
  ) {
    return this.service.update(actorOf(user), id, dto);
  }

  @Delete(':id')
  @RequirePermissions('sales.manage', 'crm.manage')
  delete(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.service.delete(actorOf(user), id);
  }
}
