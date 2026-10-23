<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { FinancialAccountDto } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { useRequest } from '@/composables/useRequest';
import { useAuthStore } from '@/stores/auth';
import { invoicingApi } from '@/features/invoicing/api/invoicing.service';
import { formatIdr } from '@/features/invoicing/invoicing.meta';

const auth = useAuthStore();
const canManage = computed(() => auth.hasPermission('invoicing.manage'));
const accounts = useRequest(() => invoicingApi.getAccounts());
const journals = useRequest(() => invoicingApi.getJournals());
onMounted(() => Promise.all([accounts.run(), journals.run()]));

const ROLE_LABELS: Record<string, string> = {
  CASH: 'Kas',
  BANK: 'Bank',
  RECEIVABLE: 'Piutang usaha',
  STOCK_PURCHASE_CLEARING: 'Penampung pembelian barang (dinilai di Fase 12)',
  PAYABLE: 'Utang usaha',
  CUSTOMER_DOWN_PAYMENT: 'Kewajiban uang muka pelanggan',
  SALES_REVENUE: 'Pendapatan penjualan',
  PURCHASE_EXPENSE: 'Beban pembelian jasa/non-katalog',
};
const TYPE_LABELS = { ASSET: 'Aset', LIABILITY: 'Kewajiban', EQUITY: 'Ekuitas', INCOME: 'Pendapatan', EXPENSE: 'Beban' } as const;

const accountColumns: DataTableColumn[] = [
  { key: 'code', label: 'Kode', width: '90px' },
  { key: 'name', label: 'Nama Akun' },
  { key: 'type', label: 'Tipe', width: '120px' },
  { key: 'role', label: 'Peran sistem' },
  { key: 'balance', label: 'Saldo (D − K)', width: '170px' },
];
const journalColumns: DataTableColumn[] = [
  { key: 'code', label: 'Kode', width: '90px' },
  { key: 'name', label: 'Nama Jurnal' },
  { key: 'type', label: 'Tipe', width: '120px' },
  { key: 'defaultAccountCode', label: 'Akun kas/bank', width: '140px' },
];

// Rename account (small inline edit)
const editing = ref<FinancialAccountDto | null>(null);
const editName = ref('');
const formError = ref<string | null>(null);
const saving = ref(false);

function startEdit(a: FinancialAccountDto) {
  if (!canManage.value) return;
  editing.value = a;
  editName.value = a.name;
}

async function saveName() {
  if (!editing.value || editName.value.trim().length < 2) return;
  saving.value = true;
  formError.value = null;
  try {
    accounts.data.value = await invoicingApi.renameAccount(editing.value.id, editName.value.trim());
    editing.value = null;
  } catch (err) {
    formError.value = err instanceof Error ? err.message : 'Gagal mengubah nama akun';
  } finally {
    saving.value = false;
  }
}

// Additional cash/bank journal
const jCode = ref('');
const jName = ref('');
const jType = ref<'BANK' | 'CASH'>('BANK');
const jAccount = ref('');
async function createJournal() {
  formError.value = null;
  if (!/^[A-Za-z0-9]{2,10}$/.test(jCode.value) || jName.value.trim().length < 2 || !/^[0-9]{3,10}$/.test(jAccount.value)) {
    formError.value = 'Isi kode jurnal (2–10 huruf/angka), nama, dan kode akun (3–10 digit).';
    return;
  }
  saving.value = true;
  try {
    journals.data.value = await invoicingApi.createJournal({ code: jCode.value, name: jName.value.trim(), type: jType.value, accountCode: jAccount.value });
    await accounts.run();
    jCode.value = jName.value = jAccount.value = '';
  } catch (err) {
    formError.value = err instanceof Error ? err.message : 'Gagal membuat jurnal';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="fin-page pa-4 pa-md-6">
    <PageHeader
      title="Konfigurasi Keuangan"
      subtitle="Akun operasional minimal untuk penagihan dan pembayaran. Bagan akun lengkap dan laporan keuangan direncanakan pada fase berikutnya."
    />
    <v-alert v-if="formError" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="formError = null">{{ formError }}</v-alert>

    <h2 class="section-title">Akun</h2>
    <DataTable :columns="accountColumns" :rows="accounts.data.value ?? []" :loading="accounts.loading.value" hide-pagination :clickable-rows="canManage" class="mb-2" @row-click="startEdit">
      <template #cell:code="{ item }"><span class="strong">{{ item.code }}</span></template>
      <template #cell:name="{ item }">
        <div v-if="editing?.id === item.id" class="inline-edit" @click.stop>
          <v-text-field v-model="editName" density="compact" variant="outlined" hide-details autofocus aria-label="Nama akun" @keydown.enter="saveName" @keydown.esc="editing = null" />
          <v-btn size="small" color="primary" elevation="0" class="text-none" :loading="saving" @click="saveName">Simpan</v-btn>
          <v-btn size="small" variant="text" class="text-none" @click="editing = null">Batal</v-btn>
        </div>
        <template v-else>{{ item.name }}</template>
      </template>
      <template #cell:type="{ item }">{{ TYPE_LABELS[item.type as keyof typeof TYPE_LABELS] }}</template>
      <template #cell:role="{ item }"><span class="muted">{{ item.role ? ROLE_LABELS[item.role] ?? item.role : 'Jurnal kas/bank tambahan' }}</span></template>
      <template #cell:balance="{ item }"><span class="num">{{ formatIdr(item.balance) }}</span></template>
    </DataTable>
    <p class="hint mb-6">{{ canManage ? 'Klik baris untuk mengganti nama akun. Kode dan peran akun tidak dapat diubah.' : 'Hanya pengguna dengan izin invoicing.manage yang dapat mengubah konfigurasi.' }}</p>

    <h2 class="section-title">Jurnal</h2>
    <DataTable :columns="journalColumns" :rows="journals.data.value ?? []" :loading="journals.loading.value" hide-pagination :clickable-rows="false" class="mb-4">
      <template #cell:code="{ item }"><span class="strong">{{ item.code }}</span></template>
      <template #cell:type="{ item }">{{ item.type }}</template>
      <template #cell:defaultAccountCode="{ item }">{{ item.defaultAccountCode ?? '—' }}</template>
    </DataTable>

    <section v-if="canManage" class="card">
      <h3 class="sub-title">Tambah jurnal kas/bank</h3>
      <div class="grid">
        <v-text-field v-model="jCode" label="Kode jurnal" placeholder="BCA" density="compact" variant="outlined" maxlength="10" />
        <v-text-field v-model="jName" label="Nama" placeholder="Bank BCA Operasional" density="compact" variant="outlined" />
        <v-select v-model="jType" :items="[{ value: 'BANK', title: 'Bank' }, { value: 'CASH', title: 'Kas' }]" label="Tipe" density="compact" variant="outlined" />
        <v-text-field v-model="jAccount" label="Kode akun baru" placeholder="1021" density="compact" variant="outlined" maxlength="10" />
      </div>
      <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-plus" :loading="saving" @click="createJournal">Tambah Jurnal</v-btn>
    </section>
  </div>
</template>

<style scoped>
.fin-page {
  background-color: var(--erp-background);
  min-height: 100%;
}

.section-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--erp-text-primary);
  margin: 0 0 12px;
}

.sub-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--erp-text-primary);
  margin: 0 0 12px;
}

.card {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
  padding: 20px;
}

.grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 4px 12px;
}

.strong {
  font-weight: 600;
}

.num {
  font-variant-numeric: tabular-nums;
}

.muted {
  font-size: 12px;
  color: var(--erp-text-secondary);
}

.hint {
  font-size: 12px;
  color: var(--erp-text-secondary);
}

.inline-edit {
  display: flex;
  align-items: center;
  gap: 8px;
}
</style>
