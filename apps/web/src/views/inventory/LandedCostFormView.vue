<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  LANDED_COST_SPLIT_LABELS,
  type LandedCostDetailDto,
  type LandedCostEligibleOperationDto,
  type LandedCostSplitMethod,
} from '@nusa-erp/core-manifest';
import LoadingState from '@/components/common/LoadingState.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import RecordHeader, { type RecordAction } from '@/components/common/RecordHeader.vue';
import type { SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import AppDatePicker from '@/components/common/AppDatePicker.vue';
import { useTabBack, useTabNavigation } from '@/composables/useTabNavigation';
import { useLeaveGuard } from '@/composables/useLeaveGuard';
import { landedCostsApi } from '@/features/inventory/api/landed-costs.service';
import { accountingApi } from '@/features/accounting/api/accounting.service';
import { productsApiService } from '@/features/products/products.service';
import { useInventoryNavigation } from '@/features/inventory/composables/useInventoryNavigation';
import { useAuthStore } from '@/stores/auth';

interface FormLine {
  key: number;
  productId: string | null;
  name: string;
  accountId: string | null;
  amount: number | null;
  splitMethod: LandedCostSplitMethod;
}

const route = useRoute();
const router = useRouter();
const nav = useInventoryNavigation();
const tabBack = useTabBack();
const auth = useAuthStore();

const id = computed(() => route.params.id as string | undefined);
const isNew = computed(() => !id.value);
const canManage = computed(() => auth.hasPermission('inventory.landed-costs.manage'));

const cost = ref<LandedCostDetailDto | null>(null);
const date = ref(new Date().toISOString().slice(0, 10));
const description = ref('');
const operationIds = ref<string[]>([]);
let nextKey = 1;
const blankLine = (): FormLine => ({ key: nextKey++, productId: null, name: '', accountId: null, amount: null, splitMethod: 'EQUAL' });
const lines = ref<FormLine[]>([blankLine()]);

const operations = ref<LandedCostEligibleOperationDto[]>([]);
const products = ref<Array<{ id: string; name: string; splitMethod: LandedCostSplitMethod | null }>>([]);
const accounts = ref<Array<{ value: string | null; title: string }>>([{ value: null, title: 'Default: 1310 Akrual Biaya Masuk (Clearing)' }]);

const loading = ref(true);
const busy = ref<'save' | 'compute' | 'validate' | 'cancel' | 'delete' | null>(null);
const error = ref<string | null>(null);
const notice = ref<string | null>(null);
const fieldError = ref<string | null>(null);
const isDirty = ref(false);
const discardOpen = ref(false);
const validateOpen = ref(false);
const cancelOpen = ref(false);
const deleteOpen = ref(false);
const guard = useLeaveGuard(isDirty, discardOpen);
const openInvoicing = useTabNavigation('invoicing');
const openAccounting = useTabNavigation('accounting');

const readonly = computed(() => !canManage.value || (cost.value !== null && cost.value.status !== 'DRAFT'));
const total = computed(() => lines.value.reduce((s, l) => s + (Number(l.amount) || 0), 0));
const splitItems = (Object.keys(LANDED_COST_SPLIT_LABELS) as LandedCostSplitMethod[]).map((m) => ({ value: m, title: LANDED_COST_SPLIT_LABELS[m] }));

const operationItems = computed(() => {
  const known = new Map(operations.value.map((o) => [o.id, o]));
  // Transfers already on the record stay selectable even when they are no longer offered
  for (const o of cost.value?.operations ?? []) if (!known.has(o.id)) known.set(o.id, { id: o.id, documentNumber: o.documentNumber, partnerName: o.partnerName, validatedAt: o.validatedAt, productSummary: '', value: '0' });
  return Array.from(known.values()).map((o) => ({ value: o.id, title: [o.documentNumber, o.partnerName, o.productSummary].filter(Boolean).join(' · ') }));
});

function load(c: LandedCostDetailDto) {
  cost.value = c;
  date.value = c.date;
  description.value = c.description ?? '';
  operationIds.value = c.operations.map((o) => o.id);
  lines.value = c.lines.length
    ? c.lines.map((l) => ({ key: nextKey++, productId: l.productId, name: l.name, accountId: l.accountId, amount: Number(l.amount), splitMethod: l.splitMethod }))
    : [blankLine()];
  setTimeout(() => (isDirty.value = false));
}

onMounted(async () => {
  try {
    const [ops, prods] = await Promise.all([
      landedCostsApi.eligibleOperations().catch(() => []),
      productsApiService.getProducts({ landedCostOk: true, isActive: true, limit: 100 }).catch(() => ({ data: [] as any[] })),
    ]);
    operations.value = ops;
    products.value = ((prods as any).data ?? []).map((p: any) => ({ id: p.id, name: p.name, splitMethod: p.landedCostSplitMethod ?? null }));
    // Posting accounts are optional: without Accounting the default clearing account is used
    accountingApi
      .getAccounts()
      .then((list) => {
        accounts.value = [accounts.value[0]!, ...list.filter((a) => a.isActive).map((a) => ({ value: a.id as string | null, title: `${a.code} ${a.name}` }))];
      })
      .catch(() => undefined);
    if (id.value) load(await landedCostsApi.get(id.value));
  } catch (e: any) {
    error.value = e?.message || 'The landed cost could not be loaded.';
  } finally {
    loading.value = false;
  }
});

watch([date, description, operationIds, lines], () => (isDirty.value = true), { deep: true });

const productItems = computed(() => products.value.map((p) => ({ value: p.id, title: p.name })));

function onProduct(line: FormLine, productId: string | null) {
  line.productId = productId;
  const p = products.value.find((x) => x.id === productId);
  if (p) {
    if (!line.name) line.name = p.name;
    if (p.splitMethod) line.splitMethod = p.splitMethod;
  }
}

function payload() {
  return {
    date: date.value,
    description: description.value.trim() || null,
    operationIds: operationIds.value,
    lines: lines.value.map((l) => ({ productId: l.productId, name: l.name.trim(), accountId: l.accountId, amount: Number(l.amount), splitMethod: l.splitMethod })),
  };
}

function validateForm(): boolean {
  fieldError.value = null;
  if (lines.value.some((l) => !l.name.trim() || !Number.isFinite(Number(l.amount)) || Number(l.amount) === 0)) {
    fieldError.value = 'Every cost line needs a description and an amount other than zero.';
    return false;
  }
  return true;
}

/** Saves the draft; returns the saved record, or null when validation or the request failed. */
async function save(): Promise<LandedCostDetailDto | null> {
  error.value = null;
  if (!validateForm()) return null;
  busy.value = 'save';
  try {
    const saved = cost.value ? await landedCostsApi.update(cost.value.id, { ...payload(), version: cost.value.version }) : await landedCostsApi.create(payload());
    isDirty.value = false;
    if (isNew.value) {
      nav.open(`/inventory/landed-costs/${saved.id}`, saved.documentNumber, 'mdi-truck-cargo-container', 'landed-cost', saved.id);
    } else {
      load(saved);
    }
    return saved;
  } catch (e: any) {
    error.value = e?.message || 'The landed cost could not be saved.';
    return null;
  } finally {
    busy.value = null;
  }
}

async function compute() {
  const saved = isDirty.value || isNew.value ? await save() : cost.value;
  if (!saved) return;
  busy.value = 'compute';
  error.value = null;
  try {
    load(await landedCostsApi.compute(saved.id));
    notice.value = 'The costs were split over the received products. Check the valuation adjustments, then validate.';
  } catch (e: any) {
    error.value = e?.message || 'The landed cost could not be computed.';
  } finally {
    busy.value = null;
  }
}

async function validatePost() {
  validateOpen.value = false;
  const saved = isDirty.value ? await save() : cost.value;
  if (!saved) return;
  busy.value = 'validate';
  error.value = null;
  try {
    load(await landedCostsApi.validate(saved.id, saved.version));
    notice.value = 'The landed cost is posted: stock value and the average cost are updated.';
  } catch (e: any) {
    error.value = e?.message || 'The landed cost could not be validated.';
  } finally {
    busy.value = null;
  }
}

async function cancelCost() {
  cancelOpen.value = false;
  if (!cost.value) return;
  busy.value = 'cancel';
  error.value = null;
  try {
    load(await landedCostsApi.cancel(cost.value.id, cost.value.version));
  } catch (e: any) {
    error.value = e?.message || 'The landed cost could not be cancelled.';
  } finally {
    busy.value = null;
  }
}

async function deleteCost() {
  deleteOpen.value = false;
  if (!cost.value) return;
  busy.value = 'delete';
  error.value = null;
  try {
    await landedCostsApi.remove(cost.value.id);
    isDirty.value = false;
    router.push('/inventory/landed-costs');
  } catch (e: any) {
    error.value = e?.message || 'The landed cost could not be deleted.';
  } finally {
    busy.value = null;
  }
}

const smartButtons = computed<SmartButtonItem[]>(() => {
  const c = cost.value;
  if (!c) return [];
  const items: SmartButtonItem[] = [];
  if (c.vendorBillId) {
    items.push({
      id: `bill-${c.vendorBillId}`,
      icon: 'mdi-file-document-outline',
      label: 'Vendor Bill',
      count: c.vendorBillNumber ?? 'Bill',
      onClick: () => openInvoicing(`/invoicing/bills/${c.vendorBillId}`, c.vendorBillNumber || 'Vendor Bill', 'mdi-file-document-outline', 'bill', c.vendorBillId!),
      module: 'invoicing',
      permission: 'invoicing.read',
    });
  }
  if (c.journalEntryId) {
    items.push({
      id: `je-${c.journalEntryId}`,
      icon: 'mdi-book-open-variant',
      label: 'Journal Entry',
      count: c.journalEntryNumber ?? 'STK',
      onClick: () => openAccounting(`/accounting/entries/${c.journalEntryId}`, c.journalEntryNumber || 'Journal Entry', 'mdi-book-open-variant', 'entry', c.journalEntryId!),
      module: 'accounting',
      permission: 'accounting.read',
    });
  }
  return items;
});

function leave() {
  tabBack(() => router.push('/inventory/landed-costs'));
}

function confirmDiscard() {
  if (guard.leave()) return;
  discardOpen.value = false;
  isDirty.value = false;
  leave();
}

const TONES = {
  POSTED: { label: 'Posted', color: 'var(--erp-status-success)', bg: 'var(--erp-status-success-bg)' },
  CANCELLED: { label: 'Cancelled', color: 'var(--erp-status-error)', bg: 'var(--erp-status-error-bg)' },
} as const;
const status = computed(() => (cost.value && cost.value.status !== 'DRAFT' ? TONES[cost.value.status] : null));
const steps = computed(() => (cost.value?.status === 'CANCELLED' ? [] : [{ key: 'DRAFT', label: 'Draft' }, { key: 'POSTED', label: 'Posted' }]));
const hasAdjustments = computed(() => (cost.value?.adjustments.length ?? 0) > 0);

const actions = computed<RecordAction[]>(() => {
  if (readonly.value) return [];
  const list: RecordAction[] = [];
  const needsSave = isDirty.value || isNew.value;
  if (needsSave) list.push({ id: 'save', label: 'Save', icon: 'mdi-content-save-outline', primary: !hasAdjustments.value || isNew.value, loading: busy.value === 'save', onClick: save });
  list.push({ id: 'compute', label: 'Compute', icon: 'mdi-calculator-variant-outline', primary: !needsSave && !hasAdjustments.value, loading: busy.value === 'compute', onClick: compute });
  if (!isNew.value) {
    list.push({ id: 'validate', label: 'Validate', icon: 'mdi-check-decagram-outline', primary: !needsSave && hasAdjustments.value, loading: busy.value === 'validate', onClick: () => (validateOpen.value = true) });
    list.push({ id: 'cancel', label: 'Cancel', icon: 'mdi-cancel', danger: true, onClick: () => (cancelOpen.value = true) });
    list.push({ id: 'delete', label: 'Delete', icon: 'mdi-delete-outline', danger: true, loading: busy.value === 'delete', onClick: () => (deleteOpen.value = true) });
  }
  return list;
});

const fmt = (v: string | number) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 2 }).format(Number(v));
const fmtDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { year: 'numeric', month: 'short', day: 'numeric' });
const fmtQty = (v: string) => new Intl.NumberFormat('id-ID', { maximumFractionDigits: 4 }).format(Number(v));
const adjustmentTotals = computed(() => {
  const a = cost.value?.adjustments ?? [];
  return { former: a.reduce((s, x) => s + Number(x.formerCost), 0), added: a.reduce((s, x) => s + Number(x.additionalCost), 0), final: a.reduce((s, x) => s + Number(x.finalCost), 0) };
});
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <LoadingState v-if="loading" :rows="4" :columns="3" />

    <template v-else>
      <RecordHeader
        v-if="cost"
        :title="cost.documentNumber"
        :subtitle="cost.vendorBillNumber ? `From vendor bill ${cost.vendorBillNumber}` : 'Additional costs spread over received products'"
        :status="status"
        :actions="actions"
        :smart-buttons="smartButtons"
        :steps="steps"
        :current-step="cost.status"
      />
      <PageHeader v-else title="New landed cost" subtitle="Freight, insurance or duty to add to the value of received products.">
        <template #actions>
          <v-btn variant="text" class="text-none" :disabled="busy !== null" @click="leave">Discard</v-btn>
          <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="busy === 'save'" @click="save">Save</v-btn>
        </template>
      </PageHeader>

      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = null">{{ error }}</v-alert>
      <v-alert v-if="notice" type="success" variant="tonal" density="compact" class="mb-4" closable @click:close="notice = null">{{ notice }}</v-alert>
      <v-alert v-if="cost?.status === 'POSTED'" type="info" variant="tonal" density="compact" class="mb-4">
        Posted{{ cost.journalEntryNumber ? ` as journal entry ${cost.journalEntryNumber}` : '' }}. A posted landed cost cannot be cancelled; create a landed cost with negative amounts to reverse it.
      </v-alert>

      <section v-if="readonly && cost" class="wp-card mb-4" aria-label="Landed cost details">
        <dl class="wp-facts">
          <div><dt>Date</dt><dd>{{ fmtDate(cost.date) }}</dd></div>
          <div><dt>Description</dt><dd>{{ cost.description || '—' }}</dd></div>
          <div v-if="cost.vendorBillNumber"><dt>Vendor bill</dt><dd>{{ cost.vendorBillNumber }}</dd></div>
          <div v-if="cost.journalEntryNumber"><dt>Journal entry</dt><dd><span class="wp-code">{{ cost.journalEntryNumber }}</span></dd></div>
          <div class="facts-wide">
            <dt>Transfers</dt>
            <dd>
              <span v-for="o in cost.operations" :key="o.id" class="transfer"><span class="wp-code">{{ o.documentNumber }}</span><span v-if="o.partnerName" class="wp-muted"> {{ o.partnerName }}</span></span>
              <span v-if="cost.operations.length === 0" class="wp-muted">None</span>
            </dd>
          </div>
        </dl>
      </section>

      <section v-else class="wp-card mb-4" aria-label="Landed cost details">
        <div class="wp-form-grid">
          <AppDatePicker v-model="date" label="Date" :disabled="readonly" />
          <v-text-field v-model="description" label="Description" density="comfortable" variant="outlined" :disabled="readonly" maxlength="2000" />
        </div>
        <v-autocomplete
          v-model="operationIds"
          :items="operationItems"
          label="Transfers"
          placeholder="Select the receipts these costs apply to"
          hint="Done receipts of products valued by average or FIFO cost"
          persistent-hint
          multiple
          chips
          closable-chips
          density="comfortable"
          variant="outlined"
          class="mt-3"
          :disabled="readonly"
        />
      </section>

      <section class="wp-card mb-4" aria-label="Additional costs">
        <h2 class="section-title">Additional costs</h2>
        <v-alert v-if="fieldError" type="error" variant="tonal" density="compact" class="mb-3" role="alert">{{ fieldError }}</v-alert>
        <div class="wp-table-scroll">
          <table class="wp-table cost-table">
            <colgroup>
              <col style="width: 240px" />
              <col style="min-width: 240px" />
              <col style="width: 170px" />
              <col style="width: 290px" />
              <col style="width: 160px" />
              <col v-if="!readonly" style="width: 56px" />
            </colgroup>
            <thead>
              <tr>
                <th>Product</th>
                <th>Description *</th>
                <th>Split method</th>
                <th>Account</th>
                <th class="wp-num">Cost *</th>
                <th v-if="!readonly"><span class="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(l, i) in lines" :key="l.key">
                <template v-if="readonly && cost && cost.lines[i]">
                  <td>{{ cost.lines[i]!.productName || '—' }}</td>
                  <td>{{ cost.lines[i]!.name }}</td>
                  <td>{{ LANDED_COST_SPLIT_LABELS[cost.lines[i]!.splitMethod] }}</td>
                  <td>{{ cost.lines[i]!.accountLabel }}</td>
                  <td class="wp-num">{{ fmt(cost.lines[i]!.amount) }}</td>
                </template>
                <template v-else>
                <td>
                  <v-autocomplete :model-value="l.productId" :items="productItems" placeholder="Landed cost product" clearable density="compact" variant="outlined" hide-details :disabled="readonly" :aria-label="`Product, line ${i + 1}`" @update:model-value="(v: string | null) => onProduct(l, v)" />
                </td>
                <td><v-text-field v-model="l.name" density="compact" variant="outlined" hide-details :disabled="readonly" maxlength="255" :aria-label="`Description, line ${i + 1}`" /></td>
                <td><v-select v-model="l.splitMethod" :items="splitItems" density="compact" variant="outlined" hide-details :disabled="readonly" :aria-label="`Split method, line ${i + 1}`" /></td>
                <td><v-select v-model="l.accountId" :items="accounts" density="compact" variant="outlined" hide-details :disabled="readonly" :aria-label="`Account, line ${i + 1}`" /></td>
                <td><v-text-field v-model.number="l.amount" type="number" step="0.01" density="compact" variant="outlined" hide-details :disabled="readonly" class="amount-field" :aria-label="`Cost, line ${i + 1}`" /></td>
                <td v-if="!readonly">
                  <v-btn icon="mdi-delete-outline" variant="text" size="small" color="error" :disabled="lines.length <= 1" aria-label="Delete line" @click="lines.splice(i, 1)" />
                </td>
                </template>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <td colspan="4">Total</td>
                <td class="wp-num">{{ fmt(readonly && cost ? cost.amountTotal : total) }}</td>
                <td v-if="!readonly" />
              </tr>
            </tfoot>
          </table>
        </div>
        <v-btn v-if="!readonly" variant="text" size="small" class="text-none mt-2" prepend-icon="mdi-plus" @click="lines.push(blankLine())">Add a line</v-btn>
        <p class="wp-hint mt-2">Negative amounts reverse an earlier landed cost. Without an account, the cost is credited to 1310 Akrual Biaya Masuk (Clearing), where vendor bills of landed cost products wait.</p>
      </section>

      <section v-if="cost" class="wp-card" aria-label="Valuation adjustments">
        <h2 class="section-title">Valuation adjustments</h2>
        <p v-if="!hasAdjustments" class="wp-muted">
          {{ readonly ? 'No adjustments were computed.' : 'Press Compute to see how each cost is split over the received products.' }}
        </p>
        <div v-else class="wp-table-scroll">
          <table class="wp-table">
            <thead>
              <tr>
                <th>Cost</th>
                <th>Product</th>
                <th>Transfer</th>
                <th class="wp-num">Quantity</th>
                <th class="wp-num">Original value</th>
                <th class="wp-num">Additional cost</th>
                <th class="wp-num">New value</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="a in cost.adjustments" :key="a.id">
                <td>{{ a.costLineName }}</td>
                <td>{{ a.productName }}</td>
                <td><span class="wp-code">{{ a.operationNumber }}</span></td>
                <td class="wp-num">{{ fmtQty(a.quantity) }}</td>
                <td class="wp-num">{{ fmt(a.formerCost) }}</td>
                <td class="wp-num wp-strong">{{ fmt(a.additionalCost) }}</td>
                <td class="wp-num">{{ fmt(a.finalCost) }}</td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <td colspan="4">Total</td>
                <td class="wp-num">{{ fmt(adjustmentTotals.former) }}</td>
                <td class="wp-num">{{ fmt(adjustmentTotals.added) }}</td>
                <td class="wp-num">{{ fmt(adjustmentTotals.final) }}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
    </template>

    <ConfirmDialog
      v-model="validateOpen"
      title="Validate this landed cost?"
      :message="`${fmt(cost?.amountTotal ?? total)} is added to the value of the received products and the stock valuation journal is posted. It can only be reversed with a negative landed cost.`"
      confirm-text="Validate"
      icon="mdi-check-decagram-outline"
      :loading="busy === 'validate'"
      @confirm="validatePost"
    />
    <ConfirmDialog
      v-model="cancelOpen"
      title="Cancel this landed cost?"
      message="The draft is cancelled and nothing is posted."
      confirm-text="Cancel landed cost"
      cancel-text="Keep it"
      color="error"
      icon="mdi-alert-outline"
      :loading="busy === 'cancel'"
      @confirm="cancelCost"
    />
    <ConfirmDialog
      v-model="deleteOpen"
      title="Delete this draft landed cost?"
      message="This draft landed cost will be permanently removed."
      confirm-text="Delete"
      cancel-text="Cancel"
      color="error"
      icon="mdi-delete-outline"
      :loading="busy === 'delete'"
      @confirm="deleteCost"
    />
    <ConfirmDialog
      v-model="discardOpen"
      title="Discard changes?"
      message="The changes to this landed cost are not saved and will be lost."
      confirm-text="Discard changes"
      cancel-text="Stay here"
      color="error"
      icon="mdi-alert-outline"
      @confirm="confirmDiscard"
    />
  </div>
</template>

<style scoped>
.section-title {
  margin: 0 0 12px;
  font-size: 15px;
  font-weight: 600;
}

.cost-table {
  min-width: 1000px;
  table-layout: fixed;
}

.facts-wide {
  grid-column: 1 / -1;
}

.transfer {
  display: inline-block;
  margin-right: 16px;
}

.transfer .wp-muted {
  margin-left: 6px;
}

.cost-table td {
  vertical-align: top;
}

.amount-field {
  min-width: 140px;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}

.wp-page :deep(button:focus-visible) {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
}
</style>
