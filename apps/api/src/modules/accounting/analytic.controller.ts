import { BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { AuthGuard } from '../../core/auth/guards/auth.guard';
import { PermissionsGuard } from '../../core/auth/guards/permissions.guard';
import { CurrentUser, type AuthenticatedRequestUser } from '../../core/auth/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/auth/decorators/require-permissions.decorator';
import { AccountingActiveGuard } from './accounting.controller';
import type { AccountingActor } from './accounts.service';
import { AnalyticService } from './analytic.service';
import { FollowUpsService } from './follow-ups.service';
import {
  CreateAnalyticAccountDto,
  CreateAnalyticPlanDto,
  QueryAnalyticAccountsDto,
  QueryAnalyticReportDto,
  SendFollowUpDto,
  QueryFollowUpLetterDto,
  QueryFollowUpLogDto,
  QueryFollowUpsDto,
  UpdateAnalyticAccountDto,
  UpdateAnalyticPlanDto,
  UpdateDunningLevelDto,
} from './dto/analytic.dto';

function actor(user: AuthenticatedRequestUser): AccountingActor {
  if (!user?.activeCompanyId) throw new BadRequestException('No active company was found in your session.');
  return { tenantId: user.tenantId, companyId: user.activeCompanyId, userId: user.id ?? null };
}

const uuid = new ParseUUIDPipe();

/** Analytic accounting (plans, accounts, report) and customer follow-ups. Same guards as the rest of Accounting. */
@Controller('accounting')
@UseGuards(AuthGuard, PermissionsGuard, AccountingActiveGuard)
export class AnalyticController {
  constructor(
    private readonly analytic: AnalyticService,
    private readonly followUps: FollowUpsService,
  ) {}

  @Get('analytic/plans')
  @RequirePermissions('accounting.read')
  plans(@CurrentUser() user: AuthenticatedRequestUser, @Query('includeArchived') includeArchived?: string) {
    return this.analytic.listPlans(actor(user), includeArchived === 'true');
  }

  @Post('analytic/plans')
  @RequirePermissions('accounting.analytic.manage')
  createPlan(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: CreateAnalyticPlanDto) {
    return this.analytic.createPlan(actor(user), dto);
  }

  @Put('analytic/plans/:id')
  @RequirePermissions('accounting.analytic.manage')
  updatePlan(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: UpdateAnalyticPlanDto) {
    return this.analytic.updatePlan(actor(user), id, dto);
  }

  @Get('analytic/accounts')
  @RequirePermissions('accounting.read')
  accounts(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: QueryAnalyticAccountsDto) {
    return this.analytic.listAccounts(actor(user), q);
  }

  @Post('analytic/accounts')
  @RequirePermissions('accounting.analytic.manage')
  createAccount(@CurrentUser() user: AuthenticatedRequestUser, @Body() dto: CreateAnalyticAccountDto) {
    return this.analytic.createAccount(actor(user), dto);
  }

  @Put('analytic/accounts/:id')
  @RequirePermissions('accounting.analytic.manage')
  updateAccount(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: UpdateAnalyticAccountDto) {
    return this.analytic.updateAccount(actor(user), id, dto);
  }

  @Get('analytic/report')
  @RequirePermissions('accounting.reports.read')
  report(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: QueryAnalyticReportDto) {
    return this.analytic.report(actor(user), q);
  }

  // ---------------------------------------------------------------
  // FOLLOW-UPS
  // ---------------------------------------------------------------

  @Get('follow-ups')
  @RequirePermissions('accounting.read')
  followUpList(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: QueryFollowUpsDto) {
    return this.followUps.list(actor(user), q.search);
  }

  @Get('follow-ups/levels')
  @RequirePermissions('accounting.read')
  levels(@CurrentUser() user: AuthenticatedRequestUser) {
    return this.followUps.listLevels(actor(user));
  }

  @Put('follow-ups/levels/:id')
  @RequirePermissions('accounting.followups.manage')
  updateLevel(@CurrentUser() user: AuthenticatedRequestUser, @Param('id', uuid) id: string, @Body() dto: UpdateDunningLevelDto) {
    return this.followUps.updateLevel(actor(user), id, dto);
  }

  @Get('follow-ups/:partnerId/letter')
  @RequirePermissions('accounting.read')
  async letter(
    @CurrentUser() user: AuthenticatedRequestUser,
    @Param('partnerId', uuid) partnerId: string,
    @Query() q: QueryFollowUpLetterDto,
    @Res() res: Response,
  ) {
    const { buffer, filename } = await this.followUps.letter(actor(user), partnerId, q.levelId);
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${filename}"`, 'Content-Length': buffer.length });
    res.end(buffer);
  }

  @Get('follow-ups/log')
  @RequirePermissions('accounting.read')
  logs(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: QueryFollowUpLogDto) {
    return this.followUps.logs(actor(user), q.partnerId);
  }

  @Post('follow-ups/:partnerId/send')
  @RequirePermissions('accounting.followups.manage')
  send(@CurrentUser() user: AuthenticatedRequestUser, @Param('partnerId', uuid) partnerId: string, @Body() dto: SendFollowUpDto) {
    return this.followUps.send(actor(user), partnerId, dto);
  }
}
