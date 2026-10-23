<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { onBeforeRouteLeave, useRoute, useRouter, type RouteLocationNormalized } from 'vue-router';
import type { ContactListItemDto, FinancialJournalDto, InvoiceListItemDto, PaymentMethod } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { useWorkspaceStore } from '@/stores/workspace';
import { contactsApiService } from '@/features/contacts/contacts.service';
import { invoicingApi } from '@/features/invoicing/api/invoicing.service';
import { useInvoicingNavigation } from '@/features/invoicing/composables/useInvoicingNavigation';
import { METHOD_LABELS, formatDate, formatIdr, newKey } from '@/features/invoicing/invoicing.meta';

/** One payment settling several posted documents of the same partner (full-page form). */
const route = useRoute();
const router = useRouter();
const workspace = useWorkspaceStore();
const nav = useInvoicingNavigation();

const side = ref<'CUSTOMER' | 'VENDOR'>(route.query.side === 'VENDOR' ? 'VENDOR' : 'CUSTOMER');
const partnerId = ref<string | null>((route.query.partnerId as string) || null);
const partners = ref<ContactListItemDto[]>([]);
const journals = ref<FinancialJournalDto[]>([]);
const journalId = ref<string | null>(null);
const method = ref<PaymentMethod>('BANK_TRANSFER');
const paymentDate = ref(new Date().toISOString().slice(0, 10));
const reference = ref('');
const documents = ref<InvoiceListItemDto[]>([]);
const amounts = ref<Record<string, number | null>>({});
const loadingDocs = ref(false);
const saving = ref(false);
const error = ref<string | null>(null);
const discardOpen = ref(false);
let pendingTarget: string | null = null;
const idempotencyKey = newKey();

onMounted(async () => {
  journals.value = (await invoicingApi.getJournals()).filter((j) => j.isActive && (j.type === 'CASH' || j.type === 'BANK'));
  journalId.value = journals.value.find((j) => j.type === 'BANK')?.id ?? journals.value[0]?.id ?? null;
  await loadPartners();
  await loadDocuments();
});

async function loadPartners() {
  const res = await contactsApiService.getContacts({ isActive: true, limit: 100, ...(side.value === 'CUSTOMER' ? { isCustomer: true } : { isVendor: true }) });
  partners.value = res.data;
}

async function loadDocuments() {
  documents.value = [];
  amounts.value = {};
  if (!partnerId.value) return;
  loadingDocs.value = true;
  try {
    const type = side.value === 'CUSTOMER' ? 'CUSTOMER_INVOICE' : 'VENDOR_BILL';
    const [notPaid, partial] = await Promise.all([
      invoicingApi.getInvoices({ documentType: type, partnerId: partnerId.value, paymentState: 'NOT_PAID', limit: 200 }),
      invoicingApi.getInvoices({ documentType: type, partnerId: partnerId.value, paymentState: 'PARTIAL', limit: 200 }),
    ]);
    documents.value = [...notPaid.items, ...partial.items].sort((a, b) => (a.dueDate ?? a.invoiceDate).localeCompare(b.dueDate ?? b.invoiceDate));
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Gagal memuat dokumen terbuka';
  } finally {
    loadingDocs.value = false;
  }
}

watch(side, async () => {
  partnerId.value = null;
  await loadPartners();
  await loadDocuments();
});
watch(partnerId, loadDocuments);

const total = computed(() => Object.values(amounts.value).reduce<number>((acc, v) => acc + (v ?? 0), 0));
const isDirty = computed(() => total.value > 0);

function payAll() {
  amounts.value = Object.fromEntries(documents.value.map((d) => [d.id, Number(d.amountDue)]));
}

async function submit() {
  error.value = null;
  const allocations = documents.value
    .filter((d) => (amounts.value[d.id] ?? 0) > 0)
    .map((d) => ({ invoiceId: d.id, amount: Math.round((amounts.value[d.id] ?? 0) * 100) / 100 }));
  const over = documents.value.find((d) => (amounts.value[d.id] ?? 0) > Number(d.amountDue));
  if (over) return void (error.value = `Alokasi untuk ${over.documentNumber} melebihi sisa ${formatIdr(over.amountDue)}`);
  if (allocations.length === 0) return void (error.value = 'Isi nominal pada minimal satu dokumen');
  if (!journalId.value) return void (error.value = 'Pilih jurnal kas/bank');
  saving.value = true;
  try {
    const payment = await invoicingApi.registerPayment({
      idempotencyKey,
      journalId: journalId.value,
      method: method.value,
      paymentDate: new Date(paymentDate.value).toISOString(),
      reference: reference.value.trim() || null,
      allocations,
    });
    amounts.value = {};
    nav.openPayment(payment);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Gagal mencatat pembayaran';
  } finally {
    saving.value = false;
  }
}

onBeforeRouteLeave((to: RouteLocationNormalized) => {
  if (!isDirty.value) return true;
  pendingTarget = to.fullPath;
  discardOpen.value = true;
  return false;
});

function confirmDiscard() {
  discardOpen.value = false;
  amounts.value = {};
  const target = pendingTarget;
  pendingTarget = null;
  if (target) router.push(target);
}

function stay() {
  pendingTarget = null;
  const own = workspace.tabs.find((t) => t.path === route.fullPath);
  if (own) workspace.setActiveTab(own.id);
}
</script>

<template>
  <div class="fin-page pa-4 pa-md-6">
    <PageHeader title="Pembayaran Baru" subtitle="Satu pembayaran dapat melunasi beberapa dokumen mitra yang sama. Nominal pembayaran = total alokasi.">
      <template #actions>
        <v-btn variant="text" class="text-none" :disabled="saving" @click="router.push('/invoicing/payments')">Batal</v-btn>
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-cash-check" :loading="saving" :disabled="total <= 0" @click="submit">
          Catat {{ formatIdr(total) }}
        </v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>

    <section class="card mb-4">
      <div class="grid">
        <v-select
          v-model="side"
          :items="[{ value: 'CUSTOMER', title: 'Penerimaan dari pelanggan' }, { value: 'VENDOR', title: 'Pembayaran ke vendor' }]"
          label="Jenis"
          density="comfortable"
          variant="outlined"
        />
        <v-autocomplete v-model="partnerId" :items="partners.map((c) => ({ value: c.id, title: c.name }))" :label="side === 'CUSTOMER' ? 'Pelanggan *' : 'Vendor *'" density="comfortable" variant="outlined" />
        <v-select v-model="journalId" :items="journals.map((j) => ({ value: j.id, title: `${j.code} — ${j.name}` }))" label="Jurnal kas/bank *" density="comfortable" variant="outlined" />
        <v-select v-model="method" :items="Object.entries(METHOD_LABELS).map(([value, title]) => ({ value, title }))" label="Metode" density="comfortable" variant="outlined" />
        <v-text-field v-model="paymentDate" type="date" label="Tanggal" density="comfortable" variant="outlined" />
        <v-text-field v-model="reference" label="Referensi" density="comfortable" variant="outlined" maxlength="255" />
      </div>
    </section>

    <section class="card">
      <div class="head">
        <h2 class="section-title">Dokumen terbuka</h2>
        <v-btn v-if="documents.length" variant="text" size="small" color="primary" class="text-none" prepend-icon="mdi-check-all" @click="payAll">Lunasi semua</v-btn>
      </div>
      <v-progress-linear v-if="loadingDocs" indeterminate color="primary" height="2" />
      <p v-if="!partnerId" class="muted">Pilih mitra untuk menampilkan dokumen yang belum lunas.</p>
      <p v-else-if="!loadingDocs && documents.length === 0" class="muted">Tidak ada dokumen terbuka untuk mitra ini.</p>
      <div v-else class="table-scroll">
        <table class="lines">
          <thead>
            <tr><th>Dokumen</th><th>Jatuh tempo</th><th class="num">Total</th><th class="num">Sisa</th><th class="num">Dibayar sekarang</th></tr>
          </thead>
          <tbody>
            <tr v-for="d in documents" :key="d.id">
              <td class="strong">{{ d.documentNumber }}</td>
              <td>{{ formatDate(d.dueDate) }}</td>
              <td class="num">{{ formatIdr(d.totalAmount) }}</td>
              <td class="num">{{ formatIdr(d.amountDue) }}</td>
              <td class="num input">
                <v-text-field
                  :model-value="amounts[d.id] ?? ''"
                  type="number"
                  min="0"
                  step="any"
                  density="compact"
                  variant="outlined"
                  hide-details
                  class="right"
                  :aria-label="`Nominal untuk ${d.documentNumber}`"
                  @update:model-value="(v: string) => (amounts = { ...amounts, [d.id]: v === '' ? null : Number(v) })"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <ConfirmDialog
      v-model="discardOpen"
      title="Buang alokasi?"
      message="Nominal yang sudah diisi belum dicatat."
      confirm-text="Buang"
      cancel-text="Tetap di sini"
      color="error"
      icon="mdi-alert-outline"
      @confirm="confirmDiscard"
      @cancel="stay"
    />
  </div>
</template>

<style scoped>
.fin-page {
  background-color: var(--erp-background);
  min-height: 100%;
}

.card {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
  padding: 20px;
}

.grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 12px 16px;
}

.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}

.section-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--erp-text-primary);
  margin: 0;
}

.muted {
  font-size: 13px;
  color: var(--erp-text-secondary);
}

.table-scroll {
  overflow-x: auto;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
}

.lines {
  width: 100%;
  min-width: 640px;
  border-collapse: collapse;
  font-size: 13px;
}

.lines th {
  background-color: var(--erp-primary-soft);
  color: var(--erp-text-secondary);
  font-weight: 600;
  text-align: left;
  padding: 10px 12px;
}

.lines td {
  padding: 8px 12px;
  border-top: 1px solid var(--erp-divider);
}

.num {
  text-align: left;
  font-variant-numeric: tabular-nums;
}

.input {
  width: 200px;
}

.strong {
  font-weight: 600;
}

.right :deep(input) {
  text-align: left;
}
</style>
