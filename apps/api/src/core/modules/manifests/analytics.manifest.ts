import { ModuleManifest } from '@nusa-erp/core-manifest';

export const analyticsManifest: ModuleManifest = {
  id: 'analytics',
  name: 'Advanced Analytics',
  version: '1.0.0',
  summary: 'Dasbor eksekutif penjualan terkonfirmasi dan proyeksi tren pendapatan',
  description: 'Ringkasan pendapatan bulanan, pelanggan utama, dan proyeksi tren linear tiga bulan dari pesanan penjualan terkonfirmasi. Memerlukan lisensi Enterprise; proyeksi memerlukan hak fitur analytics.forecasts.',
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
      label: 'Dasbor Eksekutif',
      icon: 'mdi-chart-line',
      path: '/analytics/overview',
      order: 10,
      permissions: ['analytics.read'],
    },
    {
      id: 'analytics-forecasts',
      label: 'Proyeksi Pendapatan',
      icon: 'mdi-finance',
      path: '/analytics/forecasts',
      order: 20,
      permissions: ['analytics.read'],
    },
  ],
};
