<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { LinkedOperationRef, StockOperationDetailDto } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import RecordStatusBar, { type WorkflowStep } from '@/components/common/RecordStatusBar.vue';
import RecordSmartButtons, { type SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import { useOrderInvoiceButtons } from '@/features/invoicing/composables/useInvoicingSmartButtons';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';
import PageHeader from '@/components/common/PageHeader.vue';
import { inventoryApi } from '@/features/inventory/api/inventory.service';
import { useInventoryNavigation } from '@/features/inventory/composables/useInventoryNavigation';
import { ADJUSTMENT_REASON_LABELS, OPERATION_TYPE_META, formatDate, formatQty } from '@/features/inventory/inventory.meta';

const route = useRoute();
const auth = useAuthStore();
const workspace = useWorkspaceStore();
const nav = useInventoryNavigation();

const op = ref<StockOperationDetailDto | null>(null);
const loading = ref(true);
const loadError = ref<string | null>(null);
const actionError = ref<string | null>(null);
const busy = ref(false);
const done = ref<Record<string, number | null>>({});
const createBackorder = ref(true);
const validateOpen = ref(false);
const cancelOpen = ref(false);
const cancelReason = ref('');
const lastBackorder = ref<LinkedOperationRef | null>(null);

const meta = computed(() => (op.value ? OPERATION_TYPE_META[op.value.type] : null));
const isOpen = computed(() => op.value?.status === 'DRAFT' || op.value?.status === 'READY');
const isAdjustment = computed(() => op.value?.type === 'ADJUSTMENT');
const isOutgoing = computed(() => op.value?.type === 'DELIVERY' || op.value?.type === 'INTERNAL_TRANSFER');
const canEdit = computed(() => Boolean(meta.value && auth.hasPermission(meta.value.createPermission)));
const canValidate = computed(() => Boolean(meta.value && auth.hasPermission(meta.value.validatePermission)));
const canCancel = computed(() => auth.hasPermission('inventory.manage'));
const editableDone = computed(() => isOpen.value && !isAdjustment.value && canValidate.value);

const steps: WorkflowStep[] = [
  { key: 'DRAFT', label: 'Draf', icon: 'mdi-file-edit-outline' },
  { key: 'READY', label: 'Siap', icon: 'mdi-package-variant' },
  { key: 'DONE', label: 'Selesai', icon: 'mdi-check-decagram-outline' },
];

async function load() {
  loading.value = true;
  loadError.value = null;
  try {
    const res = await inventoryApi.getOperation(route.params.id as string);
    setOperation(res);
  } catch (err) {
    loadError.value = err instanceof Error ? err.message : 'Gagal memuat operasi stok';
  } finally {
    loading.value = false;
  }
}

function setOperation(res: StockOperationDetailDto) {
  op.value = res;
  done.value = Object.fromEntries(res.lines.map((l) => [l.id, Number(l.doneQuantity)]));
  workspace.updateTabTitle(`inventory:operation:${res.id}`, res.documentNumber);
}

watch(() => route.params.id, (id) => id && route.name === 'inventory-operation-detail' && load(), { immediate: true });

const remainingLines = computed(() =>
  (op.value?.lines ?? []).filter((l) => (done.value[l.id] ?? 0) < Number(l.plannedQuantity)).length,
);
const hasDone = computed(() => Object.values(done.value).some((v) => (v ?? 0) > 0));

function fillPlanned() {
  if (!op.value) return;
  done.value = Object.fromEntries(op.value.lines.map((l) => [l.id, Number(l.plannedQuantity)]));
}

function onDoneInput(lineId: string, raw: string) {
  const value = raw === '' ? null : Number(raw);
  done.value = { ...done.value, [lineId]: value === null || Number.isNaN(value) ? null : value };
}

async function run(action: () => Promise<StockOperationDetailDto>) {
  busy.value = true;
  actionError.value = null;
  try {
    setOperation(await action());
    return true;
  } catch (err) {
    actionError.value = err instanceof Error ? err.message : 'Aksi gagal diproses';
    return false;
  } finally {
    busy.value = false;
  }
}

const markReady = () => run(() => inventoryApi.markReady(op.value!.id, op.value!.version));
const unreserve = () => run(() => inventoryApi.unreserve(op.value!.id, op.value!.version));

async function validate() {
  const current = op.value!;
  const ok = await run(async () => {
    const res = await inventoryApi.validate(current.id, {
      version: current.version,
      lines: isAdjustment.value ? undefined : current.lines.map((l) => ({ lineId: l.id, doneQuantity: done.value[l.id] ?? 0 })),
      createBackorder: createBackorder.value,
    });
    lastBackorder.value = res.backorder;
    return res.operation;
  });
  if (ok) validateOpen.value = false;
}

async function cancelOperation() {
  const ok = await run(() => inventoryApi.cancel(op.value!.id, { version: op.value!.version, reason: cancelReason.value.trim() }));
  if (ok) {
    cancelOpen.value = false;
    cancelReason.value = '';
  }
}

const validateMessage = computed(() => {
  if (!op.value) return '';
  if (isAdjustment.value) {
    return 'Sistem akan membandingkan hasil hitung dengan stok saat ini di lokasi dan memposting selisihnya. Mutasi stok yang sudah diposting tidak dapat diubah.';
  }
  return remainingLines.value > 0
    ? `Sebagian kuantitas belum diproses pada ${remainingLines.value} baris. Hanya kuantitas yang diisi yang akan diposting ke stok.`
    : 'Seluruh kuantitas akan diposting ke stok. Mutasi stok yang sudah diposting tidak dapat diubah.';
});

// Receipt → vendor bills of the same purchase order (Invoicing; inert when not installed)
const bills = useOrderInvoiceButtons(
  'purchase',
  computed(() => (op.value?.type === 'RECEIPT' ? op.value.purchaseOrderId ?? undefined : undefined)),
  computed(() => op.value?.status),
);

const smartButtons = computed<SmartButtonItem[]>(() => {
  if (!op.value) return [];
  const items: SmartButtonItem[] = [];
  const posted = op.value.lines.filter((l) => l.postedBaseQuantity !== null).length;
  if (op.value.status === 'DONE') {
    items.push({
      id: `movements-${op.value.id}`,
      icon: 'mdi-history',
      label: 'Mutasi Stok',
      count: posted,
      to: { path: '/inventory/movements', query: { operationId: op.value.id } },
      module: 'inventory',
    });
  }
  if (op.value.salesOrderId) {
    items.push({
      id: `so-${op.value.salesOrderId}`,
      icon: 'mdi-cart-outline',
      label: 'Pesanan Penjualan',
      count: op.value.originDocumentNumber,
      to: `/sales/orders/${op.value.salesOrderId}`,
      module: 'sales',
      permission: 'sales.read',
    });
  }
  if (op.value.purchaseOrderId) {
    items.push({
      id: `po-${op.value.purchaseOrderId}`,
      icon: 'mdi-shopping-outline',
      label: 'Pesanan Pembelian',
      count: op.value.originDocumentNumber,
      to: `/purchase/orders/${op.value.purchaseOrderId}`,
      module: 'purchase',
      permission: 'purchase.read',
    });
  }
  if (op.value.backorderOf) {
    const ref = op.value.backorderOf;
    items.push({ id: `bo-of-${ref.id}`, icon: 'mdi-file-undo-outline', label: 'Dokumen Asal', count: ref.documentNumber, onClick: () => nav.openOperation(ref) });
  }
  if (op.value.backorders.length > 0) {
    const first = op.value.backorders[0]!;
    items.push({
      id: `bo-${op.value.id}`,
      icon: 'mdi-file-clock-outline',
      label: 'Backorder',
      count: op.value.backorders.length === 1 ? first.documentNumber : op.value.backorders.length,
      onClick: () => nav.openOperation(first),
    });
  }
  items.push(...bills.buttons.value);
  return items;
});
</script>

<template>
  <div class="inv-page pa-4 pa-md-6">
    <LoadingState v-if="loading && !op" :rows="5" :columns="4" />
    <EmptyState v-else-if="loadError && !op" icon="mdi-alert-circle-outline" title="Operasi tidak dapat dimuat" :description="loadError" />

    <template v-else-if="op && meta">
      <PageHeader :title="op.documentNumber" :subtitle="meta.title">
        <template #actions>
          <template v-if="op.status === 'DRAFT' && canEdit">
            <v-btn variant="outlined" color="primary" class="text-none" prepend-icon="mdi-pencil-outline" :disabled="busy" @click="nav.editOperation(op)">
              Ubah
            </v-btn>
            <v-btn variant="tonal" color="primary" class="text-none" :prepend-icon="isOutgoing ? 'mdi-lock-outline' : 'mdi-package-variant'" :loading="busy" @click="markReady">
              {{ isOutgoing ? 'Cadangkan Stok' : 'Tandai Siap' }}
            </v-btn>
          </template>
          <v-btn v-if="op.status === 'READY' && canEdit" variant="text" color="primary" class="text-none" prepend-icon="mdi-lock-open-variant-outline" :loading="busy" @click="unreserve">
            {{ op.isReserved ? 'Lepas Reservasi' : 'Kembali ke Draf' }}
          </v-btn>
          <v-btn
            v-if="isOpen && canValidate"
            color="primary"
            elevation="0"
            class="text-none"
            prepend-icon="mdi-check-decagram-outline"
            :disabled="busy || (!isAdjustment && !hasDone)"
            @click="validateOpen = true"
          >
            Validasi
          </v-btn>
          <v-btn v-if="isOpen && canCancel" variant="text" color="error" class="text-none" prepend-icon="mdi-cancel" :disabled="busy" @click="cancelOpen = true">
            Batalkan
          </v-btn>
        </template>
      </PageHeader>

      <div class="status-row mb-4">
        <RecordStatusBar :status="op.status" :steps="steps" :cancel-reason="op.cancelReason" cancelled-title="OPERASI STOK DIBATALKAN" />
      </div>

      <v-alert v-if="actionError" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="actionError = null">
        {{ actionError }}
      </v-alert>
      <v-alert v-if="lastBackorder" type="info" variant="tonal" density="compact" class="mb-4">
        Sisa kuantitas dipindahkan ke backorder
        <button type="button" class="inline-link" @click="nav.openOperation(lastBackorder)">{{ lastBackorder.documentNumber }}</button>.
      </v-alert>

      <section class="doc-card mb-4">
        <RecordSmartButtons :items="smartButtons" />
        <dl class="facts">
          <div><dt>{{ isAdjustment ? 'Lokasi dihitung' : 'Asal' }}</dt><dd>{{ isAdjustment ? op.destinationLocationCode : op.sourceLocationCode }}</dd></div>
          <div v-if="!isAdjustment"><dt>Tujuan</dt><dd>{{ op.destinationLocationCode }}</dd></div>
          <div v-if="op.partnerName"><dt>{{ op.type === 'RECEIPT' ? 'Pemasok' : 'Pelanggan' }}</dt><dd>{{ op.partnerName }}</dd></div>
          <div v-if="op.adjustmentReason"><dt>Alasan</dt><dd>{{ ADJUSTMENT_REASON_LABELS[op.adjustmentReason] }}</dd></div>
          <div><dt>Jadwal</dt><dd>{{ formatDate(op.scheduledDate) }}</dd></div>
          <div><dt>Dibuat oleh</dt><dd>{{ op.createdByName || 'Sistem' }}</dd></div>
          <div v-if="op.validatedAt"><dt>Divalidasi</dt><dd>{{ formatDate(op.validatedAt, true) }}, {{ op.validatedByName || '—' }}</dd></div>
          <div v-if="op.cancelledAt"><dt>Dibatalkan</dt><dd>{{ formatDate(op.cancelledAt, true) }}</dd></div>
        </dl>
        <p v-if="op.notes" class="notes">{{ op.notes }}</p>
      </section>

      <section class="doc-card">
        <div class="lines-header">
          <h2 class="section-title">Produk</h2>
          <v-btn v-if="editableDone" variant="text" size="small" color="primary" class="text-none" prepend-icon="mdi-check-all" @click="fillPlanned">
            Isi sesuai rencana
          </v-btn>
        </div>
        <div class="table-scroll">
          <table class="lines-table">
            <thead>
              <tr>
                <th>Produk</th>
                <template v-if="isAdjustment">
                  <th class="num">Hasil hitung</th>
                  <th class="num">Selisih diposting</th>
                </template>
                <template v-else>
                  <th class="num">Rencana</th>
                  <th v-if="op.isReserved" class="num">Dicadangkan</th>
                  <th class="num">Diproses</th>
                </template>
              </tr>
            </thead>
            <tbody>
              <tr v-for="line in op.lines" :key="line.id">
                <td>
                  <span class="product-name">{{ line.productName }}</span>
                  <span v-if="line.productSku" class="sku">{{ line.productSku }}</span>
                </td>
                <template v-if="isAdjustment">
                  <td class="num">{{ formatQty(line.countedQuantity) }} <span class="uom">{{ line.uomSymbol }}</span></td>
                  <td class="num" :class="{ positive: Number(line.postedBaseQuantity) > 0, negative: Number(line.postedBaseQuantity) < 0 }">
                    <template v-if="op.status === 'DONE'">
                      {{ Number(line.postedBaseQuantity ?? 0) > 0 ? '+' : '' }}{{ formatQty(line.postedBaseQuantity ?? '0') }}
                      <span class="uom">{{ line.baseUomSymbol }}</span>
                    </template>
                    <span v-else class="muted">Dihitung saat validasi</span>
                  </td>
                </template>
                <template v-else>
                  <td class="num">{{ formatQty(line.plannedQuantity) }} <span class="uom">{{ line.uomSymbol }}</span></td>
                  <td v-if="op.isReserved" class="num">{{ formatQty(line.reservedQuantity) }} <span class="uom">{{ line.uomSymbol }}</span></td>
                  <td class="num done-cell">
                    <v-text-field
                      v-if="editableDone"
                      :model-value="done[line.id] ?? ''"
                      type="number"
                      min="0"
                      step="any"
                      density="compact"
                      variant="outlined"
                      hide-details
                      class="qty-input"
                      :suffix="line.uomSymbol"
                      :aria-label="`Kuantitas diproses ${line.productName}`"
                      @update:model-value="(v: string) => onDoneInput(line.id, v)"
                    />
                    <template v-else>{{ formatQty(line.doneQuantity) }} <span class="uom">{{ line.uomSymbol }}</span></template>
                  </td>
                </template>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <ConfirmDialog
        v-model="validateOpen"
        :title="isAdjustment ? 'Posting penyesuaian stok?' : `Validasi ${meta.singular.toLowerCase()}?`"
        :message="validateMessage"
        :confirm-text="isAdjustment ? 'Ya, posting penyesuaian' : 'Validasi & posting stok'"
        icon="mdi-check-decagram-outline"
        :loading="busy"
        @confirm="validate"
      >
        <v-checkbox
          v-if="!isAdjustment && remainingLines > 0"
          v-model="createBackorder"
          label="Buat backorder untuk sisa kuantitas"
          density="compact"
          hide-details
          class="mt-3"
        />
      </ConfirmDialog>

      <ConfirmDialog
        v-model="cancelOpen"
        title="Batalkan operasi stok?"
        message="Reservasi akan dilepas. Operasi yang dibatalkan tidak dapat divalidasi."
        confirm-text="Batalkan operasi"
        cancel-text="Kembali"
        color="error"
        icon="mdi-cancel"
        :loading="busy"
        @confirm="cancelReason.trim().length >= 3 && cancelOperation()"
      >
        <v-textarea
          v-model="cancelReason"
          label="Alasan pembatalan *"
          rows="2"
          auto-grow
          density="compact"
          variant="outlined"
          class="mt-3"
          :hint="cancelReason.trim().length < 3 ? 'Minimal 3 karakter' : ''"
          persistent-hint
        />
      </ConfirmDialog>
    </template>
  </div>
</template>

<style scoped>
.inv-page {
  background-color: var(--erp-background);
  min-height: 100%;
}

.status-row {
  overflow-x: auto;
}

.doc-card {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
  padding: 20px;
}

.facts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 16px 24px;
  margin: 0;
}

.facts dt {
  font-size: 12px;
  color: var(--erp-text-secondary);
  margin-bottom: 2px;
}

.facts dd {
  font-size: 14px;
  font-weight: 500;
  color: var(--erp-text-primary);
  margin: 0;
  font-variant-numeric: tabular-nums;
}

.notes {
  margin: 16px 0 0;
  padding-top: 12px;
  border-top: 1px solid var(--erp-divider);
  font-size: 13px;
  color: var(--erp-text-secondary);
  white-space: pre-line;
}

.lines-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}

.section-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--erp-text-primary);
  margin: 0;
}

.table-scroll {
  overflow-x: auto;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
}

.lines-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
  min-width: 560px;
}

.lines-table th {
  background-color: var(--erp-primary-soft);
  color: var(--erp-text-secondary);
  font-weight: 600;
  text-align: left;
  padding: 10px 12px;
}

.lines-table td {
  padding: 10px 12px;
  border-top: 1px solid var(--erp-divider);
  color: var(--erp-text-primary);
}

.num {
  text-align: left;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.done-cell {
  width: 190px;
}

.product-name {
  font-weight: 500;
}

.sku {
  margin-left: 8px;
  font-size: 12px;
  color: var(--erp-text-muted);
}

.uom {
  font-size: 12px;
  color: var(--erp-text-muted);
}

.positive {
  color: var(--erp-status-success);
}

.negative {
  color: var(--erp-status-error);
}

.muted {
  color: var(--erp-text-muted);
  font-size: 12px;
}

.qty-input :deep(input) {
  text-align: left;
  font-variant-numeric: tabular-nums;
}

.inline-link:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
}

.inline-link {
  background: none;
  border: none;
  padding: 0;
  font: inherit;
  font-weight: 600;
  color: inherit;
  text-decoration: underline;
  text-underline-offset: 3px;
  cursor: pointer;
}
</style>
