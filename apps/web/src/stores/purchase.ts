import { defineStore } from 'pinia';
import { ref } from 'vue';
import { purchaseApiService, type PurchaseQueryParams } from '@/features/purchase/api/purchase.service';
import type {
  PurchaseOrderListItemDto,
  PurchaseOrderDetailDto,
  PurchaseOverviewKpiDto,
  VendorProductPriceDto,
  PriceComparisonGroupDto,
  CreatePurchaseOrderPayload,
  UpdatePurchaseOrderPayload,
  ConfirmPurchaseOrderPayload,
  CreateVendorProductPricePayload,
  CreateAlternativeRfqPayload,
} from '@nusa-erp/core-manifest';

export const usePurchaseStore = defineStore('purchase', () => {
  // Orders & RFQs state
  const orders = ref<PurchaseOrderListItemDto[]>([]);
  const ordersMeta = ref({ total: 0, page: 1, limit: 20, totalPages: 1 });

  // Current active detail document
  const currentOrder = ref<PurchaseOrderDetailDto | null>(null);

  // Overview KPIs
  const kpis = ref<PurchaseOverviewKpiDto | null>(null);

  // Vendor pricelists
  const pricelists = ref<VendorProductPriceDto[]>([]);

  // Price comparison matrix
  const currentComparison = ref<PriceComparisonGroupDto | null>(null);

  // Loading & error
  const isLoading = ref(false);
  const error = ref<string | null>(null);

  // -------------------------------------------------------------
  // ACTIONS
  // -------------------------------------------------------------

  async function fetchKpis() {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await purchaseApiService.getKpis();
      kpis.value = res;
      return res;
    } catch (err: any) {
      error.value = err.message || 'The purchase overview could not be loaded.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function fetchOrders(params?: PurchaseQueryParams) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await purchaseApiService.getOrders(params);
      orders.value = res.items;
      ordersMeta.value = {
        total: res.total,
        page: res.page ?? params?.page ?? 1,
        limit: res.limit ?? params?.limit ?? 20,
        totalPages: res.totalPages ?? Math.max(1, Math.ceil(res.total / (params?.limit ?? 20))),
      };
      return res;
    } catch (err: any) {
      error.value = err.message || 'The purchase orders could not be loaded.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function fetchOrderById(id: string) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await purchaseApiService.getOrderById(id);
      currentOrder.value = res;
      return res;
    } catch (err: any) {
      error.value = err.message || 'The purchase order could not be loaded.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function createOrder(payload: CreatePurchaseOrderPayload) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await purchaseApiService.createOrder(payload);
      currentOrder.value = res;
      return res;
    } catch (err: any) {
      error.value = err.message || 'The purchase order could not be created.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function updateOrder(id: string, payload: UpdatePurchaseOrderPayload) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await purchaseApiService.updateOrder(id, payload);
      currentOrder.value = res;
      return res;
    } catch (err: any) {
      error.value = err.message || 'The purchase order could not be updated.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function deleteOrder(id: string) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await purchaseApiService.deleteOrder(id);
      orders.value = orders.value.filter((o) => o.id !== id);
      if (currentOrder.value && currentOrder.value.id === id) {
        currentOrder.value = null;
      }
      return res;
    } catch (err: any) {
      error.value = err.message || 'The purchase order could not be deleted.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function markAsSent(id: string) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await purchaseApiService.markAsSent(id);
      if (currentOrder.value && currentOrder.value.id === id) {
        currentOrder.value = res;
      }
      return res;
    } catch (err: any) {
      error.value = err.message || 'The RFQ could not be marked as sent.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function confirmOrder(id: string, payload?: ConfirmPurchaseOrderPayload) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await purchaseApiService.confirmOrder(id, payload);
      if (currentOrder.value && currentOrder.value.id === id) {
        currentOrder.value = res;
      }
      return res;
    } catch (err: any) {
      error.value = err.message || 'The purchase order could not be confirmed.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function approveOrder(id: string) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await purchaseApiService.approveOrder(id);
      if (currentOrder.value && currentOrder.value.id === id) {
        currentOrder.value = res;
      }
      return res;
    } catch (err: any) {
      error.value = err.message || 'The purchase order could not be approved.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function lockOrder(id: string) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await purchaseApiService.lockOrder(id);
      if (currentOrder.value && currentOrder.value.id === id) {
        currentOrder.value = res;
      }
      return res;
    } catch (err: any) {
      error.value = err.message || 'The purchase order could not be locked.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function unlockOrder(id: string) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await purchaseApiService.unlockOrder(id);
      if (currentOrder.value && currentOrder.value.id === id) {
        currentOrder.value = res;
      }
      return res;
    } catch (err: any) {
      error.value = err.message || 'The purchase order could not be unlocked.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function resetToDraft(id: string) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await purchaseApiService.resetToDraft(id);
      if (currentOrder.value && currentOrder.value.id === id) {
        currentOrder.value = res;
      }
      return res;
    } catch (err: any) {
      error.value = err.message || 'The document could not be reset to draft.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function duplicateOrder(id: string) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await purchaseApiService.duplicateOrder(id);
      return res;
    } catch (err: any) {
      error.value = err.message || 'The document could not be duplicated.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function cancelOrder(id: string, reason: string) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await purchaseApiService.cancelOrder(id, reason);
      if (currentOrder.value && currentOrder.value.id === id) {
        currentOrder.value = res;
      }
      return res;
    } catch (err: any) {
      error.value = err.message || 'The purchase order could not be cancelled.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function fetchPricelists(params?: { vendorId?: string; productId?: string }) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await purchaseApiService.getPricelists(params);
      pricelists.value = res;
      return res;
    } catch (err: any) {
      error.value = err.message || 'The vendor pricelists could not be loaded.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function createPricelist(payload: CreateVendorProductPricePayload) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await purchaseApiService.createPricelist(payload);
      pricelists.value.unshift(res);
      return res;
    } catch (err: any) {
      error.value = err.message || 'The vendor price could not be added.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function updatePricelist(id: string, payload: Partial<CreateVendorProductPricePayload>) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await purchaseApiService.updatePricelist(id, payload);
      const idx = pricelists.value.findIndex((p) => p.id === id);
      if (idx !== -1) pricelists.value[idx] = res;
      return res;
    } catch (err: any) {
      error.value = err.message || 'The vendor price could not be updated.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function deletePricelist(id: string) {
    isLoading.value = true;
    error.value = null;
    try {
      await purchaseApiService.deletePricelist(id);
      pricelists.value = pricelists.value.filter((p) => p.id !== id);
    } catch (err: any) {
      error.value = err.message || 'The vendor price could not be deleted.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function createAlternative(payload: CreateAlternativeRfqPayload) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await purchaseApiService.createAlternative(payload);
      return res;
    } catch (err: any) {
      error.value = err.message || 'The alternative RFQ could not be created.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  async function fetchPriceComparison(groupId: string) {
    isLoading.value = true;
    error.value = null;
    try {
      const res = await purchaseApiService.getPriceComparison(groupId);
      currentComparison.value = res;
      return res;
    } catch (err: any) {
      error.value = err.message || 'The price comparison could not be loaded.';
      throw err;
    } finally {
      isLoading.value = false;
    }
  }

  return {
    orders,
    ordersMeta,
    currentOrder,
    kpis,
    pricelists,
    currentComparison,
    isLoading,
    error,
    fetchKpis,
    fetchOrders,
    fetchOrderById,
    createOrder,
    updateOrder,
    deleteOrder,
    markAsSent,
    confirmOrder,
    approveOrder,
    lockOrder,
    unlockOrder,
    resetToDraft,
    duplicateOrder,
    cancelOrder,
    fetchPricelists,
    createPricelist,
    updatePricelist,
    deletePricelist,
    createAlternative,
    fetchPriceComparison,
  };
});
