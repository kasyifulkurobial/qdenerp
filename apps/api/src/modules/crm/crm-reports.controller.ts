import { BadRequestException, Controller, Get, Query, UseGuards } from '@nestjs/common';
import { TenantContext } from '@nusa-erp/core-manifest';
import { AuthGuard } from '../../core/auth/guards/auth.guard';
import { PermissionsGuard } from '../../core/auth/guards/permissions.guard';
import { CurrentUser } from '../../core/auth/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/auth/decorators/require-permissions.decorator';
import { CrmReportsService } from './crm-reports.service';
import { CrmActivitiesAnalysisQueryDto, CrmAnalysisQueryDto } from './dto/crm-reports.dto';

/** Reporting pivots of the CRM (Odoo crm.lead / crm.activity.report pivot analysis); company always comes from the session. */
@Controller('crm/reports')
@UseGuards(AuthGuard, PermissionsGuard)
export class CrmReportsController {
  constructor(private readonly reports: CrmReportsService) {}

  private companyOf(user: any): string {
    const companyId = user?.activeCompanyId || user?.companyId;
    if (!companyId) throw new BadRequestException('No active company found in your session');
    return companyId;
  }

  @Get('analysis')
  @RequirePermissions('crm.reports.read')
  analysis(@CurrentUser() user: TenantContext, @Query() query: CrmAnalysisQueryDto) {
    return this.reports.analysis(user.tenantId, this.companyOf(user), query);
  }

  @Get('activities-analysis')
  @RequirePermissions('crm.reports.read')
  activitiesAnalysis(@CurrentUser() user: TenantContext, @Query() query: CrmActivitiesAnalysisQueryDto) {
    return this.reports.activitiesAnalysis(user.tenantId, this.companyOf(user), query);
  }
}
