import { useRouter } from 'vue-router';
import type { StockOperationType } from '@nusa-erp/core-manifest';
import { useWorkspaceStore } from '@/stores/workspace';
import { OPERATION_TYPE_META } from '../inventory.meta';

/** Opens inventory records as workspace tabs (Phase 9 convention: records live in tabs, not dialogs). */
export function useInventoryNavigation() {
  const router = useRouter();
  const workspace = useWorkspaceStore();

  function open(path: string, title: string, icon: string, viewId: string, recordId?: string) {
    workspace.openTab({ moduleId: 'inventory', viewId, recordId, title, icon, path, closable: true });
    router.push(path);
  }

  return {
    open,
    openOperation: (op: { id: string; documentNumber: string; type: StockOperationType }) =>
      open(`/inventory/operations/${op.id}`, op.documentNumber, OPERATION_TYPE_META[op.type].icon, 'operation', op.id),
    newOperation: (type: StockOperationType) =>
      open(`/inventory/operations/new?type=${type}`, `New ${OPERATION_TYPE_META[type].singular.toLowerCase()}`, 'mdi-plus-box-outline', `operation-new-${type}`),
    editOperation: (op: { id: string; documentNumber: string }) =>
      open(`/inventory/operations/${op.id}/edit`, `Edit ${op.documentNumber}`, 'mdi-pencil-outline', 'operation-edit', op.id),
    openWarehouse: (w: { id: string; code: string }) => open(`/inventory/warehouses/${w.id}`, w.code, 'mdi-warehouse', 'warehouse', w.id),
  };
}
