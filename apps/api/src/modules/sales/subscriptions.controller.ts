import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Query,
  Body,
  UseGuards,
  BadRequestException,
  ParseUUIDPipe,
} from '@nestjs/common';
import { TenantContext } from '@nusa-erp/core-manifest';
import { SubscriptionsService } from './subscriptions.service';
import {
  CreateSubscriptionPlanDto,
  UpdateSubscriptionPlanDto,
  CreateSubscriptionCloseReasonDto,
  UpdateSubscriptionCloseReasonDto,
  QuerySubscriptionsDto,
  CloseSubscriptionDto,
  UpdateSubscriptionSettingsDto,
} from './dto/subscriptions.dto';
import { AuthGuard } from '../../core/auth/guards/auth.guard';
import { PermissionsGuard } from '../../core/auth/guards/permissions.guard';
import { ModuleActiveGuard } from '../../core/modules/module-active.guard';

export const SalesSubscriptionsActiveGuard = ModuleActiveGuard('sales', 'Sales');
import { CurrentUser } from '../../core/auth/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/auth/decorators/require-permissions.decorator';

@Controller('sales/subscriptions')
@UseGuards(AuthGuard, PermissionsGuard, SalesSubscriptionsActiveGuard)
export class SubscriptionsController {
  constructor(private readonly subscriptionsService: SubscriptionsService) {}

  private getActiveCompanyId(user: any): string {
    const companyId = user.activeCompanyId || user.companyId;
    if (!companyId) {
      throw new BadRequestException('Active company context is required');
    }
    return companyId;
  }

  // ---------------------------------------------------------------------------
  // 1. SUBSCRIPTION PLANS
  // ---------------------------------------------------------------------------

  @Get('plans')
  @RequirePermissions('sales.read')
  async getPlans(@CurrentUser() user: TenantContext) {
    const companyId = this.getActiveCompanyId(user);
    return this.subscriptionsService.getPlans(user.tenantId, companyId);
  }

  @Post('plans')
  @RequirePermissions('sales.manage')
  async createPlan(
    @CurrentUser() user: TenantContext,
    @Body() dto: CreateSubscriptionPlanDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.subscriptionsService.createPlan(user.tenantId, companyId, dto);
  }

  @Patch('plans/:id')
  @RequirePermissions('sales.manage')
  async updatePlan(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateSubscriptionPlanDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.subscriptionsService.updatePlan(user.tenantId, companyId, id, dto);
  }

  @Delete('plans/:id')
  @RequirePermissions('sales.manage')
  async deletePlan(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.subscriptionsService.deletePlan(user.tenantId, companyId, id);
  }

  // ---------------------------------------------------------------------------
  // 2. SUBSCRIPTION CLOSE REASONS
  // ---------------------------------------------------------------------------

  @Get('close-reasons')
  @RequirePermissions('sales.read')
  async getCloseReasons(@CurrentUser() user: TenantContext) {
    const companyId = this.getActiveCompanyId(user);
    return this.subscriptionsService.getCloseReasons(user.tenantId, companyId);
  }

  @Post('close-reasons')
  @RequirePermissions('sales.manage')
  async createCloseReason(
    @CurrentUser() user: TenantContext,
    @Body() dto: CreateSubscriptionCloseReasonDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.subscriptionsService.createCloseReason(user.tenantId, companyId, dto);
  }

  @Patch('close-reasons/:id')
  @RequirePermissions('sales.manage')
  async updateCloseReason(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateSubscriptionCloseReasonDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.subscriptionsService.updateCloseReason(user.tenantId, companyId, id, dto);
  }

  @Delete('close-reasons/:id')
  @RequirePermissions('sales.manage')
  async deleteCloseReason(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.subscriptionsService.deleteCloseReason(user.tenantId, companyId, id);
  }

  // ---------------------------------------------------------------------------
  // 3. SUBSCRIPTIONS QUERY & KPIS
  // ---------------------------------------------------------------------------

  @Get('kpis')
  @RequirePermissions('sales.read')
  async getKpis(@CurrentUser() user: TenantContext) {
    const companyId = this.getActiveCompanyId(user);
    return this.subscriptionsService.getSubscriptionKpis(user.tenantId, companyId);
  }

  @Get()
  @RequirePermissions('sales.read')
  async findSubscriptions(
    @CurrentUser() user: TenantContext,
    @Query() query: QuerySubscriptionsDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.subscriptionsService.findSubscriptions(user.tenantId, companyId, query);
  }

  // ---------------------------------------------------------------------------
  // 4. SUBSCRIPTION LIFECYCLE ACTIONS
  // ---------------------------------------------------------------------------

  @Post(':id/pause')
  @RequirePermissions('sales.manage')
  async pauseSubscription(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.subscriptionsService.pauseSubscription(user.tenantId, companyId, id, user.userId);
  }

  @Post(':id/resume')
  @RequirePermissions('sales.manage')
  async resumeSubscription(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.subscriptionsService.resumeSubscription(user.tenantId, companyId, id, user.userId);
  }

  @Post(':id/close')
  @RequirePermissions('sales.manage')
  async closeSubscription(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: CloseSubscriptionDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.subscriptionsService.closeSubscription(user.tenantId, companyId, id, dto, user.userId);
  }

  @Post(':id/renew')
  @RequirePermissions('sales.manage')
  async renewSubscription(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.subscriptionsService.renewSubscription(user.tenantId, companyId, id, user.userId);
  }

  @Patch(':id/settings')
  @RequirePermissions('sales.manage')
  async updateSettings(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateSubscriptionSettingsDto,
  ) {
    const companyId = this.getActiveCompanyId(user);
    return this.subscriptionsService.updateSubscriptionSettings(user.tenantId, companyId, id, dto, user.userId);
  }

  @Post(':id/generate-invoice')
  @RequirePermissions('sales.manage')
  async generateInvoice(
    @CurrentUser() user: TenantContext,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const companyId = this.getActiveCompanyId(user);
    const actor = {
      tenantId: user.tenantId,
      companyId,
      userId: user.userId,
      roles: user.roles || [],
      permissions: user.permissions || [],
    };
    return this.subscriptionsService.generateInvoice(user.tenantId, companyId, id, actor);
  }

  @Post('process-recurring')
  @RequirePermissions('sales.manage')
  async processRecurring(@CurrentUser() user: TenantContext) {
    const companyId = this.getActiveCompanyId(user);
    const actor = {
      tenantId: user.tenantId,
      companyId,
      userId: user.userId,
      roles: user.roles || [],
      permissions: user.permissions || [],
    };
    return this.subscriptionsService.processDueSubscriptions(user.tenantId, companyId, actor);
  }
}
