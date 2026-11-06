import { ModuleManifest } from '@nusa-erp/core-manifest';

const READ = ['pos.read'];

export const posManifest: ModuleManifest = {
  id: 'pos',
  name: 'Point of Sale',
  version: '1.0.0',
  summary: 'Store register: register sessions, cart, manual cash/transfer/QRIS payments, receipts and refunds',
  description:
    'Direct retail sales at the register. Stock is reduced through Inventory and sales are posted through the Accounting ledger. Transfer and QRIS payments are confirmed manually by the cashier; there is no payment gateway. A receipt is not a Faktur Pajak.',
  author: 'Nusa ERP Retail Team',
  edition: 'community',
  category: 'sales',
  sequence: 80,
  isCore: false,
  // Completed sales need stock (Inventory) and the ledger (Accounting → Invoicing); products are the catalog
  dependencies: ['products', 'inventory', 'accounting'],
  capabilities: ['pos.registers', 'pos.sessions', 'pos.checkout', 'pos.refunds', 'pos.receipts', 'pos.reports'],
  icon: 'mdi-storefront-outline',
  color: '#79A88B',
  permissions: [
    { code: 'pos.read', name: 'View POS', description: 'View POS registers, sessions, orders and payments', category: 'Point of Sale' },
    { code: 'pos.sell', name: 'Sell at the Register', description: 'Create sales in your own register session', category: 'Point of Sale' },
    { code: 'pos.payments.verify', name: 'Confirm Non-Cash Payments', description: 'Confirm transfer/QRIS payments after the funds are checked', category: 'Point of Sale' },
    { code: 'pos.orders.refund', name: 'POS Returns & Refunds', description: 'Process returned goods and refunds', category: 'Point of Sale' },
    { code: 'pos.sessions.open', name: 'Open Register Sessions', description: 'Open a register session with an opening cash balance', category: 'Point of Sale' },
    { code: 'pos.sessions.close', name: 'Close Register Sessions', description: 'Count cash and close your own register session', category: 'Point of Sale' },
    { code: 'pos.sessions.manage', name: 'Manage All Sessions', description: 'Take over and close other users\' register sessions', category: 'Point of Sale' },
    { code: 'pos.config.manage', name: 'Manage POS Configuration', description: 'Configure registers and payment methods', category: 'Point of Sale' },
    { code: 'pos.reports.read', name: 'View POS Reports', description: 'View register sales reports', category: 'Point of Sale' },
  ],
  navigation: [
    { id: 'pos-overview', label: 'Overview', icon: 'mdi-view-dashboard-outline', path: '/pos/overview', order: 10, permissions: READ },
    { id: 'pos-register', label: 'Open Register', icon: 'mdi-cash-register', path: '/pos/register', order: 20, permissions: ['pos.sell'] },
    { id: 'pos-orders', label: 'Orders', icon: 'mdi-receipt-text-outline', path: '/pos/orders', order: 30, permissions: READ },
    { id: 'pos-sessions', label: 'Sessions', icon: 'mdi-account-clock-outline', path: '/pos/sessions', order: 40, permissions: READ },
    { id: 'pos-payments', label: 'Payments', icon: 'mdi-cash-multiple', path: '/pos/payments', order: 50, permissions: READ },
    { id: 'pos-reporting', label: 'Reporting', icon: 'mdi-chart-box-outline', path: '/pos/reporting', order: 60, permissions: ['pos.reports.read'] },
    { id: 'pos-loyalty', label: 'Loyalty', icon: 'mdi-gift-outline', path: '/pos/loyalty', order: 65, permissions: ['pos.config.manage'] },
    { id: 'pos-configuration', label: 'Configuration', icon: 'mdi-cog-outline', path: '/pos/configuration', order: 70, permissions: READ },
  ],
};
