/** Advanced Analytics (Enterprise) — figures derived from confirmed sales orders of the active company. */

export interface AnalyticsMonthDto {
  /** YYYY-MM in Asia/Jakarta */
  month: string;
  revenue: number;
  orders: number;
}

export interface AnalyticsOverviewDto {
  currency: string;
  months: AnalyticsMonthDto[];
  totalRevenue: number;
  totalOrders: number;
  averageOrderValue: number;
  /** Change of the last complete month versus the one before it, in percent; null without a base. */
  lastMonthChangePct: number | null;
  topCustomers: Array<{ name: string; revenue: number; orders: number }>;
}

export interface AnalyticsForecastDto {
  method: 'LINEAR_TREND';
  basis: AnalyticsMonthDto[];
  projection: Array<{ month: string; revenue: number }>;
  /** Fewer than three months with confirmed sales: no projection is produced. */
  insufficientData: boolean;
}
