import { defineStore } from 'pinia';
import { ref } from 'vue';
import { salesApiService, type SalesQueryParams } from '@/features/sales/api/sales.service';
import type {
  SalesOrderListItemDto,
  SalesOrderDetailDto,
  SalesDashboardMetricsDto,
  CreateSalesOrderInput,
  UpdateSalesOrderInput,
  CancelSalesOrderInput,
} from '@nusa-erp/core-manifest';

export const useSalesStore = defineStore('sales', () => {
  // Quotations state
  const quotations = ref<SalesOrderListItemDto[]>([]);
  const quotationsMeta = ref({ total: 0, page: 1, limit: 20, totalPages: 1 });

  // Orders state
  const orders = ref<SalesOrderListItemDto[]>([]);
  const ordersMeta = ref({ total: 0, page: 1, limit: 20, totalPages: 1 });

  // Active / current document detail
  const currentOrder = ref<SalesOrderDetailDto | null>(null);

  // Dashboard metrics state
  const dashboardMetrics = ref<SalesDashboardMetricsDto | null>(null);

  // Loading & error
  const isLoading = ref(false);
  const error = ref<string | null>(null);

  // -------------------------------------------------------------
  // ACTIONS
  // -------------------------------------------------------------

  async function fetchQuotations(params?: SalesQueryParams) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await salesApiService.getQuotations(params);
      quotations.value = res.data;
      quotationsMeta.value = res.meta;
      return res;
    } catch (err: any) {
      error.value = err.message || 'Quotations could not be loaded.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function fetchOrders(params?: SalesQueryParams) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await salesApiService.getOrders(params);
      orders.value = res.data;
      ordersMeta.value = res.meta;
      return res;
    } catch (err: any) {
      error.value = err.message || 'Sales orders could not be loaded.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function fetchOrderById(id: string) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await salesApiService.getOrderById(id);
      currentOrder.value = res;
      return res;
    } catch (err: any) {
      error.value = err.message || 'The sales document could not be loaded.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function createOrder(payload: CreateSalesOrderInput) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await salesApiService.createOrder(payload);
      currentOrder.value = res;
      return res;
    } catch (err: any) {
      error.value = err.message || 'The sales document could not be created.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function updateOrder(id: string, payload: UpdateSalesOrderInput) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await salesApiService.updateOrder(id, payload);
      if (currentOrder.value?.id === id) {
        currentOrder.value = res;
      }
      return res;
    } catch (err: any) {
      error.value = err.message || 'The sales document could not be updated.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function markAsSent(id: string) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await salesApiService.markAsSent(id);
      if (currentOrder.value?.id === id) {
        currentOrder.value = res;
      }
      // Update in lists if present
      const qItem = quotations.value.find((q) => q.id === id);
      if (qItem) {
        qItem.status = res.status;
      }
      return res;
    } catch (err: any) {
      error.value = err.message || 'The quotation could not be marked as sent.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function confirmOrder(id: string) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await salesApiService.confirmOrder(id);
      if (currentOrder.value?.id === id) {
        currentOrder.value = res;
      }
      // Update in quotations or orders
      const qItem = quotations.value.find((q) => q.id === id);
      if (qItem) {
        qItem.status = res.status;
        qItem.confirmedAt = res.confirmedAt;
      }
      return res;
    } catch (err: any) {
      error.value = err.message || 'The quotation could not be confirmed.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function cancelOrder(id: string, reason: string) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await salesApiService.cancelOrder(id, { reason });
      if (currentOrder.value?.id === id) {
        currentOrder.value = res;
      }
      const qItem = quotations.value.find((q) => q.id === id);
      if (qItem) {
        qItem.status = res.status;
        qItem.cancelledAt = res.cancelledAt;
        qItem.cancelReason = res.cancelReason;
      }
      const oItem = orders.value.find((o) => o.id === id);
      if (oItem) {
        oItem.status = res.status;
        oItem.cancelledAt = res.cancelledAt;
        oItem.cancelReason = res.cancelReason;
      }
      return res;
    } catch (err: any) {
      error.value = err.message || 'The sales document could not be cancelled.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function fetchDashboardMetrics() {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await salesApiService.getDashboard();
      dashboardMetrics.value = res;
      return res;
    } catch (err: any) {
      error.value = err.message || 'Sales figures could not be loaded.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  function clearCurrentOrder() {
    currentOrder.value = null;
  }

  return {
    quotations,
    quotationsMeta,
    orders,
    ordersMeta,
    currentOrder,
    dashboardMetrics,
    isLoading,
    error,
    fetchQuotations,
    fetchOrders,
    fetchOrderById,
    createOrder,
    updateOrder,
    markAsSent,
    confirmOrder,
    cancelOrder,
    fetchDashboardMetrics,
    clearCurrentOrder,
  };
});
