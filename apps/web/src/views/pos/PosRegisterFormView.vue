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
import { useTabBack } from '@/composables/useTabNavigation';

const route = useRoute();
const router = useRouter();
const tabBack = useTabBack();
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
/** Cash rounding (Phase 17.2c): all-cash totals round to this step, the difference goes to account 4910 */
const cashRoundingStep = ref<number>(0);
const roundingItems = [
  { value: 0, title: 'No rounding' },
  { value: 100, title: 'To the nearest Rp100' },
  { value: 500, title: 'To the nearest Rp500' },
  { value: 1000, title: 'To the nearest Rp1.000' },
];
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
      cashRoundingStep.value = r.cashRoundingStep;
      isActive.value = r.isActive;
    } else {
      cashJournalId.value = j.find((x) => x.code === 'CSH' && x.isActive)?.id ?? null;
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The form data could not be loaded. Register configuration needs access to Inventory and Accounting.';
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
    options.unshift({ value: existing.value.defaultCustomerId, title: existing.value.defaultCustomerName ?? 'Customer' });
  }
  return options;
});

const problem = computed(() => {
  if (!/^[A-Za-z0-9]{2,10}$/.test(code.value)) return 'The register code has 2–10 letters/digits';
  if (name.value.trim().length < 2) return 'Enter the register name';
  if (!warehouseId.value || !stockLocationId.value) return 'Choose the warehouse and stock location';
  if (!cashJournalId.value) return 'Choose the drawer cash journal';
  if (!(maxDiscountPercent.value >= 0 && maxDiscountPercent.value <= 100)) return 'The discount limit is 0–100%';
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
    cashRoundingStep: cashRoundingStep.value,
    isActive: isActive.value,
  };
  try {
    if (existing.value) await posApi.updateRegister(existing.value.id, payload);
    else await posApi.createRegister(payload);
    router.push('/pos/configuration');
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The register could not be saved';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader :title="existing ? `Edit ${existing.name}` : 'New register'" subtitle="One register = one cash drawer and one stock location. Sales reduce stock at this location and are posted to the drawer's cash account.">
      <template #actions>
        <v-btn variant="text" class="text-none" :disabled="saving" @click="tabBack(() => router.push('/pos/configuration'))">Discard</v-btn>
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="saving" :disabled="loading" @click="save">Save</v-btn>
      </template>
    </PageHeader>

    <LoadingState v-if="loading" :rows="4" :columns="3" />
    <template v-else>
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>
      <v-alert v-if="existing?.activeSession" type="info" variant="tonal" density="compact" class="mb-4">
        Session {{ existing.activeSession.sessionNumber }} is still active: the stock location, cash journal and active status can be changed only after the session is closed.
      </v-alert>

      <section class="wp-card mb-4" aria-label="Register identity">
        <h2 class="wp-section-title">Register</h2>
        <div class="wp-form-grid">
          <v-text-field v-model="code" label="Code *" hint="Used in session numbers, e.g. K01/SES/2026/000001" persistent-hint density="comfortable" variant="outlined" maxlength="10" />
          <v-text-field v-model="name" label="Name *" density="comfortable" variant="outlined" maxlength="120" />
          <v-switch v-model="isActive" label="Active" color="primary" inset hide-details :disabled="Boolean(existing?.activeSession)" />
        </div>
      </section>

      <section class="wp-card mb-4" aria-label="Stock">
        <h2 class="wp-section-title">Stock</h2>
        <div class="wp-form-grid">
          <v-select v-model="warehouseId" :items="warehouseOptions" label="Warehouse / store *" density="comfortable" variant="outlined" :disabled="Boolean(existing?.activeSession)" />
          <v-select v-model="stockLocationId" :items="locationOptions" label="Stock location *" hint="Sold items leave this internal location" persistent-hint density="comfortable" variant="outlined" :disabled="!warehouseId || Boolean(existing?.activeSession)" />
        </div>
      </section>

      <section class="wp-card" aria-label="Accounting">
        <h2 class="wp-section-title">Accounting</h2>
        <div class="wp-form-grid">
          <v-select v-model="cashJournalId" :items="journalOptions" label="Drawer cash journal *" no-data-text="No active cash journal with an account" density="comfortable" variant="outlined" :disabled="Boolean(existing?.activeSession)" />
          <v-autocomplete
            v-model="differenceAccountId"
            :items="differenceOptions"
            label="Cash difference account"
            clearable
            hint="Required when a session closes with a difference; a non-system expense/income account"
            persistent-hint
            density="comfortable"
            variant="outlined"
          />
          <v-text-field v-model.number="maxDiscountPercent" type="number" min="0" max="100" step="0.5" suffix="%" label="Discount limit per line" hint="0 = the cashier cannot give discounts" persistent-hint density="comfortable" variant="outlined" />
          <v-select
            v-model="cashRoundingStep"
            :items="roundingItems"
            label="Cash rounding"
            hint="Only for payments made fully in cash; the difference is recorded on the cash rounding account (4910)"
            persistent-hint
            density="comfortable"
            variant="outlined"
          />
          <v-autocomplete v-model="defaultCustomerId" :items="customerOptions" label="Default customer" clearable hint="Optional, e.g. a walk-in customer contact" persistent-hint density="comfortable" variant="outlined" />
        </div>
      </section>
    </template>
  </div>
</template>
