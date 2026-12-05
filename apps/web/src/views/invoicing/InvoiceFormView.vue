<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter, type RouteLocationNormalized } from 'vue-router';
import { computePaymentSchedule, type ContactInvoicingSummaryDto, type ContactListItemDto, type InvoiceDetailDto, type PaymentTermDto, type ProductListItemDto, type UomDto } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import AppDatePicker from '@/components/common/AppDatePicker.vue';
import { useWorkspaceStore } from '@/stores/workspace';
import { useTabBack } from '@/composables/useTabNavigation';
import { contactsApiService } from '@/features/contacts/contacts.service';
import { productsApiService } from '@/features/products/products.service';
import { useAnalyticAccounts } from '@/composables/useAnalyticAccounts';
import InvoiceLinesEditor, { type EditableInvoiceLine } from '@/features/invoicing/components/InvoiceLinesEditor.vue';
import { paymentTermsApi } from '@/features/invoicing/payment-terms.api';
import { invoicingApi } from '@/features/invoicing/api/invoicing.service';
import { useInvoicingNavigation } from '@/features/invoicing/composables/useInvoicingNavigation';
import { DOCUMENT_META } from '@/features/invoicing/invoicing.meta';
import { useCompanyTaxes } from '@/features/taxes/useCompanyTaxes';

const route = useRoute();
const router = useRouter();
const workspace = useWorkspaceStore();
const nav = useInvoicingNavigation();
const tabBack = useTabBack();

const id = computed(() => route.params.id as string | undefined);
const isEdit = computed(() => Boolean(id.value));
const documentType = ref<'CUSTOMER_INVOICE' | 'VENDOR_BILL' | InvoiceDetailDto['documentType']>(route.query.type === 'VENDOR_BILL' ? 'VENDOR_BILL' : 'CUSTOMER_INVOICE');
const meta = computed(() => DOCUMENT_META[documentType.value]);
const isVendor = computed(() => meta.value.side === 'VENDOR');

const existing = ref<InvoiceDetailDto | null>(null);
const partnerId = ref<string | null>(null);
const invoiceDate = ref(new Date().toISOString().slice(0, 10));
const dueDate = ref(new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10));
const paymentTermId = ref<string | null>(null);
const paymentTerms = ref<PaymentTermDto[]>([]);
// A due date typed by the user wins over the one computed from the payment term
const dueManual = ref(false);
const vendorReference = ref('');
const notes = ref('');
const lines = ref<EditableInvoiceLine[]>([
  {
    key: 1,
    lineKind: 'PRODUCT',
    productId: null,
    productName: null,
    description: '',
    quantity: 1,
    uomId: null,
    unitPrice: null,
    discountPercent: 0,
    taxCodeId: null,
    withholdingTaxCodeId: null,
    analyticDistribution: null,
  },
]);
const companyTaxes = useCompanyTaxes();
const analytic = useAnalyticAccounts();

const partners = ref<ContactListItemDto[]>([]);
const products = ref<ProductListItemDto[]>([]);
const uoms = ref<UomDto[]>([]);

const loading = ref(true);
const saving = ref(false);
const error = ref<string | null>(null);
const fieldErrors = ref<{ partner?: string }>({});
const lineErrors = ref<Record<number, string>>({});
const isDirty = ref(false);
const discardOpen = ref(false);
let pendingTarget: string | null = null;

const isLinked = computed(() => Boolean(existing.value && (existing.value.salesOrderId || existing.value.purchaseOrderId || existing.value.reversedInvoice || existing.value.isDownPayment)));

onMounted(async () => {
  try {
    if (isEdit.value) {
      const inv = await invoicingApi.getInvoice(id.value!);
      existing.value = inv;
      documentType.value = inv.documentType;
      partnerId.value = inv.partnerId;
      invoiceDate.value = inv.invoiceDate.slice(0, 10);
      dueDate.value = inv.dueDate?.slice(0, 10) ?? '';
      paymentTermId.value = inv.paymentTerm?.id ?? null;
      dueManual.value = true;
      vendorReference.value = inv.vendorReference ?? '';
      notes.value = inv.notes ?? '';
      lines.value = inv.lines.map((l, i) => ({
        key: i + 1,
        lineKind: l.lineKind,
        productId: l.productId,
        productName: l.productSkuSnapshot ? `[${l.productSkuSnapshot}] ${l.productNameSnapshot}` : l.productNameSnapshot,
        description: l.description ?? '',
        quantity: Number(l.quantity),
        uomId: l.uomId,
        unitPrice: Number(l.unitPrice),
        discountPercent: Number(l.discountPercent),
        taxCodeId: l.taxCodeId,
        withholdingTaxCodeId: l.withholdingTaxCodeId ?? null,
        analyticDistribution: l.analyticDistribution ?? null,
      }));
      if (inv.status !== 'DRAFT') error.value = 'Only draft documents can be edited. Use a credit note for corrections.';
    }
    const [, , c, p, u, terms] = await Promise.all([
      companyTaxes.load(isVendor.value ? 'PURCHASE' : 'SALE'),
      analytic.load(),
      contactsApiService.getContacts({ isActive: true, limit: 100, ...(isVendor.value ? { isVendor: true } : { isCustomer: true }) }),
      productsApiService.getProducts({ isActive: true, limit: 100 }),
      productsApiService.getUoms(),
      paymentTermsApi.list().catch(() => [] as PaymentTermDto[]),
    ]);
    paymentTerms.value = terms;
    partners.value = c.data;
    products.value = p.data;
    uoms.value = u;
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The form data could not be loaded';
  } finally {
    loading.value = false;
    setTimeout(() => (isDirty.value = false));
  }
});

watch([partnerId, invoiceDate, dueDate, paymentTermId, vendorReference, notes, lines], () => (isDirty.value = true), { deep: true });

const paymentTermOptions = computed(() => {
  const options = paymentTerms.value.map((t) => ({ value: t.id, title: t.name }));
  const stored = existing.value?.paymentTerm;
  if (stored && !options.some((o) => o.value === stored.id)) options.unshift({ value: stored.id, title: stored.name });
  return options;
});

function documentTotal(): number {
  return Number(
    companyTaxes.previewTotals(lines.value.map((l) => ({ quantity: l.quantity ?? 0, unitPrice: l.unitPrice ?? 0, discountPercent: l.discountPercent ?? 0, taxCodeId: l.taxCodeId, withholdingTaxCodeId: l.withholdingTaxCodeId }))).totalAmount ?? 0,
  );
}

/** Due date = the last installment date of the selected term, until the user types a due date. */
function applyTermDueDate() {
  if (dueManual.value || !paymentTermId.value || !invoiceDate.value) return;
  const term = paymentTerms.value.find((t) => t.id === paymentTermId.value);
  if (!term) return;
  const schedule = computePaymentSchedule(term, documentTotal() || 1, invoiceDate.value);
  const last = schedule[schedule.length - 1]?.dueDate;
  if (last) dueDate.value = last;
}
watch([paymentTermId, invoiceDate, lines], applyTermDueDate, { deep: true });
function onPaymentTermChange() {
  dueManual.value = false;
  applyTermDueDate();
}

const partnerCreditSummary = ref<ContactInvoicingSummaryDto | null>(null);
watch(
  [partnerId, isVendor],
  async ([pid, vendor]) => {
    partnerCreditSummary.value = null;
    if (!pid || vendor) return;
    try {
      partnerCreditSummary.value = await invoicingApi.getContactSummary(pid);
    } catch {
      partnerCreditSummary.value = null;
    }
  },
  { immediate: true },
);

const formatIdr = (amount: number) =>
  new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(amount);

const creditLimitWarning = computed(() => {
  if (isVendor.value) return null;
  const s = partnerCreditSummary.value;
  if (!s) return null;
  const limit = Number(s.creditLimit ?? 0);
  if (!Number.isFinite(limit) || limit <= 0) return null;
  const due = Number(s.receivableDue ?? 0);
  const currentTotal = Number(companyTaxes.previewTotals(lines.value.map((l) => ({ quantity: l.quantity ?? 0, unitPrice: l.unitPrice ?? 0, discountPercent: l.discountPercent ?? 0, taxCodeId: l.taxCodeId, withholdingTaxCodeId: l.withholdingTaxCodeId }))).totalAmount ?? 0);
  const projected = due + currentTotal;
  if (projected <= limit) return null;
  return { limit, due, currentTotal, projected };
});

const partnerOptions = computed(() => {
  const options = partners.value.map((c) => ({ value: c.id, title: c.name }));
  // Keep the stored partner selectable even if it falls outside the first page of contacts
  if (existing.value && !options.some((o) => o.value === existing.value!.partnerId)) {
    options.unshift({ value: existing.value.partnerId, title: existing.value.partnerName });
  }
  return options;
});
const productOptions = computed(() => products.value.map((p) => ({ value: p.id, title: p.internalReference ? `[${p.internalReference}] ${p.name}` : p.name })));
function uomOptionsFor(productId: string | null) {
  const product = products.value.find((p) => p.id === productId);
  const base = uoms.value.find((u) => u.id === product?.baseUomId);
  return uoms.value.filter((u) => u.isActive && (!base || u.categoryId === base.categoryId)).map((u) => ({ value: u.id, title: `${u.name} (${u.symbol})` }));
}

let searchTimer: ReturnType<typeof setTimeout> | null = null;
function onSearchProducts(term: string) {
  if (searchTimer) clearTimeout(searchTimer);
  searchTimer = setTimeout(async () => {
    const res = await productsApiService.getProducts({ isActive: true, limit: 100, search: term || undefined });
    const known = new Map(products.value.map((p) => [p.id, p]));
    res.data.forEach((p) => known.set(p.id, p));
    products.value = Array.from(known.values());
  }, 300);
}

/** A product's default tax, when this document may use it (active code of the right scope, PKP company). */
function defaultTax(id: string | null): string | null {
  return id && companyTaxes.codes.value.some((c) => c.id === id && c.isActive) ? id : null;
}

function onProductSelected(productId: string, key: number) {
  const p = products.value.find((x) => x.id === productId);
  if (!p) return;
  lines.value = lines.value.map((l) =>
    l.key === key ? { ...l, uomId: p.baseUomId, unitPrice: Number(isVendor.value ? p.purchasePrice : p.salePrice), taxCodeId: defaultTax(isVendor.value ? p.purchaseTaxCodeId : p.saleTaxCodeId) ?? l.taxCodeId } : l,
  );
}

function validate(): boolean {
  fieldErrors.value = {};
  lineErrors.value = {};
  if (!partnerId.value) fieldErrors.value.partner = isVendor.value ? 'Select a vendor' : 'Select a customer';
  for (const l of lines.value) {
    if (l.lineKind === 'DOWN_PAYMENT_DEDUCTION') continue;
    if (!isLinked.value && !l.productId && !l.description.trim()) lineErrors.value[l.key] = 'Select a product or enter a description';
    else if (!l.quantity || l.quantity <= 0) lineErrors.value[l.key] = 'Quantity must be greater than 0';
    else if (l.unitPrice === null || l.unitPrice < 0) lineErrors.value[l.key] = 'Unit price cannot be empty or negative';
  }
  if (Object.keys(lineErrors.value).length) error.value = 'Check the highlighted document lines.';
  return Object.keys(fieldErrors.value).length === 0 && Object.keys(lineErrors.value).length === 0;
}

async function save() {
  error.value = null;
  if (!validate()) return;
  saving.value = true;
  const payloadLines = lines.value.map((l) =>
    l.lineKind === 'DOWN_PAYMENT_DEDUCTION'
      ? { quantity: 1, unitPrice: 0 } // server keeps deduction amounts
      : {
          productId: l.productId,
          description: l.description.trim() || null,
          quantity: l.quantity!,
          uomId: l.uomId,
          unitPrice: l.unitPrice!,
          discountPercent: l.discountPercent ?? 0,
          taxCodeId: l.taxCodeId,
          withholdingTaxCodeId: l.withholdingTaxCodeId,
          analyticDistribution: l.analyticDistribution ?? null,
        },
  );
  const header = {
    invoiceDate: new Date(invoiceDate.value).toISOString(),
    paymentTermId: paymentTermId.value,
    dueDate: dueDate.value ? new Date(dueDate.value).toISOString() : null,
    vendorReference: isVendor.value ? vendorReference.value.trim() || null : undefined,
    notes: notes.value.trim() || null,
  };
  try {
    const saved = isEdit.value
      ? await invoicingApi.updateInvoice(id.value!, { version: existing.value!.version, ...(isLinked.value ? {} : { partnerId: partnerId.value! }), ...header, lines: payloadLines })
      : await invoicingApi.createInvoice({ documentType: documentType.value as 'CUSTOMER_INVOICE' | 'VENDOR_BILL', partnerId: partnerId.value!, ...header, lines: payloadLines });
    isDirty.value = false;
    nav.openInvoice(saved);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The document could not be saved';
  } finally {
    saving.value = false;
  }
}

function cancel() {
  tabBack(() => {
    if (existing.value) nav.openInvoice(existing.value);
    else router.push(meta.value.listPath);
  });
}

const guardUnsaved = (to: RouteLocationNormalized) => {
  if (!isDirty.value) return true;
  pendingTarget = to.fullPath;
  discardOpen.value = true;
  return false;
};
onBeforeRouteLeave(guardUnsaved);
onBeforeRouteUpdate(guardUnsaved);

function confirmDiscard() {
  discardOpen.value = false;
  isDirty.value = false;
  const target = pendingTarget;
  pendingTarget = null;
  if (target) router.push(target);
}

function stayOnForm() {
  pendingTarget = null;
  const own = workspace.tabs.find((t) => t.path === route.fullPath);
  if (own) workspace.setActiveTab(own.id);
}
</script>

<template>
  <div class="fin-page pa-4 pa-md-6">
    <PageHeader
      :title="isEdit ? `Edit ${existing?.documentNumber ?? `draft ${meta.label.toLowerCase()}`}` : `New ${meta.label.toLowerCase()}`"
      subtitle="Drafts have no journal impact. The document number is assigned when it is posted."
    >
      <template #actions>
        <v-btn variant="outlined" class="text-none" :disabled="saving" @click="cancel">Discard</v-btn>
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="saving" :disabled="loading || (isEdit && existing?.status !== 'DRAFT')" @click="save">
          Save draft
        </v-btn>
      </template>
    </PageHeader>

    <LoadingState v-if="loading" :rows="4" :columns="3" />
    <template v-else>
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>
      <v-alert v-if="creditLimitWarning" type="warning" variant="tonal" density="compact" class="mb-4">
        <strong>Credit limit warning:</strong> Customer credit limit is {{ formatIdr(creditLimitWarning.limit) }}. Current receivable due is {{ formatIdr(creditLimitWarning.due) }}; with this invoice ({{ formatIdr(creditLimitWarning.currentTotal) }}), total exposure will be {{ formatIdr(creditLimitWarning.projected) }}.
      </v-alert>
      <v-alert v-if="isLinked" type="info" variant="tonal" density="compact" class="mb-4">
        This document comes from {{ existing?.originDocumentNumber ?? 'another document' }}. Products, units and partner are fixed; quantity, price and discount can be adjusted. Quantity limits are checked again when posting.
      </v-alert>

      <section class="form-card mb-4" aria-label="Document information">
        <div class="form-grid">
          <v-autocomplete
            v-model="partnerId"
            :items="partnerOptions"
            :label="isVendor ? 'Vendor *' : 'Customer *'"
            :disabled="isLinked"
            density="comfortable"
            variant="outlined"
            :error-messages="fieldErrors.partner"
          />
          <v-text-field v-if="isVendor" v-model="vendorReference" label="Vendor bill number" hint="External reference; a duplicate for the same vendor is rejected" persistent-hint density="comfortable" variant="outlined" maxlength="100" />
          <AppDatePicker v-model="invoiceDate" :label="isVendor ? 'Bill date' : 'Invoice date'" />
          <v-autocomplete
            v-model="paymentTermId"
            :items="paymentTermOptions"
            label="Payment term"
            clearable
            density="comfortable"
            variant="outlined"
            hide-details
            @update:model-value="onPaymentTermChange"
          />
          <AppDatePicker v-model="dueDate" label="Due date" @update:model-value="dueManual = true" />
        </div>
        <v-textarea v-model="notes" label="Notes" rows="2" auto-grow density="comfortable" variant="outlined" hide-details class="mt-2" />
      </section>

      <section class="form-card" aria-label="Document lines">
        <h2 class="section-title">Lines</h2>
        <InvoiceLinesEditor
          v-model="lines"
          :linked="isLinked"
          :product-options="productOptions"
          :uom-options-for="uomOptionsFor"
          :errors="lineErrors"
          :tax-codes="companyTaxes.codes.value"
          :withholding-tax-codes="companyTaxes.withholdingCodes.value"
          :analytic-accounts="analytic.accounts.value"
          @search-products="onSearchProducts"
          @product-selected="onProductSelected"
        />
      </section>
    </template>

    <ConfirmDialog
      v-model="discardOpen"
      title="Discard changes?"
      message="The changes to this document are not saved and will be lost."
      confirm-text="Discard changes"
      cancel-text="Stay here"
      color="error"
      icon="mdi-alert-outline"
      @confirm="confirmDiscard"
      @cancel="stayOnForm"
    />
  </div>
</template>

<style scoped>
.fin-page {
  background-color: var(--erp-background);
  min-height: 100%;
}

.form-card {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
  padding: 20px;
}

.form-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 12px 16px;
}

.section-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--erp-text-primary);
  margin: 0 0 12px;
}
</style>
