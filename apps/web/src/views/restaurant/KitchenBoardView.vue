<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import type { KitchenTicketDto, KitchenTicketStatus } from '@nusa-erp/core-manifest';
import PageHeader from '@/components/common/PageHeader.vue';
import { useAuthStore } from '@/stores/auth';
import { restaurantApi } from '@/features/restaurant/restaurant.service';
import { NEXT_TICKET, TICKET_STATUS } from '@/features/restaurant/restaurant.meta';
import { formatQty } from '@/features/pos/pos.meta';

const POLL_MS = 10000;
const auth = useAuthStore();
const tickets = ref<KitchenTicketDto[]>([]);
const error = ref<string | null>(null);
const busy = ref<string | null>(null);
const lastSync = ref<Date | null>(null);
const canCook = computed(() => auth.hasPermission('restaurant.kitchen'));

async function load() {
  try {
    tickets.value = await restaurantApi.getKitchen();
    lastSync.value = new Date();
    error.value = null;
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The tickets could not be loaded';
  }
}
let timer: ReturnType<typeof setInterval> | null = null;
onMounted(() => {
  load();
  timer = setInterval(load, POLL_MS);
});
onBeforeUnmount(() => timer && clearInterval(timer));

const columns: Array<{ status: KitchenTicketStatus; label: string }> = [
  { status: 'QUEUED', label: 'Queued' },
  { status: 'PREPARING', label: 'Preparing' },
  { status: 'READY', label: 'Ready' },
  { status: 'SERVED', label: 'Served (last 2 hours)' },
];
const of = (s: KitchenTicketStatus) => tickets.value.filter((t) => t.status === s);
const waited = (t: KitchenTicketDto) => Math.max(0, Math.round((Date.now() - new Date(t.createdAt).getTime()) / 60000));

async function advance(t: KitchenTicketDto) {
  const next = NEXT_TICKET[t.status];
  if (!next) return;
  busy.value = t.id;
  try {
    const updated = await restaurantApi.setTicketStatus(t.id, t.version, next.status);
    tickets.value = tickets.value.map((x) => (x.id === t.id ? updated : x));
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The status could not be changed';
    await load();
  } finally {
    busy.value = null;
  }
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Kitchen" :subtitle="`Preparation queue, refreshed every ${POLL_MS / 1000} seconds${lastSync ? `, last at ${lastSync.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}` : ''}. The kitchen status does not affect payment or stock.`">
      <template #actions><v-btn variant="outlined" color="primary" class="text-none" prepend-icon="mdi-refresh" @click="load">Refresh</v-btn></template>
    </PageHeader>
    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = null">{{ error }}</v-alert>
    <div class="board">
      <section v-for="c in columns" :key="c.status" class="col" :aria-label="c.label">
        <header class="col-head"><span>{{ c.label }}</span><span class="wp-num">{{ of(c.status).length }}</span></header>
        <article v-for="t in of(c.status)" :key="t.id" class="ticket" :class="{ late: c.status !== 'SERVED' && waited(t) >= 20 }">
          <div class="t-head">
            <span class="t-table">{{ t.orderType === 'DINE_IN' ? `Table ${t.tableName}` : 'Takeaway' }}</span>
            <span class="wp-muted">{{ waited(t) }} min</span>
          </div>
          <div class="wp-muted">{{ t.ticketNumber }}, {{ t.orderNumber }}</div>
          <ul class="items">
            <li v-for="(l, i) in t.lines" :key="i"><strong>{{ formatQty(l.quantity) }}×</strong> {{ l.productName }}<span v-if="l.note" class="note"> — {{ l.note }}</span></li>
          </ul>
          <v-btn v-if="canCook && NEXT_TICKET[t.status]" block size="small" color="primary" :variant="t.status === 'READY' ? 'outlined' : 'flat'" class="text-none" :loading="busy === t.id" @click="advance(t)">
            {{ NEXT_TICKET[t.status]!.label }}
          </v-btn>
          <span v-else class="state" :style="{ color: TICKET_STATUS[t.status].color }">{{ TICKET_STATUS[t.status].label }}</span>
        </article>
        <p v-if="of(c.status).length === 0" class="empty">No tickets</p>
      </section>
    </div>
  </div>
</template>

<style scoped>
.board {
  display: grid;
  grid-template-columns: repeat(4, minmax(220px, 1fr));
  gap: 12px;
  overflow-x: auto;
}

.col {
  background-color: var(--erp-background);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
  padding: 10px;
  min-height: 300px;
}

.col-head {
  display: flex;
  justify-content: space-between;
  font-weight: 700;
  font-size: 13px;
  padding: 2px 4px 10px;
}

.ticket {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  padding: 10px 12px;
  margin-bottom: 8px;
}

.ticket.late {
  border-color: var(--erp-status-warning);
}

.t-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
}

.t-table {
  font-size: 16px;
  font-weight: 700;
}

.items {
  margin: 8px 0;
  padding-left: 16px;
  font-size: 14px;
}

.note {
  color: var(--erp-status-warning);
  font-weight: 600;
}

.state {
  font-size: 12px;
  font-weight: 600;
}

.empty {
  font-size: 12px;
  color: var(--erp-text-muted);
  text-align: center;
  margin-top: 16px;
}
</style>
