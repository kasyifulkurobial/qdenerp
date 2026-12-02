<script setup lang="ts">
import { useLeaveGuard } from '@/composables/useLeaveGuard';
import { useTabBack } from '@/composables/useTabNavigation';
import { ref, computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { usePurchaseStore } from '@/stores/purchase';
import { useContactsStore } from '@/stores/contacts';
import { useWorkspaceStore } from '@/stores/workspace';
import PurchaseOrderLines, { type EditablePurchaseOrderLine } from './PurchaseOrderLines.vue';
import { useCompanyTaxes } from '@/features/taxes/useCompanyTaxes';
import { useAnalyticAccounts } from '@/composables/useAnalyticAccounts';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import AppDatePicker from '@/components/common/AppDatePicker.vue';
import { inventoryApi } from '@/features/inventory/api/inventory.service';
import { paymentTermsApi } from '@/features/invoicing/payment-terms.api';
import type {
  CreatePurchaseOrderPayload,
  PaymentTermDto,
  UpdatePurchaseOrderPayload,
  WarehouseDto,
} from '@nusa-erp/core-manifest';

const CURRENCY_OPTIONS = ['IDR', 'USD', 'SGD', 'EUR', 'JPY', 'CNY', 'MYR'];

const route = useRoute();
const router = useRouter();
const purchaseStore = usePurchaseStore();
const contactsStore = useContactsStore();
const workspaceStore = useWorkspaceStore();

const isEditMode = computed(() => !!route.params.id);
// A confirmed order can still be edited (lines, notes, reference, expected arrival); vendor, date, warehouse, payment term and currency are fixed
const loadedStatus = ref<string | null>(null);
const isConfirmedOrder = computed(() => loadedStatus.value === 'CONFIRMED');
const orderId = computed(() => route.params.id as string);

// Form State
const vendorId = ref<string>('');
const vendorReference = ref<string>('');
const orderDate = ref<string>(new Date().toISOString().substring(0, 10));
const expectedArrivalDate = ref<string>(
  new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().substring(0, 10),
);
const currencyCode = ref<string>('IDR');
/** Warehouse the goods are received into; empty = the default receiving warehouse */
const warehouseId = ref<string | null>(null);
const warehouses = ref<WarehouseDto[]>([]);
/** Payment terms carried onto generated vendor bills */
const paymentTermId = ref<string | null>(null);
const paymentTerms = ref<PaymentTermDto[]>([]);
const notes = ref<string>('');
const termsAndConditions = ref<string>(
  'Payment is processed once the order is received in full with the delivery note and an official invoice. Goods must match the agreed specifications.',
);
const lines = ref<EditablePurchaseOrderLine[]>([]);
const companyTaxes = useCompanyTaxes();

// Concurrency versioning
const version = ref<number>(1);
const documentNumber = ref<string>('');

// UI States
const isSubmitting = ref(false);
const isLoadingOrder = ref(isEditMode.value);
// The loaded vendor page may not include the order's vendor, so it is added from the order snapshot
const currentVendor = ref<{ id: string; name: string } | null>(null);
const formError = ref<string | null>(null);
const isDirty = ref(false);
const isHydrating = ref(false);
const isDiscardConfirmOpen = ref(false);
// Menu, tab and route changes ask before unsaved changes are lost
const leaveGuard = useLeaveGuard(isDirty, isDiscardConfirmOpen);

const analytic = useAnalyticAccounts();

onMounted(async () => {
  isHydrating.value = true;
  try {
    await Promise.all([
      companyTaxes.load('PURCHASE'),
      analytic.load(),
      inventoryApi.getWarehouses().then((w) => (warehouses.value = w.filter((x) => x.isActive))).catch(() => undefined),
      paymentTermsApi.list().then((t) => (paymentTerms.value = t.filter((x) => x.isActive))).catch(() => undefined),
    ]);
    // 1. Fetch vendors
    if (contactsStore.contacts.length === 0) {
      await contactsStore.fetchContacts({ isVendor: true, isActive: true, limit: 100 });
    }

    // 2. If Edit mode, load order
    if (isEditMode.value) {
      isLoadingOrder.value = true;
      try {
        const existing = await purchaseStore.fetchOrderById(orderId.value);
        if (existing) {
          documentNumber.value = existing.documentNumber;
          vendorId.value = existing.vendorId;
          currentVendor.value = { id: existing.vendorId, name: existing.vendorNameSnapshot };
          vendorReference.value = existing.vendorReference || '';
          orderDate.value = existing.orderDate.substring(0, 10);
          expectedArrivalDate.value = existing.expectedArrivalDate
            ? existing.expectedArrivalDate.substring(0, 10)
            : '';
          currencyCode.value = existing.currencyCode || 'IDR';
          warehouseId.value = existing.warehouseId ?? null;
          paymentTermId.value = existing.paymentTermId ?? null;
          notes.value = existing.notes || '';
          termsAndConditions.value = existing.termsAndConditions || '';
          version.value = existing.version;
          loadedStatus.value = existing.status;

          lines.value = existing.lines.map((l) => ({
            id: l.id,
            productId: l.productId,
            productNameSnapshot: l.productNameSnapshot,
            productSkuSnapshot: l.productSkuSnapshot,
            description: l.description || '',
            quantity: Number(l.quantity),
            uomId: l.uomId,
            uomNameSnapshot: l.uomNameSnapshot,
            unitPrice: Number(l.unitPrice),
            discountPercent: Number(l.discountPercent),
            leadTimeDays: l.leadTimeDays ? Number(l.leadTimeDays) : undefined,
            taxCodeId: l.taxCodeId,
            taxName: l.taxName,
            taxAmount: l.taxAmount,
            withholdingTaxCodeId: l.withholdingTaxCodeId ?? null,
            withholdingTaxName: l.withholdingTaxName ?? null,
            withholdingTaxAmount: l.withholdingTaxAmount,
            analyticDistribution: l.analyticDistribution ?? null,
          }));
        }
      } catch (err: any) {
        formError.value = err.message || 'The document could not be loaded for editing.';
      } finally {
        isLoadingOrder.value = false;
      }
    } else {
      // Initial empty line
      lines.value = [
        {
          productId: null,
          description: '',
          quantity: 1,
          uomId: '',
          unitPrice: 0,
          discountPercent: 0,
          leadTimeDays: 1,
          taxCodeId: null,
          withholdingTaxCodeId: null,
        },
      ];
    }
  } finally {
    isHydrating.value = false;
    isDirty.value = false;
  }
});

// Vendor Options
const vendorOptions = computed(() => {
  const options = contactsStore.contacts
    .filter((c) => c.isVendor)
    .map((c) => ({
      id: c.id,
      name: c.name,
      email: c.email || '',
      phone: c.phone || c.mobile || '',
      displayName: c.email ? `${c.name} (${c.email})` : c.name,
    }));
  const current = currentVendor.value;
  if (current && !options.some((o) => o.id === current.id)) {
    options.unshift({ id: current.id, name: current.name, email: '', phone: '', displayName: current.name });
  }
  return options;
});

// Live totals matching the server's calculation (lines, DPP nilai lain, PPN, PPh)
const totals = computed(() => companyTaxes.previewTotals(lines.value));

function formatMoney(amount: number): string {
  const curr = (currencyCode.value || 'IDR').toUpperCase();
  try {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: curr,
      maximumFractionDigits: curr === 'IDR' ? 0 : 2,
    }).format(amount);
  } catch {
    return `${curr} ${amount.toLocaleString('id-ID')}`;
  }
}

function onFormChanged() {
  if (!isHydrating.value) isDirty.value = true;
}

function handleDiscard() {
  if (isDirty.value) {
    isDiscardConfirmOpen.value = true;
  } else {
    navigateBack();
  }
}

function confirmDiscard() {
  if (leaveGuard.leave()) return;
  isDirty.value = false;
  isDiscardConfirmOpen.value = false;
  navigateBack();
}

const tabBack = useTabBack();
function navigateBack() {
  tabBack(() => router.push(isEditMode.value ? `/purchase/orders/${orderId.value}` : '/purchase/orders'));
}

async function handleSave() {
  formError.value = null;

  if (!vendorId.value) {
    formError.value = 'Select a vendor';
    return;
  }

  if (lines.value.length === 0) {
    formError.value = 'Add at least one line';
    return;
  }

  // Validate each line
  for (let i = 0; i < lines.value.length; i++) {
    const l = lines.value[i];
    if (!l) continue;
    if (!l.productId && !(l.description || '').trim()) {
      formError.value = `Line ${i + 1}: a product or description is required`;
      return;
    }
    if (!l.uomId) {
      formError.value = `Line ${i + 1}: select a unit of measure`;
      return;
    }
    if (Number(l.quantity) <= 0) {
      formError.value = `Line ${i + 1}: quantity must be greater than 0`;
      return;
    }
    if (Number(l.unitPrice) < 0) {
      formError.value = `Line ${i + 1}: unit price cannot be negative`;
      return;
    }
  }

  isSubmitting.value = true;

  try {
    if (isEditMode.value) {
      const payload: UpdatePurchaseOrderPayload = {
        version: version.value,
        vendorId: vendorId.value,
        // Send null explicitly so clearing an existing optional field clears it on the server
        vendorReference: vendorReference.value.trim() || null,
        orderDate: orderDate.value,
        expectedArrivalDate: expectedArrivalDate.value || null,
        warehouseId: warehouseId.value ?? null,
        paymentTermId: paymentTermId.value ?? null,
        currencyCode: currencyCode.value || 'IDR',
        notes: notes.value.trim() || null,
        termsAndConditions: termsAndConditions.value.trim() || null,
        lines: lines.value.map((l) => ({
          // The id of an existing line: a confirmed order is edited line by line
          ...(isConfirmedOrder.value && l.id ? { id: l.id } : {}),
          productId: l.productId,
          description: l.description.trim() || null,
          quantity: Number(l.quantity),
          uomId: l.uomId,
          unitPrice: Number(l.unitPrice),
          discountPercent: Number(l.discountPercent) || 0,
          leadTimeDays: l.leadTimeDays ?? 1,
          taxCodeId: l.taxCodeId ?? null,
          withholdingTaxCodeId: l.withholdingTaxCodeId ?? null,
          analyticDistribution: l.analyticDistribution ?? null,
        })),
      };

      const updated = await purchaseStore.updateOrder(orderId.value, payload);
      isDirty.value = false;

      workspaceStore.openTab({
        moduleId: 'purchase',
        viewId: 'order-detail',
        recordId: updated.id,
        title: updated.documentNumber,
        icon: 'mdi-file-document-outline',
        path: `/purchase/orders/${updated.id}`,
        closable: true,
      });
      router.push(`/purchase/orders/${updated.id}`);
    } else {
      const payload: CreatePurchaseOrderPayload = {
        vendorId: vendorId.value,
        vendorReference: vendorReference.value.trim() || undefined,
        orderDate: orderDate.value,
        expectedArrivalDate: expectedArrivalDate.value || undefined,
        warehouseId: warehouseId.value ?? null,
        paymentTermId: paymentTermId.value ?? null,
        currencyCode: currencyCode.value || 'IDR',
        notes: notes.value.trim() || undefined,
        termsAndConditions: termsAndConditions.value.trim() || undefined,
        lines: lines.value.map((l) => ({
          productId: l.productId,
          description: l.description.trim() || undefined,
          quantity: Number(l.quantity),
          uomId: l.uomId,
          unitPrice: Number(l.unitPrice),
          discountPercent: Number(l.discountPercent) || 0,
          leadTimeDays: l.leadTimeDays ?? 1,
          taxCodeId: l.taxCodeId ?? null,
          withholdingTaxCodeId: l.withholdingTaxCodeId ?? null,
          analyticDistribution: l.analyticDistribution ?? null,
        })),
      };

      const created = await purchaseStore.createOrder(payload);
      isDirty.value = false;

      workspaceStore.openTab({
        moduleId: 'purchase',
        viewId: 'order-detail',
        recordId: created.id,
        title: created.documentNumber,
        icon: 'mdi-file-document-outline',
        path: `/purchase/orders/${created.id}`,
        closable: true,
      });
      router.push(`/purchase/orders/${created.id}`);
    }
  } catch (err: any) {
    formError.value = err.message || 'The purchase document could not be saved';
  } finally {
    isSubmitting.value = false;
  }
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader
      :title="isEditMode ? `Edit ${documentNumber || 'purchase document'}` : 'New RFQ'"
      :subtitle="isConfirmedOrder ? 'A confirmed order can still change: quantities, lines and notes.' : 'A request for quotation to a vendor. Once confirmed, it becomes a purchase order.'"
    >
      <template #actions>
        <v-btn variant="outlined" class="text-none" :disabled="isSubmitting" @click="handleDiscard">Discard</v-btn>
        <v-btn
          color="primary"
          elevation="0"
          prepend-icon="mdi-content-save-outline"
          class="text-none"
          :loading="isSubmitting"
          :disabled="isLoadingOrder"
          @click="handleSave"
        >
          {{ isConfirmedOrder ? 'Save changes' : 'Save' }}
        </v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="isConfirmedOrder" type="info" variant="tonal" density="compact" class="mb-4">
      This order is confirmed. Changing a quantity or adding a line updates the open receipt and what is left to bill; a quantity cannot go below what is
      already received or billed, and such a line cannot be removed.
    </v-alert>

    <v-alert v-if="formError" type="error" variant="tonal" density="compact" closable class="mb-4" @click:close="formError = null">
      {{ formError }}
    </v-alert>

    <LoadingState v-if="isLoadingOrder" :rows="4" :columns="3" />

    <div v-else class="wp-card">
      <section class="wp-doc-section" aria-labelledby="po-partner">
        <h2 id="po-partner" class="wp-doc-section-title">Vendor and dates</h2>
        <div class="wp-form-grid">
          <v-autocomplete
            v-model="vendorId"
            :disabled="isConfirmedOrder"
            :items="vendorOptions"
            item-title="displayName"
            item-value="id"
            label="Vendor *"
            variant="outlined"
            density="comfortable"
            hide-details="auto"
            @update:model-value="onFormChanged"
          />
          <v-text-field
            v-model="vendorReference"
            label="Vendor reference"
            hint="Quotation or document number from the vendor"
            persistent-hint
            variant="outlined"
            density="comfortable"
            clearable
            @update:model-value="onFormChanged"
          />
          <AppDatePicker
            v-model="orderDate"
            label="Document date *"
            :disabled="isConfirmedOrder"
            required
            @update:model-value="onFormChanged"
          />
          <AppDatePicker
            v-model="expectedArrivalDate"
            label="Expected arrival"
            @update:model-value="onFormChanged"
          />
          <v-autocomplete
            v-model="warehouseId"
            :disabled="isConfirmedOrder"
            :items="warehouses"
            item-title="name"
            item-value="id"
            label="Deliver to"
            hint="Warehouse that receives the goods; empty uses the default one"
            persistent-hint
            variant="outlined"
            density="comfortable"
            clearable
            @update:model-value="onFormChanged"
          />
          <v-autocomplete
            v-if="paymentTerms.length > 0"
            v-model="paymentTermId"
            :disabled="isConfirmedOrder"
            :items="paymentTerms"
            item-title="name"
            item-value="id"
            label="Payment terms"
            hint="Carried onto generated vendor bills to compute due date"
            persistent-hint
            variant="outlined"
            density="comfortable"
            clearable
            @update:model-value="onFormChanged"
          />
          <v-select
            v-model="currencyCode"
            :disabled="isConfirmedOrder"
            :items="CURRENCY_OPTIONS"
            label="Currency"
            variant="outlined"
            density="comfortable"
            hide-details="auto"
            @update:model-value="onFormChanged"
          />
        </div>
      </section>

      <section class="wp-doc-section" aria-labelledby="po-lines">
        <h2 id="po-lines" class="wp-doc-section-title">Lines</h2>
        <PurchaseOrderLines
          v-model="lines"
          :vendor-id="vendorId"
          :currency-code="currencyCode"
          :tax-codes="companyTaxes.codes.value"
          :withholding-codes="companyTaxes.withholdingCodes.value"
          :analytic-accounts="analytic.accounts.value"
          @update:model-value="onFormChanged"
        />
        <dl class="doc-totals">
          <div><dt>Subtotal</dt><dd>{{ formatMoney(Number(totals.subtotal)) }}</dd></div>
          <div v-if="Number(totals.discountTotal)"><dt>Discount</dt><dd>− {{ formatMoney(Number(totals.discountTotal)) }}</dd></div>
          <template v-if="Number(totals.taxTotal) || Number(totals.withholdingTaxTotal)">
            <div><dt>Untaxed amount</dt><dd>{{ formatMoney(Number(totals.untaxedTotal)) }}</dd></div>
          </template>
          <div v-if="Number(totals.taxTotal)"><dt>Input VAT (PPN)</dt><dd>{{ formatMoney(Number(totals.taxTotal)) }}</dd></div>
          <div v-if="Number(totals.withholdingTaxTotal)"><dt>Withholding tax (PPh)</dt><dd>− {{ formatMoney(Number(totals.withholdingTaxTotal)) }}</dd></div>
          <div class="grand"><dt>Total</dt><dd>{{ formatMoney(Number(totals.totalAmount)) }}</dd></div>
        </dl>
      </section>

      <section class="wp-doc-section" aria-labelledby="po-notes">
        <h2 id="po-notes" class="wp-doc-section-title">Notes and terms</h2>
        <div class="wp-form-grid">
          <v-textarea
            v-model="notes"
            label="Notes"
            hint="For example delivery instructions for the warehouse"
            persistent-hint
            variant="outlined"
            density="comfortable"
            rows="3"
            auto-grow
            @update:model-value="onFormChanged"
          />
          <v-textarea
            v-model="termsAndConditions"
            label="Terms and conditions"
            variant="outlined"
            density="comfortable"
            rows="3"
            auto-grow
            hide-details="auto"
            @update:model-value="onFormChanged"
          />
        </div>
      </section>
    </div>

    <ConfirmDialog
      v-model="isDiscardConfirmOpen"
      title="Discard changes?"
      message="The changes to this purchase document are not saved and will be lost."
      confirm-text="Discard changes"
      cancel-text="Keep editing"
      color="error"
      icon="mdi-alert-outline"
      @confirm="confirmDiscard"
    />
  </div>
</template>

<style scoped>
.wp-form-grid {
  gap: 16px;
  align-items: start;
}

.doc-totals {
  margin: 16px 0 0 auto;
  max-width: 360px;
}

.doc-totals div {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  padding: 4px 0;
  font-size: 13px;
  color: var(--erp-text-secondary);
}

.doc-totals dd {
  margin: 0;
  font-variant-numeric: tabular-nums;
  color: var(--erp-text-primary);
}

.doc-totals .grand {
  border-top: 1px solid var(--erp-divider);
  padding-top: 8px;
  font-size: 14px;
  font-weight: 700;
}
</style>
