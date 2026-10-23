import { Controller, Get, UseGuards } from '@nestjs/common';
import { LICENSED_FEATURES } from '@nusa-erp/core-manifest';
import { AuthGuard } from '../../core/auth/guards/auth.guard';
import { PermissionsGuard } from '../../core/auth/guards/permissions.guard';
import { RequirePermissions } from '../../core/auth/decorators/require-permissions.decorator';
import { CurrentUser, type AuthenticatedRequestUser } from '../../core/auth/decorators/current-user.decorator';
import { ModuleActiveGuard, moduleActor } from '../../core/modules/module-active.guard';
import { FeatureEntitlementGuard } from '../../core/licensing/feature-entitlement.guard';
import { AnalyticsService } from './analytics.service';

const AnalyticsActiveGuard = ModuleActiveGuard('analytics', 'Advanced Analytics');

@Controller('analytics')
@UseGuards(AuthGuard, PermissionsGuard, AnalyticsActiveGuard)
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get('overview')
  @RequirePermissions('analytics.read')
  overview(@CurrentUser() user: AuthenticatedRequestUser) {
    return this.analytics.overview(moduleActor(user));
  }

  @Get('forecast')
  @UseGuards(FeatureEntitlementGuard(LICENSED_FEATURES.ANALYTICS_FORECASTS))
  @RequirePermissions('analytics.read')
  forecast(@CurrentUser() user: AuthenticatedRequestUser) {
    return this.analytics.forecast(moduleActor(user));
  }
}
