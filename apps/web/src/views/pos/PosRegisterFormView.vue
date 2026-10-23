<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { AccountDto, ContactListItemDto, JournalConfigDto, PosRegisterDto, StockLocationDto, WarehouseDto } from '@nusa-erp/core-manifest';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { accountingApi } from '@/features/accounting/api/accounting.service';
import { contactsApiService } from '@/features/contacts/contacts.service';
import { inventoryApi } from '@/features/inventory/api/inventory.service';
import { posApi } from '@/features/pos/api/pos.service';

const route = useRoute();
const router = useRouter();
const id = computed(() => route.params.id as string | undefined);

const existing = ref<PosRegisterDto | null>(null);
const warehouses = ref<WarehouseDto[]>([]);
const locations = ref<StockLocationDto[]>([]);
const journals = ref<JournalConfigDto[]>([]);
const accounts = ref<AccountDto[]>([]);
const customers = ref<ContactListItemDto[]>([]);

const code = ref('');
const name = ref('');
const warehouseId = ref<string | null>(null);
const stockLocationId = ref<string | null>(null);
const cashJournalId = ref<string | null>(null);
const defaultCustomerId = ref<string | null>(null);
const differenceAccountId = ref<string | null>(null);
const maxDiscountPercent = ref<number>(0);
const isActive = ref(true);

const loading = ref(true);
const saving = ref(false);
const error = ref<string | null>(null);

onMounted(async () => {
  try {
    const [w, j, a] = await Promise.all([inventoryApi.getWarehouses(), accountingApi.getJournals(), accountingApi.getAccounts()]);
    warehouses.value = w;
    journals.value = j;
    accounts.value = a;
    contactsApiService.getContacts({ isActive: true, isCustomer: true, limit: 100 }).then((c) => (customers.value = c.data)).catch(() => (customers.value = []));
    if (id.value) {
      const r = await posApi.getRegister(id.value);
      existing.value = r;
      code.value = r.code;
      name.value = r.name;
      warehouseId.value = r.warehouseId;
      stockLocationId.value = r.stockLocationId;
      cashJournalId.value = r.cashJournalId;
      defaultCustomerId.value = r.defaultCustomerId;
      differenceAccountId.value = r.differenceAccountId;
      maxDiscountPercent.value = Number(r.maxDiscountPercent);
      isActive.value = r.isActive;
    } else {
      cashJournalId.value = j.find((x) => x.code === 'CSH' && x.isActive)?.id ?? null;
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Gagal memuat data formulir. Konfigurasi kasir memerlukan akses Inventory dan Accounting.';
  } finally {
    loading.value = false;
  }
});

// Locations of the chosen warehouse only (the server re-checks the pair)
watch(
  warehouseId,
  async (wid) => {
    locations.value = wid ? await inventoryApi.getLocations({ warehouseId: wid, type: 'INTERNAL' }).catch(() => []) : [];
    // Keep a stored location that belongs to this warehouse; otherwise propose the warehouse's main location
    if (!locations.value.some((l) => l.id === stockLocationId.value)) {
      stockLocationId.value = warehouses.value.find((w) => w.id === wid)?.stockLocationId ?? null;
    }
  },
);

const warehouseOptions = computed(() => warehouses.value.filter((w) => w.isActive).map((w) => ({ value: w.id, title: `${w.code}, ${w.name}` })));
const locationOptions = computed(() => locations.value.filter((l) => l.isActive).map((l) => ({ value: l.id, title: `${l.code}, ${l.name}` })));
const journalOptions = computed(() => journals.value.filter((j) => j.type === 'CASH' && j.isActive && j.defaultAccountId).map((j) => ({ value: j.id, title: `${j.code}, ${j.name} (${j.defaultAccountCode})` })));
const differenceOptions = computed(() =>
  accounts.value.filter((a) => a.isActive && !a.role && (a.type === 'EXPENSE' || a.type === 'INCOME')).map((a) => ({ value: a.id, title: `${a.code} ${a.name}` })),
);
const customerOptions = computed(() => {
  const options = customers.value.map((c) => ({ value: c.id, title: c.name }));
  if (existing.value?.defaultCustomerId && !options.some((o) => o.value === existing.value!.defaultCustomerId)) {
    options.unshift({ value: existing.value.defaultCustomerId, title: existing.value.defaultCustomerName ?? 'Pelanggan' });
  }
  return options;
});

const problem = computed(() => {
  if (!/^[A-Za-z0-9]{2,10}$/.test(code.value)) return 'Kode kasir 2–10 huruf/angka';
  if (name.value.trim().length < 2) return 'Isi nama kasir';
  if (!warehouseId.value || !stockLocationId.value) return 'Pilih gudang dan lokasi stok';
  if (!cashJournalId.value) return 'Pilih jurnal kas laci';
  if (!(maxDiscountPercent.value >= 0 && maxDiscountPercent.value <= 100)) return 'Batas diskon 0–100%';
  return null;
});

async function save() {
  error.value = null;
  if (problem.value) {
    error.value = problem.value;
    return;
  }
  saving.value = true;
  const payload = {
    code: code.value,
    name: name.value.trim(),
    warehouseId: warehouseId.value!,
    stockLocationId: stockLocationId.value!,
    cashJournalId: cashJournalId.value!,
    defaultCustomerId: defaultCustomerId.value,
    differenceAccountId: differenceAccountId.value,
    maxDiscountPercent: maxDiscountPercent.value,
    isActive: isActive.value,
  };
  try {
    if (existing.value) await posApi.updateRegister(existing.value.id, payload);
    else await posApi.createRegister(payload);
    router.push('/pos/configuration');
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Gagal menyimpan kasir';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader :title="existing ? `Ubah ${existing.name}` : 'Kasir Baru'" subtitle="Satu kasir = satu laci uang dan satu lokasi stok. Penjualan mengurangi stok di lokasi ini dan dijurnal ke akun kas laci.">
      <template #actions>
        <v-btn variant="text" class="text-none" :disabled="saving" @click="router.push('/pos/configuration')">Batal</v-btn>
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="saving" :disabled="loading" @click="save">Simpan</v-btn>
      </template>
    </PageHeader>

    <LoadingState v-if="loading" :rows="4" :columns="3" />
    <template v-else>
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>
      <v-alert v-if="existing?.activeSession" type="info" variant="tonal" density="compact" class="mb-4">
        Sesi {{ existing.activeSession.sessionNumber }} masih aktif: lokasi stok, jurnal kas, dan status aktif baru dapat diubah setelah sesi ditutup.
      </v-alert>

      <section class="wp-card mb-4" aria-label="Identitas kasir">
        <h2 class="wp-section-title">Kasir</h2>
        <div class="wp-form-grid">
          <v-text-field v-model="code" label="Kode *" hint="Dipakai pada nomor sesi, mis. K01/SES/2026/000001" persistent-hint density="comfortable" variant="outlined" maxlength="10" />
          <v-text-field v-model="name" label="Nama *" density="comfortable" variant="outlined" maxlength="120" />
          <v-switch v-model="isActive" label="Aktif" color="primary" inset hide-details :disabled="Boolean(existing?.activeSession)" />
        </div>
      </section>

      <section class="wp-card mb-4" aria-label="Stok">
        <h2 class="wp-section-title">Stok</h2>
        <div class="wp-form-grid">
          <v-select v-model="warehouseId" :items="warehouseOptions" label="Gudang / toko *" density="comfortable" variant="outlined" :disabled="Boolean(existing?.activeSession)" />
          <v-select v-model="stockLocationId" :items="locationOptions" label="Lokasi stok *" hint="Barang terjual keluar dari lokasi internal ini" persistent-hint density="comfortable" variant="outlined" :disabled="!warehouseId || Boolean(existing?.activeSession)" />
        </div>
      </section>

      <section class="wp-card" aria-label="Keuangan">
        <h2 class="wp-section-title">Keuangan</h2>
        <div class="wp-form-grid">
          <v-select v-model="cashJournalId" :items="journalOptions" label="Jurnal kas laci *" no-data-text="Tidak ada jurnal Kas aktif dengan akun" density="comfortable" variant="outlined" :disabled="Boolean(existing?.activeSession)" />
          <v-autocomplete
            v-model="differenceAccountId"
            :items="differenceOptions"
            label="Akun selisih kas"
            clearable
            hint="Wajib bila sesi ditutup dengan selisih; akun beban/pendapatan non-sistem"
            persistent-hint
            density="comfortable"
            variant="outlined"
          />
          <v-text-field v-model.number="maxDiscountPercent" type="number" min="0" max="100" step="0.5" suffix="%" label="Batas diskon per baris" hint="0 = kasir tidak dapat memberi diskon" persistent-hint density="comfortable" variant="outlined" />
          <v-autocomplete v-model="defaultCustomerId" :items="customerOptions" label="Pelanggan default" clearable hint="Opsional, mis. 'Pelanggan Umum'" persistent-hint density="comfortable" variant="outlined" />
        </div>
      </section>
    </template>
  </div>
</template>
