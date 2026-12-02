import { useTabNavigation } from '@/composables/useTabNavigation';

/** Opens accounting records inside the active workspace tab (viewIds match the routes' meta.tab). */
export function useAccountingNavigation() {
  const open = useTabNavigation('accounting');

  return {
    open,
    openAccount: (a: { id: string; code: string; name: string }) => open(`/accounting/accounts/${a.id}`, `${a.code} ${a.name}`, 'mdi-file-tree-outline', 'account', a.id),
    editAccount: (a: { id: string; code: string }) => open(`/accounting/accounts/${a.id}/edit`, `Edit ${a.code}`, 'mdi-pencil-outline', 'account-edit', a.id),
    newReconcileModel: () => open('/accounting/reconcile-models/new', 'New reconciliation model', 'mdi-plus-box-outline', 'reconcile-model-new'),
    editReconcileModel: (m: { id: string; name: string }) => open(`/accounting/reconcile-models/${m.id}`, m.name, 'mdi-pencil-outline', 'reconcile-model', m.id),
    newAccount: () => open('/accounting/accounts/new', 'New account', 'mdi-plus-box-outline', 'account-new'),
    openEntry: (e: { id: string; entryNumber: string | null }) => open(`/accounting/entries/${e.id}`, e.entryNumber ?? 'Draft journal entry', 'mdi-notebook-edit-outline', 'entry', e.id),
    editEntry: (e: { id: string; entryNumber: string | null }) => open(`/accounting/entries/${e.id}/edit`, `Edit ${e.entryNumber ?? 'draft'}`, 'mdi-pencil-outline', 'entry-edit', e.id),
    newEntry: () => open('/accounting/entries/new', 'New journal entry', 'mdi-plus-box-outline', 'entry-new'),
    openLedger: (accountId: string, label: string, range: { dateFrom?: string; dateTo?: string } = {}) => {
      const q = new URLSearchParams({ accountId, ...(range.dateFrom ? { dateFrom: range.dateFrom } : {}), ...(range.dateTo ? { dateTo: range.dateTo } : {}) }).toString();
      open(`/accounting/ledger?${q}`, `General Ledger ${label}`, 'mdi-book-open-page-variant-outline', 'ledger', q);
    },
    openBillMatch: (invoiceId: string, label: string) => open(`/accounting/matching?bill=${invoiceId}`, `Bill Matching ${label}`, 'mdi-compare-horizontal', 'matching', `bill=${invoiceId}`),
  };
}
