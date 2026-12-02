import { Authenticated } from '../auth/decorators/authenticated.decorator';
import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/guards/auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RequireAnyPermission } from '../auth/decorators/require-permissions.decorator';
import { CurrentUser, AuthenticatedRequestUser } from '../auth/decorators/current-user.decorator';
import { CommercialActor } from './sales-teams.service';
import { UtmService } from './utm.service';
import type { CreateUtmDto } from '@nusa-erp/core-manifest';

const actorOf = (u: AuthenticatedRequestUser): CommercialActor => ({
  tenantId: u.tenantId,
  companyId: u.activeCompanyId,
  userId: u.id,
});

@Controller('utm')
@UseGuards(AuthGuard, PermissionsGuard)
export class UtmController {
  constructor(private readonly service: UtmService) {}

  @Authenticated()
  @Get('campaigns')
  listCampaigns(@CurrentUser() user: AuthenticatedRequestUser, @Query('includeInactive') inc?: string) {
    return this.service.listCampaigns(actorOf(user), inc === 'true' || inc === '1');
  }

  @Post('campaigns')
  @RequireAnyPermission('sales.manage', 'crm.manage')
  createCampaign(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: CreateUtmDto) {
    return this.service.createCampaign(actorOf(user), dto);
  }

  @Authenticated()
  @Get('mediums')
  listMediums(@CurrentUser() user: AuthenticatedRequestUser, @Query('includeInactive') inc?: string) {
    return this.service.listMediums(actorOf(user), inc === 'true' || inc === '1');
  }

  @Post('mediums')
  @RequireAnyPermission('sales.manage', 'crm.manage')
  createMedium(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: CreateUtmDto) {
    return this.service.createMedium(actorOf(user), dto);
  }

  @Authenticated()
  @Get('sources')
  listSources(@CurrentUser() user: AuthenticatedRequestUser, @Query('includeInactive') inc?: string) {
    return this.service.listSources(actorOf(user), inc === 'true' || inc === '1');
  }

  @Post('sources')
  @RequireAnyPermission('sales.manage', 'crm.manage')
  createSource(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: CreateUtmDto) {
    return this.service.createSource(actorOf(user), dto);
  }
}
