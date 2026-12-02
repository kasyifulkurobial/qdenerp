import { Authenticated } from '../auth/decorators/authenticated.decorator';
import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/guards/auth.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { RequireAnyPermission } from '../auth/decorators/require-permissions.decorator';
import { CurrentUser, AuthenticatedRequestUser } from '../auth/decorators/current-user.decorator';
import { CommercialActor } from './sales-teams.service';
import { CrmLostReasonsService } from './crm-lost-reasons.service';
import type { CreateCrmLostReasonDto, UpdateCrmLostReasonDto } from '@nusa-erp/core-manifest';

const actorOf = (u: AuthenticatedRequestUser): CommercialActor => ({
  tenantId: u.tenantId,
  companyId: u.activeCompanyId,
  userId: u.id,
});

@Controller('crm-lost-reasons')
@UseGuards(AuthGuard, PermissionsGuard)
export class CrmLostReasonsController {
  constructor(private readonly service: CrmLostReasonsService) {}

  @Authenticated()
  @Get()
  list(@CurrentUser() user: AuthenticatedRequestUser, @Query('includeInactive') inc?: string) {
    return this.service.list(actorOf(user), inc === 'true' || inc === '1');
  }

  @Post()
  @RequireAnyPermission('crm.stages.manage', 'crm.manage')
  create(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: CreateCrmLostReasonDto) {
    return this.service.create(actorOf(user), dto);
  }

  @Patch(':id')
  @RequireAnyPermission('crm.stages.manage', 'crm.manage')
  update(
    @CurrentUser() user: AuthenticatedRequestUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateCrmLostReasonDto,
  ) {
    return this.service.update(actorOf(user), id, dto);
  }

  @Delete(':id')
  @RequireAnyPermission('crm.stages.manage', 'crm.manage')
  delete(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.service.delete(actorOf(user), id);
  }
}
