import { apiClient } from '@/lib/api-client';
import type { AnalyticsForecastDto, AnalyticsOverviewDto } from '@nusa-erp/core-manifest';

export const analyticsApi = {
  getOverview: () => apiClient.get<AnalyticsOverviewDto>('/analytics/overview'),
  getForecast: () => apiClient.get<AnalyticsForecastDto>('/analytics/forecast'),
};

/** "2026-10" → "Oktober 2026" */
export function formatMonth(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, 1)).toLocaleDateString('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}
