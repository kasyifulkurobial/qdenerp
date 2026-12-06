import type { Ref } from 'vue';
import type { PaginatedSalesOrdersResponse, SalesOrderListItemDto } from '@nusa-erp/core-manifest';
import { useRelatedButtons } from '@/composables/useRelatedButtons';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { salesApiService } from '../api/sales.service';

/**
 * Quotations and Sales Orders of a CRM opportunity. Each button appears once the opportunity has such a document;
 * one document opens its form, several open the filtered list. Both stay inside the current tab (and app).
 */
export function useOpportunitySalesButtons(opportunityId: Ref<string | undefined>, refreshKey?: Ref<unknown>) {
  const open = useTabNavigation('sales');
  const openOrder = (o: SalesOrderListItemDto) => open(`/sales/orders/${o.id}`, o.documentNumber, 'mdi-file-document-outline', 'order-detail', o.id);
  const button = (id: string, kind: 'quotations' | 'orders', res: PaginatedSalesOrdersResponse | undefined) => ({
    id: `opp-${kind}-${id}`,
    icon: kind === 'quotations' ? 'mdi-file-document-edit-outline' : 'mdi-file-document-check-outline',
    label: kind === 'quotations' ? 'Quotations' : 'Orders',
    count: res ? res.meta.total : null,
    onClick: () => {
      if (res?.meta.total === 1) return openOrder(res.data[0]!);
      const path = kind === 'quotations' ? `/crm/quotations?opportunityId=${id}` : `/sales/orders?opportunityId=${id}`;
      open(path, kind === 'quotations' ? 'Quotations' : 'Sales Orders', 'mdi-file-document-outline', kind === 'quotations' ? 'crm-quotations' : kind, `opportunityId=${id}`);
    },
  });

  return useRelatedButtons(
    'sales',
    'sales.read',
    opportunityId,
    async (id) => {
      const [quotations, orders] = await Promise.all([
        salesApiService.getQuotations({ opportunityId: id, limit: 1 }),
        salesApiService.getOrders({ opportunityId: id, status: 'CONFIRMED', limit: 1 }),
      ]);
      return { quotations, orders };
    },
    (d, id) => [button(id, 'quotations', d?.quotations), button(id, 'orders', d?.orders)],
    refreshKey,
  );
}
