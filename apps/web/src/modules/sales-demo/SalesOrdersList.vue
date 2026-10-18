<script setup lang="ts">
import { ref, computed } from 'vue';
import { useWorkspaceStore } from '@/stores/workspace';
import { useRouter } from 'vue-router';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import NewOrderDialog from './NewOrderDialog.vue';

const workspaceStore = useWorkspaceStore();
const router = useRouter();

const searchQuery = ref('');
const statusFilter = ref<string>('all');
const showFilterMenu = ref(false);
const showNewOrderModal = ref(false);

interface OrderRecord {
  id: string;
  orderNo: string;
  customer: string;
  total: string;
  date: string;
  status: 'Confirmed' | 'Draft' | 'Pending' | 'Delivered' | 'Cancelled';
}

const orders = ref<OrderRecord[]>([
  {
    id: 'SO-001',
    orderNo: 'SO/2026/001',
    customer: 'PT Maju Bersama',
    total: 'Rp 14.500.000',
    date: '18 Okt 2026',
    status: 'Confirmed',
  },
  {
    id: 'SO-002',
    orderNo: 'SO/2026/002',
    customer: 'CV Sinar Abadi',
    total: 'Rp 8.200.000',
    date: '18 Okt 2026',
    status: 'Draft',
  },
]);

const filteredOrders = computed(() => {
  let list = orders.value;
  if (statusFilter.value !== 'all') {
    list = list.filter((o) => o.status.toLowerCase() === statusFilter.value.toLowerCase());
  }
  const q = searchQuery.value.trim().toLowerCase();
  if (!q) return list;
  return list.filter(
    (o) =>
      o.orderNo.toLowerCase().includes(q) ||
      o.customer.toLowerCase().includes(q) ||
      o.status.toLowerCase().includes(q),
  );
});

function openOrderDetail(order: OrderRecord) {
  workspaceStore.openTab({
    moduleId: 'sales',
    viewId: 'order-detail',
    recordId: order.id,
    title: order.id,
    icon: 'mdi-file-document-outline',
    path: `/sales/orders/${order.id}`,
  });
  router.push(`/sales/orders/${order.id}`);
}

function handleOrderCreated(newOrder: { orderNo: string; customer: string; total: string; status: string }) {
  const newId = `SO-00${orders.value.length + 1}`;
  orders.value.unshift({
    id: newId,
    orderNo: newOrder.orderNo,
    customer: newOrder.customer,
    total: newOrder.total,
    date: 'Hari ini',
    status: newOrder.status as any,
  });
}
</script>

<template>
  <div class="sales-orders-page pa-6">
    <!-- Page Header: Title + Action Button -->
    <div class="d-flex align-start justify-space-between mb-5">
      <div>
        <h2 class="page-title mb-1">Sales Orders</h2>
        <p class="page-subtitle mb-0">Manage customer orders</p>
      </div>

      <button
        type="button"
        class="btn-new-order d-inline-flex align-center ga-1"
        @click="showNewOrderModal = true"
      >
        <span>+ New Order</span>
      </button>
    </div>

    <!-- KPI Summary Cards Row (matching the image) -->
    <div class="kpi-grid mb-6">
      <div class="kpi-card pa-4">
        <span class="kpi-label d-block mb-2">Total Orders</span>
        <span class="kpi-value d-block">128</span>
      </div>

      <div class="kpi-card pa-4">
        <span class="kpi-label d-block mb-2">Pending</span>
        <span class="kpi-value d-block">24</span>
      </div>

      <div class="kpi-card pa-4">
        <span class="kpi-label d-block mb-2">Revenue</span>
        <span class="kpi-value d-block">Rp 84jt</span>
      </div>
    </div>

    <!-- Data Table / List Card (matching the image) -->
    <div class="orders-list-card">
      <!-- Search & Filter Bar -->
      <div class="search-filter-bar px-4 py-3 d-flex align-center justify-space-between">
        <div class="d-flex align-center flex-grow-1 mr-3">
          <v-icon icon="mdi-magnify" size="18" color="var(--erp-text-muted)" class="mr-2" />
          <input
            v-model="searchQuery"
            type="text"
            placeholder="Search orders..."
            class="table-search-input"
          />
        </div>

        <!-- Filter Funnel Menu -->
        <v-menu v-model="showFilterMenu" location="bottom end">
          <template #activator="{ props }">
            <button
              v-bind="props"
              type="button"
              class="filter-icon-btn"
              aria-label="Filter status pesanan"
              title="Filter status"
            >
              <v-icon icon="mdi-filter-variant" size="18" />
            </button>
          </template>
          <v-list density="compact" class="filter-dropdown pa-1" elevation="2">
            <v-list-subheader class="text-caption font-weight-bold text-muted px-2">
              FILTER STATUS
            </v-list-subheader>
            <v-list-item
              :active="statusFilter === 'all'"
              rounded="sm"
              title="Semua Status"
              @click="statusFilter = 'all'"
            />
            <v-list-item
              :active="statusFilter === 'confirmed'"
              rounded="sm"
              title="Confirmed"
              @click="statusFilter = 'confirmed'"
            />
            <v-list-item
              :active="statusFilter === 'draft'"
              rounded="sm"
              title="Draft"
              @click="statusFilter = 'draft'"
            />
            <v-list-item
              :active="statusFilter === 'pending'"
              rounded="sm"
              title="Pending"
              @click="statusFilter = 'pending'"
            />
          </v-list>
        </v-menu>
      </div>

      <div class="table-divider" />

      <!-- Orders List Items -->
      <div class="orders-rows-container">
        <div
          v-if="filteredOrders.length === 0"
          class="pa-8 text-center text-caption text-muted"
        >
          Tidak ada pesanan penjualan yang sesuai dengan pencarian "{{ searchQuery }}".
        </div>

        <div
          v-for="order in filteredOrders"
          :key="order.id"
          class="order-row px-4 py-3 d-flex align-center justify-space-between cursor-pointer"
          tabindex="0"
          role="button"
          @click="openOrderDetail(order)"
          @keydown.enter="openOrderDetail(order)"
        >
          <!-- Left: Order Code & Customer Name -->
          <div class="d-flex flex-column">
            <span class="order-code mb-1">{{ order.orderNo }}</span>
            <span class="order-customer">{{ order.customer }}</span>
          </div>

          <!-- Right: Status Chip -->
          <div class="d-flex align-center">
            <ErpStatusChip :status="order.status" />
          </div>
        </div>
      </div>

      <!-- Table Footer / Pagination (only when > 5 items) -->
      <div v-if="filteredOrders.length > 5" class="table-footer px-4 py-3 d-flex align-center justify-space-between text-caption text-muted">
        <span>Menampilkan 1–{{ filteredOrders.length }} dari 128 pesanan</span>
        <div class="d-flex align-center ga-2">
          <button type="button" class="pagination-btn" disabled>Sebelumnya</button>
          <span class="font-weight-medium text-primary">1</span>
          <button type="button" class="pagination-btn">Selanjutnya</button>
        </div>
      </div>
    </div>

    <!-- New Order Modal -->
    <NewOrderDialog
      v-model="showNewOrderModal"
      @created="handleOrderCreated"
    />
  </div>
</template>

<style scoped>
.sales-orders-page {
  max-width: 1200px;
  margin: 0 auto;
}

.page-title {
  font-size: 22px;
  font-weight: 700;
  color: var(--erp-text-primary);
  line-height: 1.2;
}

.page-subtitle {
  font-size: 13px;
  color: var(--erp-text-secondary);
}

.btn-new-order {
  height: 38px;
  padding: 0 16px;
  background-color: var(--erp-primary);
  border: none;
  border-radius: var(--erp-radius-md);
  color: #FFFFFF;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.15s ease;
}

.btn-new-order:hover {
  background-color: var(--erp-primary-hover);
}

.btn-new-order:focus-visible,
.filter-icon-btn:focus-visible,
.order-row:focus-visible,
.table-search-input:focus-visible,
.pagination-btn:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
}

.kpi-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 16px;
}

.kpi-card {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  box-shadow: var(--erp-shadow-sm);
}

.kpi-label {
  font-size: 12px;
  color: var(--erp-text-secondary);
  font-weight: 500;
}

.kpi-value {
  font-size: 24px;
  font-weight: 700;
  color: var(--erp-text-primary);
  line-height: 1.1;
}

.orders-list-card {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  box-shadow: var(--erp-shadow-sm);
  overflow: hidden;
  min-height: 220px;
}

.search-filter-bar {
  background-color: var(--erp-surface);
}

.table-search-input {
  width: 100%;
  border: none;
  outline: none;
  background: transparent;
  font-size: 13px;
  color: var(--erp-text-primary);
  font-family: inherit;
}

.table-search-input::placeholder {
  color: var(--erp-text-muted);
}

.filter-icon-btn {
  background: transparent;
  border: none;
  width: 28px;
  height: 28px;
  border-radius: var(--erp-radius-sm);
  color: var(--erp-text-primary);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background-color 0.15s ease;
}

.filter-icon-btn:hover {
  background-color: var(--erp-hover);
}

.table-divider {
  height: 1px;
  background-color: var(--erp-divider);
}

.order-row {
  transition: background-color 0.15s ease-in-out;
  border-bottom: 1px solid var(--erp-divider);
}

.order-row:last-child {
  border-bottom: none;
}

.order-row:hover {
  background-color: var(--erp-hover);
}

.order-code {
  font-size: 14px;
  font-weight: 700;
  color: var(--erp-text-primary);
}

.order-customer {
  font-size: 12px;
  color: var(--erp-text-secondary);
}

.table-footer {
  border-top: 1px solid var(--erp-divider);
  background-color: var(--erp-surface);
}

.pagination-btn {
  background: transparent;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-sm);
  padding: 3px 8px;
  font-size: 11px;
  color: var(--erp-text-secondary);
  cursor: pointer;
}

.pagination-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.pagination-btn:hover:not(:disabled) {
  background-color: var(--erp-hover);
  color: var(--erp-text-primary);
}

.filter-dropdown {
  background-color: var(--erp-surface) !important;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
}

@media (max-width: 600px) {
  .kpi-grid {
    grid-template-columns: 1fr;
  }
}
</style>
