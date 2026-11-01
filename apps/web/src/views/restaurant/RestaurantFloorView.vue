<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type { PosRegisterDto, RestaurantTableDto } from '@nusa-erp/core-manifest';
import EmptyState from '@/components/common/EmptyState.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { useAuthStore } from '@/stores/auth';
import { restaurantApi } from '@/features/restaurant/restaurant.service';
import { posApi } from '@/features/pos/api/pos.service';

const auth = useAuthStore();
const open = useTabNavigation('restaurant');
const tables = ref<RestaurantTableDto[]>([]);
const registers = ref<PosRegisterDto[]>([]);
const registerId = ref<string | null>(null);
const loading = ref(true);
const error = ref<string | null>(null);
const busy = ref<string | null>(null);

async function load() {
  try {
    tables.value = await restaurantApi.getTables();
    error.value = null;
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The tables could not be loaded';
  } finally {
    loading.value = false;
  }
}
let timer: ReturnType<typeof setInterval> | null = null;
onMounted(async () => {
  registers.value = (await posApi.getRegisters().catch(() => [])).filter((r) => r.isActive);
  registerId.value = registers.value[0]?.id ?? null;
  await load();
  // Occupancy changes from other devices are picked up by polling (no websocket infrastructure)
  timer = setInterval(load, 15000);
});
onBeforeUnmount(() => timer && clearInterval(timer));

const areas = computed(() => {
  const map = new Map<string, { name: string; tables: RestaurantTableDto[] }>();
  for (const t of tables.value.filter((x) => x.isActive)) {
    if (!map.has(t.areaId)) map.set(t.areaId, { name: t.areaName, tables: [] });
    map.get(t.areaId)!.tables.push(t);
  }
  return Array.from(map.values());
});

async function seat(t: RestaurantTableDto) {
  if (t.activeOrder) return openOrder(t.activeOrder.id, t.activeOrder.orderNumber);
  if (!auth.hasPermission('restaurant.orders.manage')) return;
  if (!registerId.value) {
    error.value = 'Choose a register for the new order';
    return;
  }
  busy.value = t.id;
  error.value = null;
  try {
    const o = await restaurantApi.createOrder({ type: 'DINE_IN', registerId: registerId.value, tableId: t.id, guestCount: Math.min(2, t.capacity) });
    openOrder(o.id, o.orderNumber);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The table could not be opened';
    await load();
  } finally {
    busy.value = null;
  }
}

async function takeaway() {
  if (!registerId.value) return;
  try {
    const o = await restaurantApi.createOrder({ type: 'TAKEAWAY', registerId: registerId.value });
    openOrder(o.id, o.orderNumber);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The order could not be created';
  }
}

const openOrder = (id: string, number: string) => open(`/restaurant/orders/${id}`, number, 'mdi-receipt-text-outline', 'order', id);
const minutes = (iso: string) => Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Tables" subtitle="Click a free table to open an order, or an occupied table to continue it. Refreshed automatically every 15 seconds.">
      <template #actions>
        <v-select v-model="registerId" :items="registers.map((r) => ({ value: r.id, title: r.name }))" label="Register" density="compact" variant="outlined" hide-details class="register-select" />
        <v-btn v-if="auth.hasPermission('restaurant.orders.manage')" color="primary" elevation="0" class="text-none" prepend-icon="mdi-shopping-outline" :disabled="!registerId" @click="takeaway">Takeaway</v-btn>
      </template>
    </PageHeader>
    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = null">{{ error }}</v-alert>
    <v-alert v-if="!loading && registers.length === 0" type="info" variant="tonal" density="compact" class="mb-4">Restaurant orders are paid through a POS register. Create a register in Point of Sale → Configuration.</v-alert>
    <LoadingState v-if="loading" :rows="3" :columns="4" />
    <EmptyState v-else-if="areas.length === 0" icon="mdi-table-furniture" title="No tables yet" description="Add areas and tables in Restaurant → Configuration." />
    <section v-for="a in areas" :key="a.name" class="mb-6" :aria-label="a.name">
      <h2 class="wp-section-title">{{ a.name }}</h2>
      <div class="floor">
        <button
          v-for="t in a.tables"
          :key="t.id"
          type="button"
          class="table"
          :class="{ busy: t.activeOrder }"
          :disabled="busy === t.id || (!t.activeOrder && !auth.hasPermission('restaurant.orders.manage'))"
          :aria-label="`Table ${t.name}, ${t.activeOrder ? 'occupied' : 'free'}`"
          @click="seat(t)"
        >
          <span class="t-name">{{ t.name }}</span>
          <span class="t-cap">{{ t.capacity }} seats</span>
          <span v-if="t.activeOrder" class="t-state">{{ t.activeOrder.orderNumber }}, {{ t.activeOrder.guestCount }} guests, {{ minutes(t.activeOrder.openedAt) }} min</span>
          <span v-else class="t-state free">Free</span>
        </button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.register-select {
  min-width: 200px;
}

.floor {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 10px;
}

.table {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  min-height: 96px;
  padding: 12px;
  text-align: left;
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  cursor: pointer;
}

.table:hover:not(:disabled) {
  border-color: var(--erp-primary);
}

.table:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 1px;
}

.table.busy {
  background-color: var(--erp-primary-soft);
  border-color: var(--erp-primary);
}

.table:disabled {
  cursor: default;
}

.t-name {
  font-size: 18px;
  font-weight: 700;
}

.t-cap {
  font-size: 12px;
  color: var(--erp-text-secondary);
}

.t-state {
  margin-top: auto;
  font-size: 12px;
  font-weight: 600;
  color: var(--erp-primary-active);
}

.t-state.free {
  color: var(--erp-text-muted);
  font-weight: 400;
}
</style>
