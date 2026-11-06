import { BadRequestException, Controller, Get, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { AuthGuard } from '../../core/auth/guards/auth.guard';
import { PermissionsGuard } from '../../core/auth/guards/permissions.guard';
import { CurrentUser, type AuthenticatedRequestUser } from '../../core/auth/decorators/current-user.decorator';
import { RequirePermissions } from '../../core/auth/decorators/require-permissions.decorator';
import { AccountingActiveGuard } from './accounting.controller';
import type { AccountingActor } from './accounts.service';
import { CashFlowService } from './cash-flow.service';
import { QueryCashFlowDto } from './dto/analytic.dto';

function actor(user: AuthenticatedRequestUser): AccountingActor {
  if (!user?.activeCompanyId) throw new BadRequestException('No active company was found in your session.');
  return { tenantId: user.tenantId, companyId: user.activeCompanyId, userId: user.id ?? null };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function journalIds(raw?: string): string[] {
  const ids = (raw ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (ids.some((id) => !UUID.test(id))) throw new BadRequestException('Invalid journal id');
  return ids;
}

/** Cash Flow Statement (Accounting > Reporting). Same guards as the other financial reports. */
@Controller('accounting/reports/cash-flow')
@UseGuards(AuthGuard, PermissionsGuard, AccountingActiveGuard)
export class CashFlowController {
  constructor(private readonly cashFlow: CashFlowService) {}

  @Get()
  @RequirePermissions('accounting.reports.read')
  report(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: QueryCashFlowDto) {
    return this.cashFlow.report(actor(user), { dateFrom: q.dateFrom, dateTo: q.dateTo, journalIds: journalIds(q.journalIds) });
  }

  @Get('export')
  @RequirePermissions('accounting.reports.read')
  async export(@CurrentUser() user: AuthenticatedRequestUser, @Query() q: QueryCashFlowDto, @Res() res: Response) {
    const report = await this.cashFlow.report(actor(user), { dateFrom: q.dateFrom, dateTo: q.dateTo, journalIds: journalIds(q.journalIds) });
    const csv = this.cashFlow.toCsv(report);
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="cash-flow-${report.dateFrom}-${report.dateTo}.csv"` });
    res.end(csv);
  }
}
