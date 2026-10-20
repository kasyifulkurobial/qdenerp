import { ModuleManifest } from '@nusa-erp/core-manifest';

export const analyticsManifest: ModuleManifest = {
  id: 'analytics',
  name: 'Advanced Analytics',
  version: '1.0.0',
  summary: 'Analitik prediktif bisnis, proyeksi pendapatan, dan dasbor eksekutif AI',
  description: 'Wawasan bisnis tingkat lanjut, analisis tren penjualan berbasis pembelajaran mesin, dan konsolidasi laporan eksekutif.',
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
      name: 'Lihat Analitik',
      description: 'Melihat grafik proyeksi dan dasbor eksekutif',
      category: 'Analitik',
    },
    {
      code: 'analytics.manage',
      name: 'Kelola Model Analitik',
      description: 'Mengatur parameter proyeksi analitik',
      category: 'Analitik',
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
