import { ModuleManifest } from '@nusa-erp/core-manifest';

export const analyticsManifest: ModuleManifest = {
  id: 'analytics',
  name: 'Advanced Analytics',
  version: '1.0.0',
  summary: 'Executive dashboard of confirmed sales and revenue trend forecasts',
  description: 'Monthly revenue summary, top customers and a three-month linear trend forecast from confirmed sales orders. Requires an Enterprise license; forecasts require the analytics.forecasts feature entitlement.',
  author: 'Nusa Enterprise Team',
  edition: 'enterprise',
  category: 'system',
  sequence: 60,
  isCore: false,
  dependencies: ['sales'],
  capabilities: ['analytics.executive', 'analytics.forecasts'],
  icon: 'mdi-chart-areaspline',
  color: '#7C3AED',
  permissions: [
    {
      code: 'analytics.read',
      name: 'View Analytics',
      description: 'View forecast charts and the executive dashboard',
      category: 'Analytics',
    },
    {
      code: 'analytics.manage',
      name: 'Manage Analytics Models',
      description: 'Configure analytics forecast parameters',
      category: 'Analytics',
    },
  ],
  navigation: [
    {
      id: 'analytics-overview',
      label: 'Executive Dashboard',
      icon: 'mdi-chart-line',
      path: '/analytics/overview',
      order: 10,
      permissions: ['analytics.read'],
    },
    {
      id: 'analytics-forecasts',
      label: 'Revenue Forecast',
      icon: 'mdi-finance',
      path: '/analytics/forecasts',
      order: 20,
      permissions: ['analytics.read'],
    },
  ],
};
