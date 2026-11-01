import { useRouter } from 'vue-router';
import type { InvoiceDocumentType } from '@nusa-erp/core-manifest';
import { useWorkspaceStore } from '@/stores/workspace';
import { DOCUMENT_META } from '../invoicing.meta';

/** Opens invoicing records inside the active workspace tab (drill, breadcrumb). */
export function useInvoicingNavigation() {
  const router = useRouter();
  const workspace = useWorkspaceStore();

  function open(path: string, title: string, icon: string, viewId: string, recordId?: string) {
    workspace.openTab({ moduleId: 'invoicing', viewId, recordId, title, icon, path, closable: true });
    router.push(path);
  }

  return {
    open,
    openInvoice: (inv: { id: string; documentNumber: string | null; documentType: InvoiceDocumentType }) =>
      open(`/invoicing/invoices/${inv.id}`, inv.documentNumber ?? 'Draft', DOCUMENT_META[inv.documentType].icon, 'invoice', inv.id),
    editInvoice: (inv: { id: string; documentNumber: string | null }) =>
      open(`/invoicing/invoices/${inv.id}/edit`, `Edit ${inv.documentNumber ?? 'draft'}`, 'mdi-pencil-outline', 'invoice-edit', inv.id),
    newInvoice: (type: 'CUSTOMER_INVOICE' | 'VENDOR_BILL') =>
      open(`/invoicing/invoices/new?type=${type}`, type === 'CUSTOMER_INVOICE' ? 'New invoice' : 'New vendor bill', 'mdi-plus-box-outline', `invoice-new-${type}`),
    openPayment: (p: { id: string; paymentNumber: string }) => open(`/invoicing/payments/${p.id}`, p.paymentNumber, 'mdi-cash-multiple', 'payment', p.id),
  };
}
