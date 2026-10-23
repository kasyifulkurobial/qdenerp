<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import type { AccountDto, JournalConfigDto } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { useRequest } from '@/composables/useRequest';
import { useAuthStore } from '@/stores/auth';
import { accountingApi } from '@/features/accounting/api/accounting.service';

const router = useRouter();
const auth = useAuthStore();
const canManage = computed(() => auth.hasPermission('accounting.journals.manage'));

const journals = useRequest(() => accountingApi.getJournals());
const accounts = ref<AccountDto[]>([]);
const policy = useRequest(() => accountingApi.getMatchPolicy());
onMounted(async () => {
  await Promise.all([journals.run(), policy.run()]);
  accounts.value = await accountingApi.getAccounts({ type: 'ASSET' });
});

const error = ref<string | null>(null);
const notice = ref<string | null>(null);

const TYPE_LABELS: Record<JournalConfigDto['type'], string> = { SALES: 'Penjualan', PURCHASE: 'Pembelian', CASH: 'Kas', BANK: 'Bank', GENERAL: 'Umum' };
const SYSTEM = ['INV', 'BILL', 'MISC'];
const journalColumns: DataTableColumn[] = [
  { key: 'code', label: 'Kode', width: '90px' },
  { key: 'name', label: 'Nama Jurnal' },
  { key: 'type', label: 'Tipe', width: '110px' },
  { key: 'defaultAccountCode', label: 'Akun kas/bank', width: '260px' },
  { key: 'entryCount', label: 'Jurnal', width: '90px' },
  { key: 'isActive', label: 'Aktif', width: '90px' },
];
const cashAccountOptions = computed(() => accounts.value.filter((a) => a.isActive && !a.isControlAccount).map((a) => ({ value: a.id, title: `${a.code} ${a.name}` })));

const savingJournal = ref<string | null>(null);
async function updateJournal(j: JournalConfigDto, payload: { name?: string; defaultAccountId?: string; isActive?: boolean }) {
  error.value = notice.value = null;
  savingJournal.value = j.id;
  try {
    journals.data.value = await accountingApi.updateJournal(j.id, payload);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Gagal memperbarui jurnal';
    await journals.run();
  } finally {
    savingJournal.value = null;
  }
}

// Inline rename
const editing = ref<string | null>(null);
const editName = ref('');
function startRename(j: JournalConfigDto) {
  if (!canManage.value) return;
  editing.value = j.id;
  editName.value = j.name;
}
async function saveRename(j: JournalConfigDto) {
  if (editName.value.trim().length < 2) return;
  await updateJournal(j, { name: editName.value.trim() });
  editing.value = null;
}

// Three-way matching policy
const qtyTolerance = ref(0);
const priceTolerance = ref(0);
const blockPosting = ref(true);
const requirePurchaseOrder = ref(false);
watch(
  () => policy.data.value,
  (p) => {
    if (!p) return;
    qtyTolerance.value = Number(p.quantityTolerancePercent);
    priceTolerance.value = Number(p.priceTolerancePercent);
    blockPosting.value = p.blockPosting;
    requirePurchaseOrder.value = p.requirePurchaseOrder;
  },
);
const savingPolicy = ref(false);
async function savePolicy() {
  error.value = notice.value = null;
  const valid = (v: number) => Number.isFinite(v) && v >= 0 && v <= 100;
  if (!valid(qtyTolerance.value) || !valid(priceTolerance.value)) {
    error.value = 'Toleransi harus di antara 0 dan 100 persen.';
    return;
  }
  savingPolicy.value = true;
  try {
    policy.data.value = await accountingApi.updateMatchPolicy({
      quantityTolerancePercent: qtyTolerance.value,
      priceTolerancePercent: priceTolerance.value,
      blockPosting: blockPosting.value,
      requirePurchaseOrder: requirePurchaseOrder.value,
    });
    notice.value = 'Kebijakan pencocokan disimpan. Berlaku untuk tagihan yang diposting setelah ini.';
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Gagal menyimpan kebijakan';
  } finally {
    savingPolicy.value = false;
  }
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Konfigurasi Akuntansi" subtitle="Jurnal, akun kas/bank, dan kebijakan pencocokan tiga arah untuk perusahaan aktif." />

    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = null">{{ error }}</v-alert>
    <v-alert v-if="notice" type="success" variant="tonal" density="compact" class="mb-4" closable @click:close="notice = null">{{ notice }}</v-alert>

    <h2 class="wp-section-title">Jurnal</h2>
    <DataTable :columns="journalColumns" :rows="journals.data.value ?? []" :loading="journals.loading.value" hide-pagination :clickable-rows="false" class="mb-2">
      <template #cell:code="{ item }"><span class="wp-code">{{ item.code }}</span></template>
      <template #cell:name="{ item }">
        <div v-if="editing === item.id" class="inline-edit">
          <v-text-field v-model="editName" density="compact" variant="outlined" hide-details autofocus aria-label="Nama jurnal" maxlength="60" @keydown.enter="saveRename(item)" @keydown.esc="editing = null" />
          <v-btn size="small" color="primary" elevation="0" class="text-none" :loading="savingJournal === item.id" @click="saveRename(item)">Simpan</v-btn>
          <v-btn size="small" variant="text" class="text-none" @click="editing = null">Batal</v-btn>
        </div>
        <button v-else type="button" class="rename" :disabled="!canManage" @click="startRename(item)">
          {{ item.name }}<v-icon v-if="canManage" icon="mdi-pencil-outline" size="14" class="ml-1" />
        </button>
      </template>
      <template #cell:type="{ item }">{{ TYPE_LABELS[item.type as JournalConfigDto['type']] }}</template>
      <template #cell:defaultAccountCode="{ item }">
        <v-select
          v-if="item.type === 'CASH' || item.type === 'BANK'"
          :model-value="item.defaultAccountId"
          :items="cashAccountOptions"
          :disabled="!canManage || savingJournal === item.id"
          density="compact"
          variant="outlined"
          hide-details
          aria-label="Akun kas/bank"
          @update:model-value="(v: string) => v && updateJournal(item, { defaultAccountId: v })"
        />
        <span v-else class="wp-muted">—</span>
      </template>
      <template #cell:entryCount="{ item }"><span class="wp-num">{{ item.entryCount }}</span></template>
      <template #cell:isActive="{ item }">
        <v-switch
          :model-value="item.isActive"
          :disabled="!canManage || SYSTEM.includes(item.code) || savingJournal === item.id"
          color="primary"
          density="compact"
          hide-details
          inset
          :aria-label="`Jurnal ${item.code} aktif`"
          :title="SYSTEM.includes(item.code) ? 'Jurnal sistem selalu aktif' : undefined"
          @update:model-value="(v: boolean | null) => updateJournal(item, { isActive: Boolean(v) })"
        />
      </template>
    </DataTable>
    <p class="wp-hint mb-6">
      Jurnal kas/bank baru dibuat dari
      <a href="#" class="link" @click.prevent="router.push('/invoicing/configuration')">Konfigurasi Invoicing</a>.
      Akun kas/bank tidak dapat diganti setelah jurnal memiliki rekonsiliasi aktif.
    </p>

    <h2 class="wp-section-title">Pencocokan tiga arah</h2>
    <section class="wp-card" aria-label="Kebijakan pencocokan">
      <div class="wp-form-grid">
        <v-text-field v-model.number="qtyTolerance" type="number" min="0" max="100" step="0.01" suffix="%" label="Toleransi kuantitas" hint="Selisih kuantitas tagihan terhadap penerimaan yang masih diterima" persistent-hint density="comfortable" variant="outlined" :disabled="!canManage" />
        <v-text-field v-model.number="priceTolerance" type="number" min="0" max="100" step="0.01" suffix="%" label="Toleransi harga" hint="Selisih harga tagihan terhadap harga PO yang masih diterima" persistent-hint density="comfortable" variant="outlined" :disabled="!canManage" />
      </div>
      <v-checkbox v-model="blockPosting" label="Blokir posting tagihan yang tidak sesuai sampai disetujui" density="compact" hide-details color="primary" class="mt-3" :disabled="!canManage" />
      <v-checkbox v-model="requirePurchaseOrder" label="Wajibkan PO untuk tagihan vendor berisi produk" density="compact" hide-details color="primary" :disabled="!canManage" />
      <div v-if="canManage" class="wp-toolbar mt-3">
        <v-spacer />
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="savingPolicy" @click="savePolicy">Simpan kebijakan</v-btn>
      </div>
      <p v-else class="wp-hint mt-3">Hanya pengguna dengan izin accounting.journals.manage yang dapat mengubah konfigurasi.</p>
    </section>
  </div>
</template>

<style scoped>
.inline-edit {
  display: flex;
  align-items: center;
  gap: 8px;
}

.rename {
  background: none;
  border: none;
  padding: 0;
  font: inherit;
  color: inherit;
  cursor: pointer;
  text-align: left;
}

.rename:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
  border-radius: 2px;
}

.rename:disabled {
  cursor: default;
}
</style>
