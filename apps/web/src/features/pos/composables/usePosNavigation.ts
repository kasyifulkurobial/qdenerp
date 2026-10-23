import { useRouter } from 'vue-router';
import { useWorkspaceStore } from '@/stores/workspace';

/** Opens POS records as workspace tabs (viewIds match the routes' meta.tab). The register screen is not a tab. */
export function usePosNavigation() {
  const router = useRouter();
  const workspace = useWorkspaceStore();

  function open(path: string, title: string, icon: string, viewId: string, recordId?: string) {
    workspace.openTab({ moduleId: 'pos', viewId, recordId, title, icon, path, closable: true });
    router.push(path);
  }

  return {
    open,
    openOrder: (o: { id: string; orderNumber: string | null }) => open(`/pos/orders/${o.id}`, o.orderNumber ?? 'Transaksi tertunda', 'mdi-receipt-text-outline', 'order', o.id),
    openRefund: (o: { id: string; orderNumber: string | null }) => open(`/pos/orders/${o.id}/refund`, `Retur ${o.orderNumber ?? ''}`, 'mdi-undo-variant', 'order-refund', o.id),
    openSession: (s: { id: string; sessionNumber: string }) => open(`/pos/sessions/${s.id}`, s.sessionNumber, 'mdi-account-clock-outline', 'session', s.id),
    openRegisterForm: (r?: { id: string; name: string }) =>
      r ? open(`/pos/registers/${r.id}/edit`, `Edit ${r.name}`, 'mdi-pencil-outline', 'register-edit', r.id) : open('/pos/registers/new', 'Kasir Baru', 'mdi-plus-box-outline', 'register-new'),
    /** The register screen runs in the focus layout, outside the workspace tabs. */
    enterRegister: (registerId: string) => router.push(`/pos/register/${registerId}`),
  };
}
