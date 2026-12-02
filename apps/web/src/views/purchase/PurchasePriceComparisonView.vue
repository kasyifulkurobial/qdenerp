<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { PriceComparisonItemDto } from '@nusa-erp/core-manifest';
import { usePurchaseStore } from '@/stores/purchase';
import { useAuthStore } from '@/stores/auth';
import { useTabNavigation } from '@/composables/useTabNavigation';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import ToneChip from '@/components/common/ToneChip.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';

const LOWEST = { label: 'Lowest price', color: 'var(--erp-status-success)', bg: 'var(--erp-status-success-bg)' };

const route = useRoute();
const router = useRouter();
const purchaseStore = usePurchaseStore();
const authStore = useAuthStore();
const open = useTabNavigation('purchase');

const routeGroupId = computed(() => (route.params.groupId as string) || '');
const selectedGroupId = ref<string>('');
const canConfirm = computed(() => authStore.hasPermission('purchase.confirm'));

interface GroupOption {
  groupId: string;
  label: string;
  count: number;
}
const availableGroups = ref<GroupOption[]>([]);
const isInitializing = ref(false);
const winnerToConfirm = ref<PriceComparisonItemDto | null>(null);
const isConfirmWinnerOpen = ref(false);

const comparison = computed(() => purchaseStore.currentComparison);

const columns: DataTableColumn[] = [
  { key: 'vendorName', label: 'Vendor and document' },
  { key: 'productName', label: 'Product' },
  { key: 'quantity', label: 'Quantity', width: '130px' },
  { key: 'unitPrice', label: 'Unit price', width: '150px' },
  { key: 'discountPercent', label: 'Discount', width: '100px' },
  { key: 'totalAmount', label: 'Total', width: '160px' },
  { key: 'leadTimeDays', label: 'Lead time', width: '110px' },
  { key: 'result', label: 'Result', width: '140px' },
];

async function loadData() {
  isInitializing.value = true;
  try {
    await purchaseStore.fetchOrders({ limit: 100 });
    const ordersWithAlt = purchaseStore.orders.filter((o) => Boolean(o.alternativeGroupId) && o.status !== 'CANCELLED');

    const groupMap = new Map<string, typeof ordersWithAlt>();
    for (const ord of ordersWithAlt) {
      const gId = ord.alternativeGroupId!;
      if (!groupMap.has(gId)) groupMap.set(gId, []);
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

function formatMoney(amount: string | number, currencyCode = 'IDR'): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : Number(amount);
  const curr = (currencyCode || 'IDR').toUpperCase();
  try {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: curr,
      maximumFractionDigits: curr === 'IDR' ? 0 : 2,
    }).format(num);
  } catch {
    return `${curr} ${num.toLocaleString('id-ID')}`;
  }
}

function openRfq(rfqId: string, docNumber: string) {
  open(`/purchase/orders/${rfqId}`, docNumber, 'mdi-file-document-outline', 'order-detail', rfqId);
}

function promptConfirmWinner(item: PriceComparisonItemDto) {
  winnerToConfirm.value = item;
  isConfirmWinnerOpen.value = true;
}

async function handleConfirmWinner() {
  if (!winnerToConfirm.value) return;
  const target = winnerToConfirm.value;
  try {
    await purchaseStore.confirmOrder(target.rfqId, { cancelAlternatives: true });
    isConfirmWinnerOpen.value = false;
    winnerToConfirm.value = null;
    openRfq(target.rfqId, target.documentNumber);
  } catch {
    isConfirmWinnerOpen.value = false;
  }
}

function isOpenRfq(item: PriceComparisonItemDto): boolean {
  return !item.status || item.status === 'DRAFT' || item.status === 'RFQ_SENT';
}

function navigateBack() {
  router.push('/purchase/rfqs');
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Compare Vendor Prices" subtitle="Untaxed unit prices, discounts, totals and lead times of active alternative RFQs for the same goods.">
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
        {{ comparison.totalRfqs }} active RFQ(s) compared (cancelled RFQs excluded). Lowest price is ranked by untaxed unit price; lead time and specifications still need to be weighed.
      </p>

      <DataTable
        :rows="comparison.items"
        :columns="columns"
        :loading="purchaseStore.isLoading"
        :total="comparison.items.length"
        hide-pagination
        :clickable-rows="false"
      >
        <template #cell:vendorName="{ item }">
          <div class="wp-strong">{{ item.vendorName }}</div>
          <div class="wp-muted">{{ item.documentNumber }}</div>
        </template>
        <template #cell:productName="{ item }">
          <div>{{ item.productName }}</div>
          <div v-if="item.productSku" class="wp-muted">{{ item.productSku }}</div>
        </template>
        <template #cell:quantity="{ item }">
          <span class="wp-num">{{ Number(item.quantity).toLocaleString('id-ID') }}</span>
          <span class="wp-muted ml-1">{{ item.uomName }}</span>
        </template>
        <template #cell:unitPrice="{ item }">
          <span class="wp-num">{{ formatMoney(item.untaxedUnitPrice ?? item.unitPrice, item.currencyCode) }}</span>
        </template>
        <template #cell:discountPercent="{ item }">
          <span class="wp-num">{{ Number(item.discountPercent) > 0 ? `${item.discountPercent}%` : '—' }}</span>
        </template>
        <template #cell:totalAmount="{ item }">
          <span class="wp-num wp-strong">{{ formatMoney(item.totalAmount, item.currencyCode) }}</span>
        </template>
        <template #cell:leadTimeDays="{ item }">
          <span class="wp-num">{{ item.leadTimeDays !== null && item.leadTimeDays !== undefined ? `${item.leadTimeDays} days` : '—' }}</span>
        </template>
        <template #cell:result="{ item }">
          <ToneChip v-if="item.isLowestPrice" :tone="LOWEST" />
          <span v-else class="wp-muted">Alternative</span>
        </template>
        <template #actions="{ item }">
          <v-btn size="small" variant="text" color="primary" class="text-none" @click="openRfq(item.rfqId, item.documentNumber)">Open</v-btn>
          <v-btn
            v-if="canConfirm && isOpenRfq(item)"
            size="small"
            variant="tonal"
            color="primary"
            class="text-none ml-1"
            @click="promptConfirmWinner(item)"
          >
            Choose
          </v-btn>
        </template>
      </DataTable>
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
        <li>Choose <strong>Alternatives</strong> on that RFQ to open this page.</li>
      </ol>
    </section>

    <ConfirmDialog
      v-model="isConfirmWinnerOpen"
      title="Confirm winning RFQ?"
      :message="winnerToConfirm ? `Confirm ${winnerToConfirm.documentNumber} (${winnerToConfirm.vendorName}) and cancel the other open alternative RFQs in this group?` : ''"
      confirm-text="Confirm winner"
      icon="mdi-check-decagram-outline"
      :loading="purchaseStore.isLoading"
      @confirm="handleConfirmWinner"
    />
  </div>
</template>

<style scoped>
.group-select {
  max-width: 520px;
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
</style>
