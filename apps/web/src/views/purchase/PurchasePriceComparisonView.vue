<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { usePurchaseStore } from '@/stores/purchase';
import { useWorkspaceStore } from '@/stores/workspace';
import LoadingState from '@/components/common/LoadingState.vue';
import EmptyState from '@/components/common/EmptyState.vue';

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
  <div class="price-comparison pa-6">
    <!-- Header -->
    <div class="d-flex flex-wrap align-center justify-space-between mb-6 pb-4 border-b ga-4">
      <div class="d-flex align-center ga-3">
        <v-btn
          icon="mdi-arrow-left"
          variant="text"
          size="small"
          color="primary"
          title="Kembali ke Daftar RFQ"
          @click="navigateBack"
        />
        <div>
          <h1 class="text-h5 font-weight-bold deep-sage--text mb-0">
            Perbandingan Harga Penawaran Vendor (RFQ Alternatives)
          </h1>
          <p class="text-caption text-medium-emphasis mb-0">
            Analisis matriks perbandingan harga satuan, kuantitas, total, dan waktu pengiriman dari penawaran vendor alternatif
          </p>
        </div>
      </div>

      <div class="d-flex align-center ga-2">
        <!-- Group Selector if multiple available -->
        <v-select
          v-if="availableGroups.length > 1"
          v-model="selectedGroupId"
          :items="availableGroups"
          item-title="label"
          item-value="groupId"
          label="Pilih Set Alternatif"
          density="compact"
          variant="outlined"
          hide-details
          style="min-width: 280px;"
          @update:model-value="handleGroupChange"
        />

        <v-btn
          variant="outlined"
          color="primary"
          prepend-icon="mdi-refresh"
          class="text-none"
          :loading="purchaseStore.isLoading || isInitializing"
          @click="selectedGroupId ? purchaseStore.fetchPriceComparison(selectedGroupId) : loadData()"
        >
          Segarkan
        </v-btn>
      </div>
    </div>

    <!-- Loading State -->
    <LoadingState
      v-if="(purchaseStore.isLoading || isInitializing) && !comparison"
      message="Memuat matriks perbandingan harga..."
    />

    <!-- Comparison View when data exists -->
    <template v-else-if="comparison && comparison.items.length > 0">
      <!-- Summary Alert / Info -->
      <v-alert
        color="soft-sage"
        variant="flat"
        class="mb-6 rounded-lg border text-high-emphasis"
      >
        <div class="d-flex align-center ga-2 font-weight-medium">
          <v-icon color="primary">mdi-scale-balance</v-icon>
          <span>
            Membandingkan <strong>{{ comparison.totalRfqs }} penawaran alternatif</strong> untuk ID Grup:
            <code class="text-caption font-mono">{{ comparison.alternativeGroupId }}</code>
          </span>
        </div>
        <div class="text-caption text-medium-emphasis mt-1">
          Baris dengan lencana <strong>Harga Terendah</strong> ditandai secara otomatis berdasarkan total nilai efektif. Keputusan pemilihan vendor tetap mempertimbangkan reputasi, kesepakatan lead time, dan spesifikasi teknis.
        </div>
      </v-alert>

      <!-- Side-by-Side Comparison Table -->
      <v-card elevation="0" border rounded="lg" class="pa-4 comparison-card mb-6">
        <v-table density="comfortable" hover>
          <thead>
            <tr class="bg-soft-sage">
              <th class="font-weight-bold">Vendor / Dokumen</th>
              <th class="font-weight-bold">Item Produk</th>
              <th class="font-weight-bold text-right">Kuantitas</th>
              <th class="font-weight-bold text-right">Harga Satuan</th>
              <th class="font-weight-bold text-right">Diskon %</th>
              <th class="font-weight-bold text-right">Total Nilai</th>
              <th class="font-weight-bold text-center">Waktu Kirim</th>
              <th class="font-weight-bold text-center">Analisis</th>
              <th class="font-weight-bold text-center">Aksi</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="(item, idx) in comparison.items"
              :key="idx"
              :class="{ 'lowest-price-row': item.isLowestPrice }"
            >
              <!-- Vendor & Doc -->
              <td>
                <div class="font-weight-bold deep-sage--text">
                  {{ item.vendorName }}
                </div>
                <div class="text-caption text-medium-emphasis font-mono">
                  {{ item.documentNumber }}
                </div>
              </td>

              <!-- Product Info -->
              <td>
                <div class="font-weight-medium">
                  {{ item.productName }}
                </div>
                <div v-if="item.productSku" class="text-caption text-medium-emphasis font-mono">
                  SKU: {{ item.productSku }}
                </div>
              </td>

              <!-- Quantity & UOM -->
              <td class="text-right">
                <span class="font-weight-bold">{{ Number(item.quantity).toLocaleString('id-ID') }}</span>
                <span class="text-caption text-medium-emphasis ml-1">{{ item.uomName }}</span>
              </td>

              <!-- Unit Price -->
              <td class="text-right font-mono">
                {{ formatIdr(item.unitPrice) }}
              </td>

              <!-- Discount -->
              <td class="text-right font-mono">
                {{ Number(item.discountPercent) > 0 ? `${item.discountPercent}%` : '—' }}
              </td>

              <!-- Total Amount -->
              <td class="text-right font-mono font-weight-bold" :class="{ 'text-success': item.isLowestPrice }">
                {{ formatIdr(item.totalAmount) }}
              </td>

              <!-- Lead Time -->
              <td class="text-center">
                <v-chip size="x-small" variant="tonal" color="primary">
                  {{ item.leadTimeDays ? `${item.leadTimeDays} Hari` : 'Reguler' }}
                </v-chip>
              </td>

              <!-- Lowest Price Flag -->
              <td class="text-center">
                <v-chip
                  v-if="item.isLowestPrice"
                  color="success"
                  size="small"
                  variant="flat"
                  prepend-icon="mdi-check-circle"
                  class="text-caption font-weight-medium"
                >
                  Harga Terendah
                </v-chip>
                <span v-else class="text-caption text-medium-emphasis">
                  Alternatif
                </span>
              </td>

              <!-- Action: View RFQ -->
              <td class="text-center">
                <v-btn
                  size="small"
                  variant="text"
                  color="primary"
                  class="text-none font-weight-medium"
                  prepend-icon="mdi-eye-outline"
                  @click="openRfq(item.rfqId, item.documentNumber)"
                >
                  Lihat RFQ
                </v-btn>
              </td>
            </tr>
          </tbody>
        </v-table>
      </v-card>
    </template>

    <!-- Empty State when no comparison data or groups exist -->
    <template v-else>
      <v-card elevation="0" border rounded="lg" class="pa-8 bg-surface">
        <EmptyState
          icon="mdi-scale-balance"
          title="Belum Ada Penawaran Alternatif (RFQ Alternatives)"
          description="Perbandingan harga aktif saat Anda membuat penawaran alternatif untuk membandingkan harga antar pemasok (vendor) pada pengadaan barang yang sama."
          action-label="Buka Daftar Dokumen RFQ"
          action-icon="mdi-file-document-edit-outline"
          @action="router.push('/purchase/rfqs')"
        />

        <v-divider class="my-6" />

        <!-- Guided Steps -->
        <div class="guided-section max-w-700 mx-auto">
          <h3 class="text-subtitle-1 font-weight-bold deep-sage--text mb-3 text-center">
            Cara Menggunakan Perbandingan Harga Penawaran:
          </h3>
          <v-row class="ga-y-3">
            <v-col cols="12" md="4">
              <div class="step-card pa-4 rounded-lg border h-100">
                <div class="step-badge mb-2">1</div>
                <div class="font-weight-bold text-body-2 mb-1">Buka Dokumen RFQ</div>
                <div class="text-caption text-medium-emphasis">
                  Pilih salah satu RFQ di menu <strong>Permintaan Penawaran</strong> yang ingin dicarikan perbandingan harga vendor lain.
                </div>
              </div>
            </v-col>
            <v-col cols="12" md="4">
              <div class="step-card pa-4 rounded-lg border h-100">
                <div class="step-badge mb-2">2</div>
                <div class="font-weight-bold text-body-2 mb-1">Klik Buat Alternatif</div>
                <div class="text-caption text-medium-emphasis">
                  Di halaman detail RFQ, klik tombol <strong>"Buat Alternatif"</strong> dan pilih vendor pembanding untuk mengkloning item pengadaan.
                </div>
              </div>
            </v-col>
            <v-col cols="12" md="4">
              <div class="step-card pa-4 rounded-lg border h-100">
                <div class="step-badge mb-2">3</div>
                <div class="font-weight-bold text-body-2 mb-1">Bandingkan Matriks</div>
                <div class="text-caption text-medium-emphasis">
                  Buka tombol <strong>"Bandingkan Penawaran"</strong> untuk melihat analisis harga terendah, estimasi lead time, dan efisiensi belanja.
                </div>
              </div>
            </v-col>
          </v-row>
        </div>
      </v-card>
    </template>
  </div>
</template>

<style scoped>
.price-comparison {
  background-color: var(--color-background-primary, #fafaf6);
  min-height: 100%;
}

.comparison-card {
  background-color: #ffffff;
}

.deep-sage--text {
  color: #344c40;
}

.bg-soft-sage {
  background-color: #eaf3eb !important;
}

.lowest-price-row {
  background-color: #f4faf6 !important;
}

.step-card {
  background-color: #fafaf6;
  border-color: #e2e8f0 !important;
}

.step-badge {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background-color: #79a88b;
  color: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 700;
  font-size: 12px;
}

.max-w-700 {
  max-width: 700px;
}
</style>
