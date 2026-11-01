import { Injectable } from '@nestjs/common';
import { LICENSED_FEATURES, type AnalyticsForecastDto, type AnalyticsMonthDto, type AnalyticsOverviewDto } from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { EntitlementsService } from '../../core/licensing/entitlements.service';
import type { ModuleActor } from '../../core/modules/module-active.guard';
import { utcTimestamp } from '../../common/sql/utc-timestamp';

const MONTHS = 6;
const WIB_OFFSET_MS = 7 * 3_600_000;

/** First instant (UTC) of the WIB month `offset` months from the current one. */
function wibMonthStart(now: number, offset: number): Date {
  const wib = new Date(now + WIB_OFFSET_MS);
  return new Date(Date.UTC(wib.getUTCFullYear(), wib.getUTCMonth() + offset, 1) - WIB_OFFSET_MS);
}

function monthKey(d: Date): string {
  const wib = new Date(d.getTime() + WIB_OFFSET_MS);
  return `${wib.getUTCFullYear()}-${String(wib.getUTCMonth() + 1).padStart(2, '0')}`;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Enterprise analytics over confirmed sales orders. Entitlement is re-checked here, not only in route guards,
 * because services can be called from other code paths.
 */
@Injectable()
export class AnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly entitlements: EntitlementsService,
  ) {}

  /** Revenue (excluding PPN) per WIB month for the last MONTHS months including the current one, zero-filled. */
  private async monthly(actor: ModuleActor): Promise<AnalyticsMonthDto[]> {
    const now = Date.now();
    const start = wibMonthStart(now, -(MONTHS - 1));
    const rows = await this.prisma.$queryRaw<Array<{ month: string; revenue: string; orders: number }>>`
      SELECT to_char(date_trunc('month', "confirmedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Jakarta'), 'YYYY-MM') AS month,
             SUM("totalAmount" - "taxTotal")::text AS revenue, COUNT(*)::int AS orders
      FROM mod_sales_orders
      WHERE "tenantId" = ${actor.tenantId} AND "companyId" = ${actor.companyId} AND status = 'CONFIRMED'
        AND "confirmedAt" >= ${utcTimestamp(start)}
      GROUP BY 1`;
    const byMonth = new Map(rows.map((r) => [r.month, r]));
    return Array.from({ length: MONTHS }, (_, i) => {
      const key = monthKey(wibMonthStart(now, i - (MONTHS - 1)));
      const r = byMonth.get(key);
      return { month: key, revenue: r ? round2(Number(r.revenue)) : 0, orders: r?.orders ?? 0 };
    });
  }

  async overview(actor: ModuleActor): Promise<AnalyticsOverviewDto> {
    await this.entitlements.assertModuleEntitlement('analytics');
    const [months, company, top] = await Promise.all([
      this.monthly(actor),
      this.prisma.company.findFirst({ where: { id: actor.companyId, tenantId: actor.tenantId }, select: { currency: true } }),
      // Ranked by revenue excluding PPN (a tax collected for the state)
      this.prisma.$queryRaw<Array<{ name: string; revenue: string; orders: number }>>`
        SELECT "customerNameSnapshot" AS name, SUM("totalAmount" - "taxTotal")::text AS revenue, COUNT(*)::int AS orders
        FROM mod_sales_orders
        WHERE "tenantId" = ${actor.tenantId} AND "companyId" = ${actor.companyId} AND status = 'CONFIRMED'
          AND "confirmedAt" >= ${utcTimestamp(wibMonthStart(Date.now(), -(MONTHS - 1)))}
        GROUP BY 1
        ORDER BY SUM("totalAmount" - "taxTotal") DESC
        LIMIT 5`,
    ]);
    const totalRevenue = round2(months.reduce((a, m) => a + m.revenue, 0));
    const totalOrders = months.reduce((a, m) => a + m.orders, 0);
    // Last complete month vs the one before (the current month is still running)
    const last = months[MONTHS - 2]!;
    const prev = months[MONTHS - 3]!;
    return {
      currency: company?.currency ?? 'IDR',
      months,
      totalRevenue,
      totalOrders,
      averageOrderValue: totalOrders ? round2(totalRevenue / totalOrders) : 0,
      lastMonthChangePct: prev.revenue > 0 ? round2(((last.revenue - prev.revenue) / prev.revenue) * 100) : null,
      topCustomers: top.map((t) => ({ name: t.name, revenue: round2(Number(t.revenue)), orders: t.orders })),
    };
  }

  /** Least-squares linear trend over the monthly series, projected three months ahead (never below zero). */
  async forecast(actor: ModuleActor): Promise<AnalyticsForecastDto> {
    await this.entitlements.assertModuleEntitlement('analytics');
    await this.entitlements.assertFeatureEntitlement(LICENSED_FEATURES.ANALYTICS_FORECASTS);
    const basis = await this.monthly(actor);
    if (basis.filter((m) => m.orders > 0).length < 3) return { method: 'LINEAR_TREND', basis, projection: [], insufficientData: true };

    const n = basis.length;
    const meanX = (n - 1) / 2;
    const meanY = basis.reduce((a, m) => a + m.revenue, 0) / n;
    let num = 0;
    let den = 0;
    basis.forEach((m, x) => {
      num += (x - meanX) * (m.revenue - meanY);
      den += (x - meanX) ** 2;
    });
    const slope = num / den;
    const now = Date.now();
    const projection = [1, 2, 3].map((k) => ({
      month: monthKey(wibMonthStart(now, k)),
      revenue: round2(Math.max(0, meanY + slope * (n - 1 + k - meanX))),
    }));
    return { method: 'LINEAR_TREND', basis, projection, insufficientData: false };
  }
}
