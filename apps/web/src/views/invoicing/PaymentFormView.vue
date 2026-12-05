<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { onBeforeRouteLeave, useRoute, useRouter, type RouteLocationNormalized } from 'vue-router';
import type { ContactListItemDto, FinancialAccountDto, FinancialJournalDto, InvoiceListItemDto, PaymentMethod } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import AppDatePicker from '@/components/common/AppDatePicker.vue';
import { useWorkspaceStore } from '@/stores/workspace';
import { useTabBack } from '@/composables/useTabNavigation';
import { contactsApiService } from '@/features/contacts/contacts.service';
import { invoicingApi } from '@/features/invoicing/api/invoicing.service';
import { useInvoicingNavigation } from '@/features/invoicing/composables/useInvoicingNavigation';
import { METHOD_LABELS, formatDate, formatIdr, isControlRole, newKey } from '@/features/invoicing/invoicing.meta';

/** One payment settling several posted documents of the same partner (full-page form). */
const route = useRoute();
const router = useRouter();
const workspace = useWorkspaceStore();
const nav = useInvoicingNavigation();
const tabBack = useTabBack();

const side = ref<'CUSTOMER' | 'VENDOR'>(route.query.side === 'VENDOR' ? 'VENDOR' : 'CUSTOMER');
const partnerId = ref<string | null>((route.query.partnerId as string) || null);
const partners = ref<ContactListItemDto[]>([]);
const journals = ref<FinancialJournalDto[]>([]);
const journalId = ref<string | null>(null);
const method = ref<PaymentMethod>('BANK_TRANSFER');
const paymentDate = ref(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date()));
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
  accounts.value = (await invoicingApi.getAccounts()).filter((a) => a.isActive && !isControlRole(a.role));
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
    error.value = err instanceof Error ? err.message : 'The open documents could not be loaded';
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
// The amount received or paid (Odoo Register Payment: Amount): the total of the documents unless it is typed. More than the
// documents stays open as a credit of the partner ("Keep open"); with no document at all it is an advance payment.
const amountInput = ref<number | null>(null);
const handling = ref<'OPEN' | 'WRITE_OFF'>('OPEN');
const writeoffAccountId = ref<string | null>(null);
const accounts = ref<FinancialAccountDto[]>([]);
const amount = computed(() => Math.round((amountInput.value ?? total.value) * 100) / 100);
const difference = computed(() => Math.round((amount.value - total.value) * 100) / 100);
const isDirty = computed(() => amount.value > 0);

function payAll() {
  amounts.value = Object.fromEntries(documents.value.map((d) => [d.id, Number(d.amountDue)]));
}

async function submit() {
  error.value = null;
  const allocations = documents.value
    .filter((d) => (amounts.value[d.id] ?? 0) > 0)
    .map((d) => ({ invoiceId: d.id, amount: Math.round((amounts.value[d.id] ?? 0) * 100) / 100 }));
  const over = documents.value.find((d) => (amounts.value[d.id] ?? 0) > Number(d.amountDue));
  if (over) return void (error.value = `The allocation for ${over.documentNumber} exceeds the amount due of ${formatIdr(over.amountDue)}`);
  if (!partnerId.value) return void (error.value = side.value === 'CUSTOMER' ? 'Select a customer' : 'Select a vendor');
  if (amount.value <= 0) return void (error.value = 'Enter an amount, or an amount on at least one document');
  const writeOff = handling.value === 'WRITE_OFF' && difference.value !== 0 && allocations.length > 0;
  if (writeOff && !writeoffAccountId.value) return void (error.value = 'Choose the difference account');
  if (difference.value < 0 && !writeOff) return void (error.value = `The amount is less than the documents it pays (${formatIdr(total.value)}). Mark the difference as written off, or allocate less.`);
  if (!journalId.value) return void (error.value = 'Select a cash or bank journal');
  saving.value = true;
  try {
    const payment = await invoicingApi.registerPayment({
      idempotencyKey,
      journalId: journalId.value,
      method: method.value,
      paymentDate: new Date(paymentDate.value).toISOString(),
      reference: reference.value.trim() || null,
      allocations,
      ...(difference.value !== 0 || allocations.length === 0 ? { amount: amount.value } : {}),
      ...(writeOff ? { differenceHandling: 'WRITE_OFF' as const, writeoffAccountId: writeoffAccountId.value! } : {}),
      ...(allocations.length === 0 ? { partnerId: partnerId.value, partnerType: side.value } : {}),
    });
    amounts.value = {};
    amountInput.value = null;
    nav.openPayment(payment);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The payment could not be registered';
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
  amountInput.value = null;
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
    <PageHeader title="New payment" subtitle="One payment can settle several documents of the same partner. Whatever is not allocated stays open as a credit of the partner, to apply to a document later.">
      <template #actions>
        <v-btn variant="outlined" class="text-none" :disabled="saving" @click="tabBack(() => router.push('/invoicing/payments'))">Discard</v-btn>
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-cash-check" :loading="saving" :disabled="amount <= 0" @click="submit">
          Register {{ formatIdr(amount) }}
        </v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>

    <section class="card mb-4">
      <div class="grid">
        <v-select
          v-model="side"
          :items="[{ value: 'CUSTOMER', title: 'Receipt from customer' }, { value: 'VENDOR', title: 'Payment to vendor' }]"
          label="Type"
          density="comfortable"
          variant="outlined"
        />
        <v-autocomplete v-model="partnerId" :items="partners.map((c) => ({ value: c.id, title: c.name }))" :label="side === 'CUSTOMER' ? 'Customer *' : 'Vendor *'" density="comfortable" variant="outlined" />
        <v-select v-model="journalId" :items="journals.map((j) => ({ value: j.id, title: `${j.code} — ${j.name}` }))" label="Cash or bank journal *" density="comfortable" variant="outlined" />
        <v-select v-model="method" :items="Object.entries(METHOD_LABELS).map(([value, title]) => ({ value, title }))" label="Method" density="comfortable" variant="outlined" />
        <v-text-field
          :model-value="amountInput ?? (total > 0 ? total : '')"
          type="number"
          min="0"
          step="any"
          label="Amount *"
          density="comfortable"
          variant="outlined"
          :hint="total > 0 ? 'Defaults to the documents below; enter more to keep the rest as a credit' : 'Without documents this is an advance payment'"
          persistent-hint
          @update:model-value="(v: string) => (amountInput = v === '' ? null : Number(v))"
        />
        <AppDatePicker v-model="paymentDate" label="Date" />
        <v-text-field v-model="reference" label="Reference" density="comfortable" variant="outlined" maxlength="255" />
      </div>
      <template v-if="difference !== 0 && total > 0">
        <v-radio-group v-model="handling" density="compact" hide-details class="mt-3" label="Payment difference">
          <v-radio
            value="OPEN"
            :label="difference > 0 ? `Keep open: ${formatIdr(difference)} stays as a credit of the ${side === 'CUSTOMER' ? 'customer' : 'vendor'}, to apply to a document later` : `Keep open: not allowed, the amount is less than the documents it pays (${formatIdr(total)})`"
            :disabled="difference < 0"
          />
          <v-radio value="WRITE_OFF" :label="`Mark as fully paid: write ${formatIdr(Math.abs(difference))} off to a difference account`" />
        </v-radio-group>
        <v-select
          v-if="handling === 'WRITE_OFF'"
          v-model="writeoffAccountId"
          :items="accounts.map((a) => ({ value: a.id, title: `${a.code} — ${a.name}` }))"
          label="Difference account *"
          density="comfortable"
          variant="outlined"
          class="mt-3"
          hide-details
        />
      </template>
      <v-alert v-else-if="difference > 0" type="info" variant="tonal" density="compact" class="mt-3">
        {{ formatIdr(difference) }} is not allocated to a document. It stays open as a credit of the {{ side === 'CUSTOMER' ? 'customer' : 'vendor' }}
        and can be applied to an invoice later.
      </v-alert>
      <v-alert v-if="total <= 0 && amount > 0" type="warning" variant="tonal" density="compact" class="mt-3">
        An advance payment has no tax invoice. When the money is an advance for a sales or purchase order, use a down payment invoice from the order instead,
        so that the PPN on the advance is invoiced.
      </v-alert>
    </section>

    <section class="card">
      <div class="head">
        <h2 class="section-title">Open documents</h2>
        <v-btn v-if="documents.length" variant="text" size="small" color="primary" class="text-none" prepend-icon="mdi-check-all" @click="payAll">Pay all</v-btn>
      </div>
      <v-progress-linear v-if="loadingDocs" indeterminate color="primary" height="2" />
      <p v-if="!partnerId" class="muted">Select a partner to show the documents that are not fully paid.</p>
      <p v-else-if="!loadingDocs && documents.length === 0" class="muted">There are no open documents for this partner.</p>
      <div v-else class="table-scroll">
        <table class="lines">
          <thead>
            <tr><th>Document</th><th>Due date</th><th class="num">Total</th><th class="num">Amount due</th><th class="num">Pay now</th></tr>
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
                  :aria-label="`Amount for ${d.documentNumber}`"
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
      title="Discard allocations?"
      message="The amounts you entered are not registered yet."
      confirm-text="Discard"
      cancel-text="Stay here"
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
