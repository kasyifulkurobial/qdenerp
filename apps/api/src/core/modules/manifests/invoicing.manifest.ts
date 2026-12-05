import { ModuleManifest } from '@nusa-erp/core-manifest';

const READ = ['invoicing.read'];

export const invoicingManifest: ModuleManifest = {
  id: 'invoicing',
  name: 'Invoicing',
  version: '1.0.0',
  summary: 'Customer invoices, down payments, vendor bills, credit notes and payments with double-entry journal entries',
  description:
    'Invoicing and payments where every status change is backed by a balanced debit-credit journal entry. A minimal ledger foundation, not a full accounting module.',
  author: 'Nusa ERP Finance Team',
  edition: 'community',
  category: 'finance',
  sequence: 60,
  isCore: false,
  dependencies: ['contacts'],
  capabilities: ['invoicing.customer_invoices', 'invoicing.down_payments', 'invoicing.vendor_bills', 'invoicing.credit_notes', 'invoicing.payments', 'invoicing.ledger'],
  icon: 'mdi-receipt-text-outline',
  color: '#79A88B',
  permissions: [
    { code: 'invoicing.read', name: 'View Invoices & Bills', description: 'View customer invoices, vendor bills and credit notes', category: 'Invoicing' },
    { code: 'invoicing.create', name: 'Create Invoices & Bills', description: 'Create draft invoices, bills, down payments and credit notes', category: 'Invoicing' },
    { code: 'invoicing.update', name: 'Edit Drafts', description: 'Edit draft invoices and bills', category: 'Invoicing' },
    { code: 'invoicing.post', name: 'Post Documents', description: 'Post invoices, bills and credit notes to the journal', category: 'Invoicing' },
    { code: 'invoicing.cancel', name: 'Cancel Documents', description: 'Cancel documents and payments through reversal entries', category: 'Invoicing' },
    { code: 'invoicing.manage', name: 'Manage Finance Configuration', description: 'Manage accounts and cash/bank journals', category: 'Invoicing' },
    { code: 'invoicing.payments.register', name: 'Register Payments', description: 'Register incoming and outgoing payments', category: 'Invoicing' },
    { code: 'invoicing.payments.read', name: 'View Payments', description: 'View the payment list and payment details', category: 'Invoicing' },
    { code: 'invoicing.reports.read', name: 'View Receivables & Payables Reports', description: 'View receivable and payable balances per partner', category: 'Invoicing' },
  ],
  // Odoo 19 Invoicing menu: Overview | Customers | Vendors | Tax & Reporting | Configuration (dropdown groups; children keep their own permissions)
  navigation: [
    { id: 'invoicing-overview', label: 'Overview', icon: 'mdi-view-dashboard-outline', path: '/invoicing/overview', order: 10, permissions: READ },
    {
      id: 'invoicing-customers-group',
      label: 'Customers',
      icon: 'mdi-account-cash-outline',
      path: '/invoicing/customer-invoices',
      order: 20,
      permissions: READ,
      children: [
        { id: 'invoicing-customer-invoices', label: 'Invoices', icon: 'mdi-receipt-text-outline', path: '/invoicing/customer-invoices', order: 10, permissions: READ },
        { id: 'invoicing-credit-notes', label: 'Credit Notes', icon: 'mdi-file-undo-outline', path: '/invoicing/credit-notes', order: 20, permissions: READ },
        { id: 'invoicing-payments', label: 'Payments', icon: 'mdi-cash-multiple', path: '/invoicing/payments', order: 30, permissions: ['invoicing.payments.read'] },
      ],
    },
    {
      id: 'invoicing-vendors-group',
      label: 'Vendors',
      icon: 'mdi-truck-outline',
      path: '/invoicing/vendor-bills',
      order: 30,
      permissions: READ,
      children: [
        { id: 'invoicing-vendor-bills', label: 'Bills', icon: 'mdi-file-document-arrow-right-outline', path: '/invoicing/vendor-bills', order: 10, permissions: READ },
        { id: 'invoicing-vendor-payments', label: 'Payments', icon: 'mdi-cash-multiple', path: '/invoicing/payments?direction=OUTBOUND', order: 20, permissions: ['invoicing.payments.read'] },
      ],
    },
    {
      id: 'invoicing-tax-reporting-group',
      label: 'Tax & Reporting',
      icon: 'mdi-chart-box-outline',
      path: '/invoicing/efaktur',
      order: 40,
      permissions: READ,
      children: [
        { id: 'invoicing-efaktur', label: 'e-Faktur', icon: 'mdi-file-certificate-outline', path: '/invoicing/efaktur', order: 10, permissions: READ },
        { id: 'invoicing-withholding', label: 'Bukti Potong (PPh)', icon: 'mdi-file-percent-outline', path: '/invoicing/bukti-potong', order: 20, permissions: READ },
        { id: 'invoicing-reporting', label: 'Reporting', icon: 'mdi-chart-box-outline', path: '/invoicing/reporting', order: 30, permissions: ['invoicing.reports.read'] },
      ],
    },
    {
      id: 'invoicing-configuration-group',
      label: 'Configuration',
      icon: 'mdi-cog-outline',
      path: '/invoicing/configuration',
      order: 50,
      permissions: READ,
      children: [
        { id: 'invoicing-config-settings', label: 'Settings & Taxes', icon: 'mdi-cog-outline', path: '/invoicing/configuration', order: 10, permissions: READ },
        { id: 'invoicing-config-payment-terms', label: 'Payment Terms', icon: 'mdi-calendar-clock-outline', path: '/invoicing/payment-terms', order: 20, permissions: READ },
      ],
    },
  ],
};
