import { ModuleManifest } from '@nusa-erp/core-manifest';

const READ = ['accounting.read'];

export const accountingManifest: ModuleManifest = {
  id: 'accounting',
  name: 'Accounting',
  version: '1.0.0',
  summary: 'Chart of accounts, general journal, general ledger, basic financial reports, bank reconciliation and three-way matching',
  description:
    'Double-entry accounting on top of the Invoicing ledger: manual journal entries, locked periods, general ledger, trial balance, profit and loss, balance sheet, manual bank reconciliation and PO–receipt–bill matching. Reports are not certified.',
  author: 'Nusa ERP Finance Team',
  edition: 'community',
  category: 'finance',
  sequence: 70,
  isCore: false,
  dependencies: ['invoicing'],
  capabilities: ['accounting.chart', 'accounting.entries', 'accounting.ledger', 'accounting.reports', 'accounting.reconciliation', 'accounting.bill_matching', 'accounting.periods'],
  icon: 'mdi-book-open-variant',
  color: '#79A88B',
  permissions: [
    { code: 'accounting.read', name: 'View Accounting', description: 'View accounts, journal entries, general ledger and reconciliation', category: 'Accounting' },
    { code: 'accounting.entries.create', name: 'Create Manual Journal Entries', description: 'Create and edit draft manual journal entries', category: 'Accounting' },
    { code: 'accounting.entries.post', name: 'Post Manual Journal Entries', description: 'Post manual journal entries to the general ledger', category: 'Accounting' },
    { code: 'accounting.entries.reverse', name: 'Reverse Journal Entries', description: 'Reverse posted manual journal entries', category: 'Accounting' },
    { code: 'accounting.accounts.manage', name: 'Manage Chart of Accounts', description: 'Create, edit and archive accounts', category: 'Accounting' },
    { code: 'accounting.journals.manage', name: 'Manage Journals & Policies', description: 'Configure journals and bill matching policies', category: 'Accounting' },
    { code: 'accounting.reconcile', name: 'Reconciliation & Matching', description: 'Record bank statement lines, reconcile and approve matching exceptions', category: 'Accounting' },
    { code: 'accounting.periods.manage', name: 'Manage Periods', description: 'Create, lock and reopen accounting periods', category: 'Accounting' },
    { code: 'accounting.analytic.manage', name: 'Manage Analytic Accounts', description: 'Create and edit analytic plans and accounts', category: 'Accounting' },
    { code: 'accounting.followups.manage', name: 'Manage Customer Follow-ups', description: 'Configure follow-up levels and send payment reminders', category: 'Accounting' },
    { code: 'accounting.reports.read', name: 'View Financial Reports', description: 'View trial balance, profit and loss and balance sheet', category: 'Accounting' },
  ],
  navigation: [
    { id: 'accounting-overview', label: 'Overview', icon: 'mdi-view-dashboard-outline', path: '/accounting/overview', order: 10, permissions: READ },
    { id: 'accounting-accounts', label: 'Chart of Accounts', icon: 'mdi-file-tree-outline', path: '/accounting/accounts', order: 20, permissions: READ },
    { id: 'accounting-entries', label: 'Journal Entries', icon: 'mdi-notebook-edit-outline', path: '/accounting/entries', order: 30, permissions: READ },
    { id: 'accounting-ledger', label: 'General Ledger', icon: 'mdi-book-open-page-variant-outline', path: '/accounting/ledger', order: 40, permissions: READ },
    { id: 'accounting-bank', label: 'Bank & Cash', icon: 'mdi-bank-outline', path: '/accounting/bank', order: 50, permissions: READ },
    { id: 'accounting-reconciliation', label: 'Reconciliation', icon: 'mdi-check-all', path: '/accounting/reconciliation', order: 60, permissions: ['accounting.reconcile'] },
    { id: 'accounting-matching', label: 'Bill Matching', icon: 'mdi-compare-horizontal', path: '/accounting/matching', order: 70, permissions: READ },
    { id: 'accounting-reports', label: 'Financial Reports', icon: 'mdi-chart-box-outline', path: '/accounting/reports', order: 80, permissions: ['accounting.reports.read'] },
    { id: 'accounting-analytic', label: 'Analytic Accounts', icon: 'mdi-chart-tree', path: '/accounting/analytic', order: 82, permissions: READ },
    { id: 'accounting-analytic-report', label: 'Analytic Report', icon: 'mdi-chart-bar-stacked', path: '/accounting/analytic/report', order: 84, permissions: ['accounting.reports.read'] },
    { id: 'accounting-follow-ups', label: 'Follow-ups', icon: 'mdi-bell-ring-outline', path: '/accounting/follow-ups', order: 86, permissions: READ },
    { id: 'accounting-periods', label: 'Accounting Periods', icon: 'mdi-calendar-lock-outline', path: '/accounting/periods', order: 90, permissions: READ },
    { id: 'accounting-configuration', label: 'Configuration', icon: 'mdi-cog-outline', path: '/accounting/configuration', order: 100, permissions: READ },
  ],
};
