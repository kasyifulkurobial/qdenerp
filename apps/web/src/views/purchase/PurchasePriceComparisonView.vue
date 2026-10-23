<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { usePurchaseStore } from '@/stores/purchase';
import { useWorkspaceStore } from '@/stores/workspace';
import LoadingState from '@/components/common/LoadingState.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import ToneChip from '@/components/common/ToneChip.vue';

const LOWEST = { label: 'Harga terendah', color: 'var(--erp-status-success)', bg: 'var(--erp-status-success-bg)' };

const route = useRoute();
const router = useRouter();
const purchaseStore = usePurchaseStore();
const workspaceStore = useWorkspaceStore();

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
        label: `${mainDoc} — ${vendorNames} (${ords.length} Penawaran)`,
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
  return new Date(dateStr).toLocaleDateString('id-ID', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function openRfq(rfqId: string, docNumber: string) {
  workspaceStore.openTab({
    moduleId: 'purchase',
    viewId: 'order-detail',
    recordId: rfqId,
    title: docNumber,
    icon: 'mdi-file-document-outline',
    path: `/purchase/orders/${rfqId}`,
    closable: true,
  });
  router.push(`/purchase/orders/${rfqId}`);
}

function navigateBack() {
  router.push('/purchase/rfqs');
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Perbandingan Harga RFQ" subtitle="Harga, diskon, total, dan waktu kirim dari RFQ alternatif untuk kebutuhan barang yang sama.">
      <template #actions>
        <v-btn variant="text" color="primary" class="text-none" prepend-icon="mdi-arrow-left" @click="navigateBack">Daftar RFQ</v-btn>
        <v-btn
          variant="outlined"
          class="text-none"
          prepend-icon="mdi-refresh"
          :loading="purchaseStore.isLoading || isInitializing"
          @click="selectedGroupId ? purchaseStore.fetchPriceComparison(selectedGroupId) : loadData()"
        >
          Segarkan
        </v-btn>
      </template>
    </PageHeader>

    <div v-if="availableGroups.length > 1" class="wp-toolbar mb-4">
      <v-select
        v-model="selectedGroupId"
        :items="availableGroups"
        item-title="label"
        item-value="groupId"
        label="Grup alternatif"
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
        {{ comparison.totalRfqs }} RFQ dibandingkan. Label harga terendah dihitung dari total nilai baris; waktu kirim dan spesifikasi tetap perlu dipertimbangkan.
      </p>

      <div class="wp-table-scroll">
        <table class="wp-table cmp-table">
          <thead>
            <tr>
              <th>Vendor dan dokumen</th>
              <th>Produk</th>
              <th>Kuantitas</th>
              <th>Harga satuan</th>
              <th>Diskon</th>
              <th>Total</th>
              <th>Waktu kirim</th>
              <th>Hasil</th>
              <th><span class="sr-only">Aksi</span></th>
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
              <td class="wp-num">{{ item.leadTimeDays ? `${item.leadTimeDays} hari` : '—' }}</td>
              <td>
                <ToneChip v-if="item.isLowestPrice" :tone="LOWEST" />
                <span v-else class="wp-muted">Alternatif</span>
              </td>
              <td>
                <v-btn size="small" variant="text" color="primary" class="text-none" @click="openRfq(item.rfqId, item.documentNumber)">Buka RFQ</v-btn>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>

    <section v-else class="wp-card">
      <EmptyState
        icon="mdi-scale-balance"
        title="Belum ada RFQ alternatif"
        description="Perbandingan tersedia setelah satu RFQ memiliki alternatif untuk vendor lain."
        action-label="Buka daftar RFQ"
        action-icon="mdi-file-document-edit-outline"
        @action="router.push('/purchase/rfqs')"
      />
      <ol class="steps">
        <li>Buka RFQ yang ingin dibandingkan dari daftar permintaan penawaran.</li>
        <li>Pilih <strong>Buat alternatif</strong> dan tentukan vendor pembanding; baris barang disalin ke draf baru.</li>
        <li>Pilih <strong>Bandingkan penawaran</strong> pada RFQ tersebut untuk membuka halaman ini.</li>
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
