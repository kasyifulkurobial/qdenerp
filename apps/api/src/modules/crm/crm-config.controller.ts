import { BadRequestException, Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put, Query, UseGuards } from '@nestjs/common';
import { TenantContext } from '@nusa-erp/core-manifest';
import { AuthGuard } from '../../core/auth/guards/auth.guard';
import { PermissionsGuard } from '../../core/auth/guards/permissions.guard';
import { CurrentUser } from '../../core/auth/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/auth/decorators/require-permissions.decorator';
import { CrmConfigService } from './crm-config.service';
import {
  CreateActivityPlanDto,
  CreateRecurringPlanDto,
  LaunchActivityPlanDto,
  QueryCrmPlansDto,
  UpdateActivityPlanDto,
  UpdateCrmSettingsBodyDto,
  UpdateRecurringPlanDto,
} from './dto/crm-config.dto';

/** CRM configuration: recurring plans, activity plans (and launching one), settings. Read crm.read, write crm.manage. */
@Controller('crm')
@UseGuards(AuthGuard, PermissionsGuard)
export class CrmConfigController {
  constructor(private readonly config: CrmConfigService) {}

  private companyOf(user: any): string {
    const companyId = user?.activeCompanyId || user?.companyId;
    if (!companyId) throw new BadRequestException('No active company found in your session');
    return companyId;
  }

  // Recurring plans
  @Get('recurring-plans')
  @RequirePermissions('crm.read')
  listRecurring(@CurrentUser() user: TenantContext, @Query() q: QueryCrmPlansDto) {
    return this.config.listRecurringPlans(user.tenantId, this.companyOf(user), q);
  }

  @Post('recurring-plans')
  @RequirePermissions('crm.manage')
  createRecurring(@CurrentUser() user: TenantContext, @Body() dto: CreateRecurringPlanDto) {
    return this.config.createRecurringPlan(user.tenantId, this.companyOf(user), user.userId, dto);
  }

  @Put('recurring-plans/:id')
  @RequirePermissions('crm.manage')
  updateRecurring(@CurrentUser() user: TenantContext, @Param('id', new ParseUUIDPipe()) id: string, @Body() dto: UpdateRecurringPlanDto) {
    return this.config.updateRecurringPlan(user.tenantId, this.companyOf(user), user.userId, id, dto);
  }

  @Delete('recurring-plans/:id')
  @RequirePermissions('crm.manage')
  deleteRecurring(@CurrentUser() user: TenantContext, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.config.deleteRecurringPlan(user.tenantId, this.companyOf(user), user.userId, id);
  }

  // Activity plans
  @Get('activity-plans')
  @RequirePermissions('crm.read')
  listPlans(@CurrentUser() user: TenantContext, @Query() q: QueryCrmPlansDto) {
    return this.config.listActivityPlans(user.tenantId, this.companyOf(user), q);
  }

  @Post('activity-plans')
  @RequirePermissions('crm.manage')
  createPlan(@CurrentUser() user: TenantContext, @Body() dto: CreateActivityPlanDto) {
    return this.config.createActivityPlan(user.tenantId, this.companyOf(user), user.userId, dto);
  }

  @Get('activity-plans/:id')
  @RequirePermissions('crm.read')
  getPlan(@CurrentUser() user: TenantContext, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.config.getActivityPlan(user.tenantId, this.companyOf(user), id);
  }

  @Put('activity-plans/:id')
  @RequirePermissions('crm.manage')
  updatePlan(@CurrentUser() user: TenantContext, @Param('id', new ParseUUIDPipe()) id: string, @Body() dto: UpdateActivityPlanDto) {
    return this.config.updateActivityPlan(user.tenantId, this.companyOf(user), user.userId, id, dto);
  }

  @Delete('activity-plans/:id')
  @RequirePermissions('crm.manage')
  deletePlan(@CurrentUser() user: TenantContext, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.config.deleteActivityPlan(user.tenantId, this.companyOf(user), user.userId, id);
  }

  // Launch a plan on a record
  @Post('leads/:id/launch-plan')
  @RequirePermissions('crm.update')
  launchOnLead(@CurrentUser() user: TenantContext, @Param('id', new ParseUUIDPipe()) id: string, @Body() dto: LaunchActivityPlanDto) {
    return this.config.launchPlan(user.tenantId, this.companyOf(user), user.userId, 'LEAD', id, dto.planId, dto.date);
  }

  @Post('opportunities/:id/launch-plan')
  @RequirePermissions('crm.update')
  launchOnOpportunity(@CurrentUser() user: TenantContext, @Param('id', new ParseUUIDPipe()) id: string, @Body() dto: LaunchActivityPlanDto) {
    return this.config.launchPlan(user.tenantId, this.companyOf(user), user.userId, 'OPPORTUNITY', id, dto.planId, dto.date);
  }

  // Settings
  @Get('settings')
  @RequirePermissions('crm.read')
  getSettings(@CurrentUser() user: TenantContext) {
    return this.config.getSettings(user.tenantId, this.companyOf(user));
  }

  @Put('settings')
  @RequirePermissions('crm.manage')
  updateSettings(@CurrentUser() user: TenantContext, @Body() dto: UpdateCrmSettingsBodyDto) {
    return this.config.updateSettings(user.tenantId, this.companyOf(user), user.userId, dto);
  }
}
