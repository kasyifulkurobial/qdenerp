import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service';
import { CrmService } from './crm.service';

/**
 * Rule-based lead assignment on a schedule (Odoo runs it from a cron). Every CRM_ASSIGNMENT_INTERVAL_MINUTES (default 360,
 * 0 switches it off) the leads that have no salesperson yet are given to the teams that opted in (assignmentEnabled). The same
 * conditional update as the manual button claims each lead, so two instances running at once never give one lead to two people.
 */
@Injectable()
export class CrmAssignmentScheduler implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CrmAssignmentScheduler.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly crm: CrmService,
  ) {}

  onModuleInit(): void {
    const minutes = Number(process.env.CRM_ASSIGNMENT_INTERVAL_MINUTES ?? 360);
    if (!(minutes > 0)) return;
    this.timer = setInterval(() => void this.runOnce(), Math.max(1_000, minutes * 60_000));
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** One pass over every company that has a team with assignment switched on; returns how many leads were assigned. */
  async runOnce(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    let assigned = 0;
    try {
      const scopes = await this.prisma.salesTeam.findMany({
        where: { isActive: true, assignmentEnabled: true },
        distinct: ['tenantId', 'companyId'],
        select: { tenantId: true, companyId: true },
      });
      for (const scope of scopes) {
        // A company that switched the scheduled assignment off in CRM settings is skipped (no row = on)
        const setting = await this.prisma.crmSetting.findUnique({ where: { companyId: scope.companyId }, select: { scheduledAssignmentEnabled: true } });
        if (setting && !setting.scheduledAssignmentEnabled) continue;
        try {
          const result = await this.crm.autoAssignLeads(scope.tenantId, scope.companyId);
          assigned += result.totalAssigned;
        } catch (err) {
          // CRM switched off for the tenant, or a failure in one company: the others still run
          this.logger.debug(`Lead assignment skipped for company ${scope.companyId}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      if (assigned > 0) this.logger.log(`Scheduled lead assignment: ${assigned} lead(s) assigned`);
    } finally {
      this.running = false;
    }
    return assigned;
  }
}
