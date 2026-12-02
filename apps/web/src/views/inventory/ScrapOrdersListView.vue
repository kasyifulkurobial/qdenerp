<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { ScrapOrderDto, ScrapStatus, LotSerialDto, ProductStockSummaryDto } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import { inventoryApi } from '@/features/inventory/api/inventory.service';
import { useRequest } from '@/composables/useRequest';
import { useInventoryLookups } from '@/features/inventory/composables/useInventoryLookups';
import { useMasterDataNavigation } from '@/composables/useMasterDataNavigation';
import { formatQty } from '@/features/inventory/inventory.meta';

const route = useRoute();
const { openProduct } = useMasterDataNavigation();
const lookups = useInventoryLookups();

const q = (key: string) => (route.query[key] as string) || null;
const search = ref('');
const statusFilter = ref<ScrapStatus | 'ALL'>('ALL');
const productId = ref<string | null>(q('productId'));
const locationId = ref<string | null>(q('locationId'));
const page = ref(1);
const limit = ref(25);

// New Scrap Dialog
const isNewModalOpen = ref(false);
const modalLoading = ref(false);
const modalError = ref<string | null>(null);

const form = ref({
  productId: '',
  lotId: null as string | null,
  sourceLocationId: '',
  quantity: 1,
  uomId: '',
  reason: 'Barang Rusak Saat Pengiriman',
  origin: '',
  autoValidate: true,
});

// Available lots for selected product
const availableLots = ref<LotSerialDto[]>([]);
const lotsLoading = ref(false);
const selectedProductStock = ref<ProductStockSummaryDto | null>(null);

// Detail Modal
const isDetailOpen = ref(false);
const detailOrder = ref<ScrapOrderDto | null>(null);

// Action Confirm Dialogs
const isValidateConfirmOpen = ref(false);
const isValidating = ref(false);
const orderToValidate = ref<ScrapOrderDto | null>(null);

const isCancelConfirmOpen = ref(false);
const isCancelling = ref(false);
const orderToCancel = ref<ScrapOrderDto | null>(null);

const list = useRequest(() =>
  inventoryApi.getScraps({
    search: search.value.trim() || undefined,
    status: statusFilter.value === 'ALL' ? undefined : statusFilter.value,
    productId: productId.value ?? undefined,
    locationId: locationId.value ?? undefined,
    page: page.value,
    limit: limit.value,
  }),
);

const items = computed(() => list.data.value?.items ?? []);
const total = computed(() => list.data.value?.total ?? 0);

// Status summary counters
const statusCounts = computed(() => {
  const all = items.value;
  return {
    total: total.value,
    validated: all.filter((s) => s.status === 'VALIDATED').length,
    draft: all.filter((s) => s.status === 'DRAFT').length,
  };
});

const selectedProduct = computed(() =>
  lookups.products.value.find((p) => p.id === form.value.productId),
);

const isTracked = computed(() =>
  selectedProduct.value && selectedProduct.value.productType === 'GOODS',
);

const columns: DataTableColumn[] = [
  { key: 'scrapNumber', label: 'Nomor Scrap', sortable: true },
  { key: 'productName', label: 'Produk', sortable: true },
  { key: 'quantity', label: 'Jumlah Discard', align: 'right' },
  { key: 'lotNumber', label: 'Lot / Serial' },
  { key: 'sourceLocationName', label: 'Lokasi Asal' },
  { key: 'totalCost', label: 'Total Biaya', align: 'right' },
  { key: 'status', label: 'Status', align: 'center' },
  { key: 'createdAt', label: 'Tanggal', align: 'right' },
  { key: 'actions', label: '', align: 'right', width: '120px' },
];

function statusColor(status: ScrapStatus): string {
  switch (status) {
    case 'VALIDATED':
      return 'success';
    case 'DRAFT':
      return 'amber-darken-2';
    case 'CANCELLED':
      return 'grey';
  }
}

function statusLabel(status: ScrapStatus): string {
  switch (status) {
    case 'VALIDATED':
      return 'Divalidasi';
    case 'DRAFT':
      return 'Draft';
    case 'CANCELLED':
      return 'Dibatalkan';
  }
}

function formatCurrency(val: string | number | null | undefined): string {
  if (val === null || val === undefined) return 'Rp 0';
  const num = typeof val === 'string' ? parseFloat(val) : val;
  if (isNaN(num)) return 'Rp 0';
  return 'Rp ' + num.toLocaleString('id-ID', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

function formatDate(iso: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

async function onProductSelected(prodId: string) {
  form.value.lotId = null;
  availableLots.value = [];
  selectedProductStock.value = null;

  if (!prodId) return;

  const prod = lookups.products.value.find((p) => p.id === prodId);
  if (prod) {
    form.value.uomId = prod.baseUomId;
  }

  // Fetch lots if product has tracking
  lotsLoading.value = true;
  try {
    const [lotsRes, stockRes] = await Promise.all([
      inventoryApi.getLots({ productId: prodId, limit: 100 }),
      inventoryApi.getProductStockSummary(prodId).catch(() => null),
    ]);
    availableLots.value = lotsRes.items;
    selectedProductStock.value = stockRes;
  } catch (err) {
    console.error('Failed to load product lots/stock', err);
  } finally {
    lotsLoading.value = false;
  }
}

function openCreateDialog() {
  modalError.value = null;
  form.value = {
    productId: '',
    lotId: null,
    sourceLocationId: lookups.ownedLocations.value[0]?.id || '',
    quantity: 1,
    uomId: '',
    reason: 'Barang Rusak Saat Pengiriman',
    origin: '',
    autoValidate: true,
  };
  availableLots.value = [];
  selectedProductStock.value = null;
  isNewModalOpen.value = true;
}

async function submitCreate() {
  if (!form.value.productId) {
    modalError.value = 'Silakan pilih produk';
    return;
  }
  if (!form.value.sourceLocationId) {
    modalError.value = 'Silakan pilih lokasi asal';
    return;
  }
  if (!form.value.quantity || form.value.quantity <= 0) {
    modalError.value = 'Jumlah harus lebih besar dari 0';
    return;
  }

  modalLoading.value = true;
  modalError.value = null;

  try {
    await inventoryApi.createScrap({
      productId: form.value.productId,
      lotId: form.value.lotId || undefined,
      sourceLocationId: form.value.sourceLocationId,
      quantity: form.value.quantity,
      uomId: form.value.uomId || undefined,
      reason: form.value.reason?.trim() || undefined,
      origin: form.value.origin?.trim() || undefined,
      autoValidate: form.value.autoValidate,
    });
    isNewModalOpen.value = false;
    list.run();
  } catch (err: any) {
    modalError.value = err?.message || 'Gagal membuat scrap order';
  } finally {
    modalLoading.value = false;
  }
}

function openDetail(row: ScrapOrderDto) {
  detailOrder.value = row;
  isDetailOpen.value = true;
}

function promptValidate(row: ScrapOrderDto) {
  orderToValidate.value = row;
  isValidateConfirmOpen.value = true;
}

async function confirmValidate() {
  if (!orderToValidate.value) return;
  isValidating.value = true;
  try {
    await inventoryApi.validateScrap(orderToValidate.value.id);
    isValidateConfirmOpen.value = false;
    if (detailOrder.value && detailOrder.value.id === orderToValidate.value.id) {
      isDetailOpen.value = false;
    }
    list.run();
  } catch (err: any) {
    alert(err?.message || 'Gagal memvalidasi scrap order');
  } finally {
    isValidating.value = false;
  }
}

function promptCancel(row: ScrapOrderDto) {
  orderToCancel.value = row;
  isCancelConfirmOpen.value = true;
}

async function confirmCancel() {
  if (!orderToCancel.value) return;
  isCancelling.value = true;
  try {
    await inventoryApi.cancelScrap(orderToCancel.value.id);
    isCancelConfirmOpen.value = false;
    if (detailOrder.value && detailOrder.value.id === orderToCancel.value.id) {
      isDetailOpen.value = false;
    }
    list.run();
  } catch (err: any) {
    alert(err?.message || 'Gagal membatalkan scrap order');
  } finally {
    isCancelling.value = false;
  }
}

onMounted(() => {
  lookups.load();
  list.run();
});

watch([statusFilter, productId, locationId, page, limit], () => {
  list.run();
});

watch(search, () => {
  page.value = 1;
  list.run();
});
</script>

<template>
  <div class="scrap-orders-view pa-6">
    <PageHeader
      title="Pemusnahan & Scrap (Scrap Orders)"
      subtitle="Pencatatan barang rusak, cacat, expired, atau hilang dengan penghapusan aset inventaris otomatis."
    >
      <template #actions>
        <v-btn
          color="primary"
          prepend-icon="mdi-delete-alert"
          elevation="0"
          @click="openCreateDialog"
        >
          Buat Scrap Order
        </v-btn>
      </template>
    </PageHeader>

    <!-- Top Status Cards -->
    <v-row class="mb-4" dense>
      <v-col cols="12" sm="4">
        <v-card variant="outlined" class="pa-4 status-stat-card">
          <div class="text-caption text-medium-emphasis text-uppercase font-weight-medium">Total Dokumen Scrap</div>
          <div class="text-h5 font-weight-bold mt-1">{{ total }}</div>
          <div class="text-caption text-medium-emphasis mt-1">Seluruh riwayat pemusnahan barang</div>
        </v-card>
      </v-col>
      <v-col cols="12" sm="4">
        <v-card variant="outlined" class="pa-4 status-stat-card">
          <div class="text-caption text-success text-uppercase font-weight-medium">Sudah Divalidasi</div>
          <div class="text-h5 font-weight-bold text-success mt-1">{{ statusCounts.validated }}</div>
          <div class="text-caption text-medium-emphasis mt-1">Stok telah terpotong & jurnal tercatat</div>
        </v-card>
      </v-col>
      <v-col cols="12" sm="4">
        <v-card variant="outlined" class="pa-4 status-stat-card">
          <div class="text-caption text-amber-darken-3 text-uppercase font-weight-medium">Draft (Menunggu Validasi)</div>
          <div class="text-h5 font-weight-bold text-amber-darken-3 mt-1">{{ statusCounts.draft }}</div>
          <div class="text-caption text-medium-emphasis mt-1">Perlu konfirmasi petugas gudang</div>
        </v-card>
      </v-col>
    </v-row>

    <!-- Filters & Search Toolbar -->
    <v-card variant="outlined" class="mb-4 pa-4 bg-surface">
      <v-row dense align="center">
        <v-col cols="12" sm="4">
          <v-text-field
            v-model="search"
            prepend-inner-icon="mdi-magnify"
            placeholder="Cari nomor scrap, produk, lot, alasan..."
            density="compact"
            variant="outlined"
            hide-details
            clearable
          />
        </v-col>
        <v-col cols="12" sm="8" class="d-flex justify-sm-end align-center flex-wrap gap-2">
          <v-btn-toggle
            v-model="statusFilter"
            density="compact"
            color="primary"
            variant="outlined"
            mandatory
          >
            <v-btn value="ALL">Semua</v-btn>
            <v-btn value="DRAFT">Draft</v-btn>
            <v-btn value="VALIDATED">Divalidasi</v-btn>
            <v-btn value="CANCELLED">Dibatalkan</v-btn>
          </v-btn-toggle>

          <v-btn
            icon="mdi-refresh"
            variant="text"
            density="compact"
            :loading="list.loading.value"
            @click="list.run()"
          />
        </v-col>
      </v-row>
    </v-card>

    <!-- Master Data Table -->
    <v-card variant="outlined" class="table-card">
      <DataTable
        :columns="columns"
        :rows="items"
        :loading="list.loading.value"
        item-key="id"
      >
        <template #cell-scrapNumber="{ item }">
          <a
            href="javascript:void(0)"
            class="text-primary font-weight-medium text-decoration-none"
            @click="openDetail(item)"
          >
            {{ item.scrapNumber }}
          </a>
          <div v-if="item.origin" class="text-caption text-medium-emphasis">
            Ref: {{ item.origin }}
          </div>
        </template>

        <template #cell-productName="{ item }">
          <div class="d-flex align-center">
            <span class="font-weight-medium">{{ item.productName }}</span>
          </div>
          <div v-if="item.productSku" class="text-caption text-medium-emphasis">
            SKU: {{ item.productSku }}
          </div>
        </template>

        <template #cell-quantity="{ item }">
          <span class="font-weight-bold text-error">
            -{{ formatQty(item.quantity) }}
          </span>
          <span class="text-caption text-medium-emphasis ml-1">{{ item.uomSymbol }}</span>
        </template>

        <template #cell-lotNumber="{ item }">
          <v-chip
            v-if="item.lotNumber"
            size="x-small"
            variant="tonal"
            color="info"
            prepend-icon="mdi-barcode-scan"
          >
            {{ item.lotNumber }}
          </v-chip>
          <span v-else class="text-medium-emphasis text-caption">-</span>
        </template>

        <template #cell-sourceLocationName="{ item }">
          <div>{{ item.sourceLocationName }}</div>
          <div class="text-caption text-medium-emphasis font-mono">
            {{ item.sourceLocationCode }} → {{ item.scrapLocationCode }}
          </div>
        </template>

        <template #cell-totalCost="{ item }">
          <span class="font-weight-medium">{{ item.totalCost === null ? '—' : formatCurrency(item.totalCost) }}</span>
          <div v-if="item.unitCost !== null" class="text-caption text-medium-emphasis">@ {{ formatCurrency(item.unitCost) }}</div>
        </template>

        <template #cell-status="{ item }">
          <v-chip
            :color="statusColor(item.status)"
            size="small"
            variant="tonal"
            class="font-weight-medium"
          >
            {{ statusLabel(item.status) }}
          </v-chip>
        </template>

        <template #cell-createdAt="{ item }">
          <div class="text-body-2">{{ formatDate(item.createdAt) }}</div>
        </template>

        <template #cell-actions="{ item }">
          <div class="d-flex align-center justify-end">
            <v-btn
              v-if="item.status === 'DRAFT'"
              size="small"
              variant="text"
              color="success"
              icon="mdi-check-circle-outline"
              title="Validasi Scrap"
              @click="promptValidate(item)"
            />
            <v-btn
              v-if="item.status === 'DRAFT'"
              size="small"
              variant="text"
              color="error"
              icon="mdi-close-circle-outline"
              title="Batalkan"
              @click="promptCancel(item)"
            />
            <v-btn
              size="small"
              variant="text"
              icon="mdi-eye-outline"
              title="Lihat Detail"
              @click="openDetail(item)"
            />
          </div>
        </template>
      </DataTable>
    </v-card>

    <!-- Create Scrap Dialog -->
    <v-dialog v-model="isNewModalOpen" max-width="640px" persistent>
      <v-card class="pa-2">
        <v-card-title class="d-flex align-center justify-space-between pt-4 px-4">
          <div class="d-flex align-center">
            <v-icon icon="mdi-delete-alert" color="error" class="mr-2" />
            <span class="text-h6">Catat Pemusnahan Barang (Scrap)</span>
          </div>
          <v-btn icon="mdi-close" variant="text" density="compact" @click="isNewModalOpen = false" />
        </v-card-title>

        <v-card-text class="px-4 py-2">
          <v-alert
            v-if="modalError"
            type="error"
            variant="tonal"
            density="compact"
            class="mb-4"
            closable
            @click:close="modalError = null"
          >
            {{ modalError }}
          </v-alert>

          <v-row dense>
            <v-col cols="12">
              <v-autocomplete
                v-model="form.productId"
                :items="lookups.products.value"
                item-title="name"
                item-value="id"
                label="Produk yang Dibuang / Rusak *"
                variant="outlined"
                density="comfortable"
                placeholder="Ketik untuk mencari produk..."
                @update:model-value="onProductSelected"
              >
                <template #item="{ props, item }">
                  <v-list-item v-bind="props" :subtitle="item.raw.internalReference ? 'SKU: ' + item.raw.internalReference : undefined" />
                </template>
              </v-autocomplete>
            </v-col>

            <!-- On Hand Stock Hint -->
            <v-col v-if="selectedProductStock" cols="12" class="mb-2">
              <v-alert density="compact" variant="tonal" color="info" icon="mdi-information-outline">
                Stok saat ini di gudang:
                <strong>{{ formatQty(selectedProductStock.onHand) }} {{ selectedProductStock.baseUomSymbol }}</strong>
                (Tersedia: {{ formatQty(selectedProductStock.available) }})
              </v-alert>
            </v-col>

            <!-- Lot/Serial Selection (if tracked) -->
            <v-col v-if="availableLots.length > 0" cols="12">
              <v-autocomplete
                v-model="form.lotId"
                :items="availableLots"
                item-title="lotNumber"
                item-value="id"
                label="Nomor Lot / Serial *"
                variant="outlined"
                density="comfortable"
                :loading="lotsLoading"
                placeholder="Pilih nomor batch / serial..."
              >
                <template #item="{ props, item }">
                  <v-list-item
                    v-bind="props"
                    :subtitle="item.raw.expirationDate ? 'Kedaluwarsa: ' + formatDate(item.raw.expirationDate) : undefined"
                  />
                </template>
              </v-autocomplete>
            </v-col>

            <v-col cols="12" sm="6">
              <v-select
                v-model="form.sourceLocationId"
                :items="lookups.locationOptions.value"
                item-title="title"
                item-value="value"
                label="Lokasi Asal (Stok Diambil) *"
                variant="outlined"
                density="comfortable"
              />
            </v-col>

            <v-col cols="12" sm="6">
              <v-text-field
                v-model.number="form.quantity"
                label="Jumlah yang Dibuang *"
                type="number"
                min="0.0001"
                step="any"
                variant="outlined"
                density="comfortable"
                :suffix="selectedProduct?.baseUomSymbol || 'pcs'"
              />
            </v-col>

            <v-col cols="12">
              <v-select
                v-model="form.reason"
                :items="[
                  'Barang Rusak Saat Pengiriman',
                  'Kedaluwarsa (Expired)',
                  'Cacat Produksi / QC Reject',
                  'Hilang / Kerusakan Fisik',
                  'Sampel Uji Coba',
                  'Lainnya',
                ]"
                label="Alasan Pemusnahan (Reason) *"
                variant="outlined"
                density="comfortable"
              />
            </v-col>

            <v-col cols="12">
              <v-text-field
                v-model="form.origin"
                label="Referensi Dokumen Asal (Opsional)"
                placeholder="Contoh: Surat Jalan / Nomor Penerimaan"
                variant="outlined"
                density="comfortable"
              />
            </v-col>

            <v-col cols="12">
              <v-checkbox
                v-model="form.autoValidate"
                label="Langsung Validasi & Potong Stok Sekarang"
                color="primary"
                density="compact"
                hide-details
              />
              <div class="text-caption text-medium-emphasis ml-8">
                Jika dicentang, stok barang langsung berkurang dan akun kerugian inventaris otomatis dicatat.
              </div>
            </v-col>
          </v-row>
        </v-card-text>

        <v-card-actions class="px-4 pb-4">
          <v-spacer />
          <v-btn variant="text" :disabled="modalLoading" @click="isNewModalOpen = false">
            Batal
          </v-btn>
          <v-btn
            color="primary"
            variant="flat"
            :loading="modalLoading"
            @click="submitCreate"
          >
            {{ form.autoValidate ? 'Validasi & Potong Stok' : 'Simpan Draft' }}
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- Detail Order Modal -->
    <v-dialog v-model="isDetailOpen" max-width="600px">
      <v-card v-if="detailOrder" class="pa-2">
        <v-card-title class="d-flex align-center justify-space-between pt-4 px-4">
          <div>
            <div class="text-h6 font-weight-bold">{{ detailOrder.scrapNumber }}</div>
            <div class="text-caption text-medium-emphasis">Detail Scrap Order</div>
          </div>
          <v-chip :color="statusColor(detailOrder.status)" size="small" variant="tonal">
            {{ statusLabel(detailOrder.status) }}
          </v-chip>
        </v-card-title>

        <v-divider class="my-2" />

        <v-card-text class="px-4 py-2">
          <v-list density="compact" class="bg-transparent">
            <v-list-item>
              <template #title><span class="text-medium-emphasis">Produk</span></template>
              <template #subtitle>
                <span class="font-weight-bold text-high-emphasis">{{ detailOrder.productName }}</span>
                <span v-if="detailOrder.productSku" class="ml-1 text-caption">({{ detailOrder.productSku }})</span>
              </template>
            </v-list-item>

            <v-list-item v-if="detailOrder.lotNumber">
              <template #title><span class="text-medium-emphasis">Lot / Serial Number</span></template>
              <template #subtitle>
                <v-chip size="x-small" color="info" variant="tonal" class="mt-1">
                  {{ detailOrder.lotNumber }}
                </v-chip>
              </template>
            </v-list-item>

            <v-list-item>
              <template #title><span class="text-medium-emphasis">Jumlah yang Dibuang</span></template>
              <template #subtitle>
                <span class="font-weight-bold text-error">
                  {{ formatQty(detailOrder.quantity) }} {{ detailOrder.uomSymbol }}
                </span>
              </template>
            </v-list-item>

            <v-list-item>
              <template #title><span class="text-medium-emphasis">Nilai Kerugian (Cost Write-Off)</span></template>
              <template #subtitle>
                <span class="font-weight-bold text-high-emphasis">{{ detailOrder.totalCost === null ? '—' : formatCurrency(detailOrder.totalCost) }}</span>
                <span v-if="detailOrder.unitCost !== null" class="text-caption text-medium-emphasis ml-1">(@ {{ formatCurrency(detailOrder.unitCost) }})</span>
              </template>
            </v-list-item>

            <v-list-item>
              <template #title><span class="text-medium-emphasis">Perpindahan Lokasi</span></template>
              <template #subtitle>
                <span class="font-weight-medium">{{ detailOrder.sourceLocationName }}</span>
                <span class="text-medium-emphasis mx-1">→</span>
                <span class="font-weight-medium">{{ detailOrder.scrapLocationName }}</span>
              </template>
            </v-list-item>

            <v-list-item v-if="detailOrder.reason">
              <template #title><span class="text-medium-emphasis">Alasan Pemusnahan</span></template>
              <template #subtitle>{{ detailOrder.reason }}</template>
            </v-list-item>

            <v-list-item v-if="detailOrder.origin">
              <template #title><span class="text-medium-emphasis">Referensi Asal</span></template>
              <template #subtitle>{{ detailOrder.origin }}</template>
            </v-list-item>

            <v-list-item>
              <template #title><span class="text-medium-emphasis">Waktu Dibuat</span></template>
              <template #subtitle>{{ formatDate(detailOrder.createdAt) }}</template>
            </v-list-item>

            <v-list-item v-if="detailOrder.validatedAt">
              <template #title><span class="text-medium-emphasis">Waktu Divalidasi</span></template>
              <template #subtitle>{{ formatDate(detailOrder.validatedAt) }}</template>
            </v-list-item>
          </v-list>
        </v-card-text>

        <v-card-actions class="px-4 pb-4">
          <v-btn
            v-if="detailOrder.status === 'DRAFT'"
            color="error"
            variant="outlined"
            @click="promptCancel(detailOrder)"
          >
            Batalkan Scrap
          </v-btn>
          <v-spacer />
          <v-btn variant="text" @click="isDetailOpen = false">
            Tutup
          </v-btn>
          <v-btn
            v-if="detailOrder.status === 'DRAFT'"
            color="success"
            variant="flat"
            @click="promptValidate(detailOrder)"
          >
            Validasi Scrap
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- Validate Confirm -->
    <ConfirmDialog
      v-model="isValidateConfirmOpen"
      title="Validasi Pemusnahan Barang"
      :message="`Apakah Anda yakin ingin memvalidasi scrap order ${orderToValidate?.scrapNumber}? Stok barang sebanyak ${orderToValidate?.quantity} ${orderToValidate?.uomSymbol} akan langsung dipotong dari gudang.`"
      confirm-text="Validasi & Potong Stok"
      confirm-color="success"
      :loading="isValidating"
      @confirm="confirmValidate"
    />

    <!-- Cancel Confirm -->
    <ConfirmDialog
      v-model="isCancelConfirmOpen"
      title="Batalkan Scrap Order"
      :message="`Batalkan draft scrap order ${orderToCancel?.scrapNumber}? Dokumen yang dibatalkan tidak akan memotong stok gudang.`"
      confirm-text="Batalkan Scrap"
      confirm-color="error"
      :loading="isCancelling"
      @confirm="confirmCancel"
    />
  </div>
</template>

<style scoped>
.scrap-orders-view {
  max-width: 1400px;
  margin: 0 auto;
}

.status-stat-card {
  border-color: rgba(var(--v-border-color), 0.12);
  background: var(--erp-card-bg, #ffffff);
}

.table-card {
  border-color: rgba(var(--v-border-color), 0.12);
  background: var(--erp-card-bg, #ffffff);
}

.gap-2 {
  gap: 8px;
}
</style>

