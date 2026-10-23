import { useRouter } from 'vue-router';
import { useWorkspaceStore } from '@/stores/workspace';

/** Opens accounting records as workspace tabs (viewIds match the routes' meta.tab). */
export function useAccountingNavigation() {
  const router = useRouter();
  const workspace = useWorkspaceStore();

  function open(path: string, title: string, icon: string, viewId: string, recordId?: string) {
    workspace.openTab({ moduleId: 'accounting', viewId, recordId, title, icon, path, closable: true });
    router.push(path);
  }

  return {
    open,
    openAccount: (a: { id: string; code: string; name: string }) => open(`/accounting/accounts/${a.id}`, `${a.code} ${a.name}`, 'mdi-file-tree-outline', 'account', a.id),
    editAccount: (a: { id: string; code: string }) => open(`/accounting/accounts/${a.id}/edit`, `Edit ${a.code}`, 'mdi-pencil-outline', 'account-edit', a.id),
    newAccount: () => open('/accounting/accounts/new', 'Akun Baru', 'mdi-plus-box-outline', 'account-new'),
    openEntry: (e: { id: string; entryNumber: string | null }) => open(`/accounting/entries/${e.id}`, e.entryNumber ?? 'Draf jurnal', 'mdi-notebook-edit-outline', 'entry', e.id),
    editEntry: (e: { id: string; entryNumber: string | null }) => open(`/accounting/entries/${e.id}/edit`, `Edit ${e.entryNumber ?? 'draf'}`, 'mdi-pencil-outline', 'entry-edit', e.id),
    newEntry: () => open('/accounting/entries/new', 'Jurnal Baru', 'mdi-plus-box-outline', 'entry-new'),
    openLedger: (accountId: string, label: string, range: { dateFrom?: string; dateTo?: string } = {}) => {
      const q = new URLSearchParams({ accountId, ...(range.dateFrom ? { dateFrom: range.dateFrom } : {}), ...(range.dateTo ? { dateTo: range.dateTo } : {}) }).toString();
      open(`/accounting/ledger?${q}`, `Buku Besar ${label}`, 'mdi-book-open-page-variant-outline', 'ledger', q);
    },
    openBillMatch: (invoiceId: string, label: string) => open(`/accounting/matching?bill=${invoiceId}`, `Pencocokan ${label}`, 'mdi-compare-horizontal', 'matching', `bill=${invoiceId}`),
  };
}
