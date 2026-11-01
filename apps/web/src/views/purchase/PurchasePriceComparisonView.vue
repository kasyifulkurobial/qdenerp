<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { usePurchaseStore } from '@/stores/purchase';
import { useTabNavigation } from '@/composables/useTabNavigation';
import LoadingState from '@/components/common/LoadingState.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import ToneChip from '@/components/common/ToneChip.vue';

const LOWEST = { label: 'Lowest price', color: 'var(--erp-status-success)', bg: 'var(--erp-status-success-bg)' };

const route = useRoute();
const router = useRouter();
const purchaseStore = usePurchaseStore();
const open = useTabNavigation('purchase');

const routeGroupId = computed(() => (route.params.groupId as string) || '');
const selectedGroupId = ref<string>('');

interface GroupOption {
  groupId: string;
  label: string;
  count: number;
}
const availableGroups = ref<GroupOption[]>([]);
const isInitializing = ref(false);

const comparison = computed(() => purchaseStore.currentComparison);

async function loadData() {
  isInitializing.value = true;
  try {
    // 1. Fetch orders to discover any alternative groups
    await purchaseStore.fetchOrders({ limit: 100 });
    const ordersWithAlt = purchaseStore.orders.filter((o) => Boolean(o.alternativeGroupId));

    const groupMap = new Map<string, typeof ordersWithAlt>();
    for (const ord of ordersWithAlt) {
      const gId = ord.alternativeGroupId!;
      if (!groupMap.has(gId)) {
        groupMap.set(gId, []);
      }
      groupMap.get(gId)!.push(ord);
    }

    const groups: GroupOption[] = [];
    for (const [gId, ords] of groupMap.entries()) {
      const vendorNames = Array.from(new Set(ords.map((o) => o.vendorName || 'Vendor'))).join(' vs ');
      const mainDoc = ords[0]?.documentNumber || 'RFQ';
      groups.push({
        groupId: gId,
        label: `${mainDoc} — ${vendorNames} (${ords.length} quotations)`,
        count: ords.length,
      });
    }
    availableGroups.value = groups;

    // 2. Determine which groupId to load
    if (routeGroupId.value) {
      selectedGroupId.value = routeGroupId.value;
    } else if (groups.length > 0) {
      selectedGroupId.value = groups[0]!.groupId;
    }

    if (selectedGroupId.value) {
      await purchaseStore.fetchPriceComparison(selectedGroupId.value);
    }
  } catch {
    // handled by store
  } finally {
    isInitializing.value = false;
  }
}

watch(
  () => route.params.groupId,
  (newId) => {
    if (newId && typeof newId === 'string' && newId !== selectedGroupId.value) {
      selectedGroupId.value = newId;
      purchaseStore.fetchPriceComparison(newId);
    }
  },
);

async function handleGroupChange(newGroupId: string) {
  selectedGroupId.value = newGroupId;
  if (newGroupId) {
    router.replace(`/purchase/comparison/${newGroupId}`);
    await purchaseStore.fetchPriceComparison(newGroupId);
  }
}

onMounted(() => {
  loadData();
});

function formatIdr(amount: string | number): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : Number(amount);
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(num);
}

function formatDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleDateString('en-GB', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function openRfq(rfqId: string, docNumber: string) {
  open(`/purchase/orders/${rfqId}`, docNumber, 'mdi-file-document-outline', 'order-detail', rfqId);
}

function navigateBack() {
  router.push('/purchase/rfqs');
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Compare Vendor Prices" subtitle="Prices, discounts, totals and lead times of alternative RFQs for the same goods.">
      <template #actions>
        <v-btn variant="text" color="primary" class="text-none" prepend-icon="mdi-arrow-left" @click="navigateBack">Requests for Quotation</v-btn>
        <v-btn
          variant="outlined"
          class="text-none"
          prepend-icon="mdi-refresh"
          :loading="purchaseStore.isLoading || isInitializing"
          @click="selectedGroupId ? purchaseStore.fetchPriceComparison(selectedGroupId) : loadData()"
        >
          Refresh
        </v-btn>
      </template>
    </PageHeader>

    <div v-if="availableGroups.length > 1" class="wp-toolbar mb-4">
      <v-select
        v-model="selectedGroupId"
        :items="availableGroups"
        item-title="label"
        item-value="groupId"
        label="Alternative group"
        density="compact"
        variant="outlined"
        hide-details
        class="wp-grow group-select"
        @update:model-value="handleGroupChange"
      />
    </div>

    <v-alert v-if="purchaseStore.error" type="error" variant="tonal" density="compact" class="mb-4">{{ purchaseStore.error }}</v-alert>

    <LoadingState v-if="(purchaseStore.isLoading || isInitializing) && !comparison" :rows="4" :columns="6" />

    <template v-else-if="comparison && comparison.items.length > 0">
      <p class="wp-hint mb-3">
        {{ comparison.totalRfqs }} RFQs compared. The lowest price label is based on the line total; lead time and specifications still need to be weighed.
      </p>

      <div class="wp-table-scroll">
        <table class="wp-table cmp-table">
          <thead>
            <tr>
              <th>Vendor and document</th>
              <th>Product</th>
              <th>Quantity</th>
              <th>Unit price</th>
              <th>Discount</th>
              <th>Total</th>
              <th>Lead time</th>
              <th>Result</th>
              <th><span class="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(item, idx) in comparison.items" :key="idx">
              <td>
                <div class="wp-strong">{{ item.vendorName }}</div>
                <div class="wp-muted">{{ item.documentNumber }}</div>
              </td>
              <td>
                <div>{{ item.productName }}</div>
                <div v-if="item.productSku" class="wp-muted">{{ item.productSku }}</div>
              </td>
              <td class="wp-num">{{ Number(item.quantity).toLocaleString('id-ID') }} <span class="wp-muted">{{ item.uomName }}</span></td>
              <td class="wp-num">{{ formatIdr(item.unitPrice) }}</td>
              <td class="wp-num">{{ Number(item.discountPercent) > 0 ? `${item.discountPercent}%` : '—' }}</td>
              <td class="wp-num wp-strong">{{ formatIdr(item.totalAmount) }}</td>
              <td class="wp-num">{{ item.leadTimeDays ? `${item.leadTimeDays} days` : '—' }}</td>
              <td>
                <ToneChip v-if="item.isLowestPrice" :tone="LOWEST" />
                <span v-else class="wp-muted">Alternative</span>
              </td>
              <td>
                <v-btn size="small" variant="text" color="primary" class="text-none" @click="openRfq(item.rfqId, item.documentNumber)">Open RFQ</v-btn>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>

    <section v-else class="wp-card">
      <EmptyState
        icon="mdi-scale-balance"
        title="No alternative RFQs yet"
        description="A comparison is available once an RFQ has an alternative for another vendor."
        action-label="Open Requests for Quotation"
        action-icon="mdi-file-document-edit-outline"
        @action="router.push('/purchase/rfqs')"
      />
      <ol class="steps">
        <li>Open the RFQ you want to compare from the Requests for Quotation list.</li>
        <li>Choose <strong>Create alternative</strong> and pick another vendor; the lines are copied to a new draft.</li>
        <li>Choose <strong>Compare alternatives</strong> on that RFQ to open this page.</li>
      </ol>
    </section>
  </div>
</template>

<style scoped>
.group-select {
  max-width: 520px;
}

.cmp-table {
  min-width: 960px;
}

.steps {
  max-width: 640px;
  margin: 0 auto;
  padding: 16px 0 4px 20px;
  border-top: 1px solid var(--erp-divider);
  font-size: 13px;
  line-height: 1.6;
  color: var(--erp-text-secondary);
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}
</style>
