<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { ContactListItemDto, GarmentModelDetailDto } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import RecordHeader, { type RecordAction } from '@/components/common/RecordHeader.vue';
import type { SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';
import { contactsApiService } from '@/features/contacts/contacts.service';
import { garmentApi } from '@/features/garment/garment.service';
import { formatIdr } from '@/features/invoicing/invoicing.meta';

const route = useRoute();
const auth = useAuthStore();
const workspace = useWorkspaceStore();
const openTab = useTabNavigation('garment');
const openSales = useTabNavigation('sales');
const openProducts = useTabNavigation('products');

const m = ref<GarmentModelDetailDto | null>(null);
const loading = ref(true);
const error = ref<string | null>(null);
const notice = ref<string | null>(null);
const customers = ref<ContactListItemDto[]>([]);
const customerId = ref<string | null>(null);
const notes = ref('');
const confirmOpen = ref(false);
const busy = ref(false);

/** Matrix state: one quantity per (colour, size) cell and an optional unit price per size. */
const qty = ref<Record<string, number>>({});
const sizePrice = ref<Record<string, number | null>>({});
const cellKey = (color: string | null, size: string) => `${color ?? '-'}:${size}`;

async function load() {
  loading.value = true;
  try {
    m.value = await garmentApi.getModel(route.params.id as string);
    workspace.updateTabTitle(`garment:model:${m.value.id}`, m.value.name);
    error.value = null;
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The model could not be loaded';
  } finally {
    loading.value = false;
  }
}
watch(() => route.params.id, (id) => id && route.name === 'garment-model' && load(), { immediate: true });
onMounted(async () => {
  customers.value = (await contactsApiService.getContacts({ isActive: true, isCustomer: true, limit: 100 }).catch(() => ({ data: [] as ContactListItemDto[] }))).data;
});

const cell = (color: string | null, size: string) => m.value?.matrix.cells.find((c) => c.colorValueId === color && c.sizeValueId === size) ?? null;
const unitPrice = (color: string | null, size: string) => {
  const override = sizePrice.value[size];
  return override !== null && override !== undefined && !Number.isNaN(override) ? override : Number(cell(color, size)?.salePrice ?? 0);
};
const rowQty = (color: string | null) => (m.value?.matrix.sizes ?? []).reduce((s, sz) => s + (qty.value[cellKey(color, sz.valueId)] || 0), 0);
const colQty = (size: string) => (m.value?.matrix.colors ?? []).reduce((s, c) => s + (qty.value[cellKey(c.valueId, size)] || 0), 0);
const totalQty = computed(() => (m.value?.matrix.colors ?? []).reduce((s, c) => s + rowQty(c.valueId), 0));
// Preview with the server's rounding per line; the quotation is priced by the server
const totalCents = computed(() =>
  (m.value?.matrix.colors ?? []).reduce(
    (s, c) => s + (m.value?.matrix.sizes ?? []).reduce((t, sz) => t + Math.round(unitPrice(c.valueId, sz.valueId) * 100) * (qty.value[cellKey(c.valueId, sz.valueId)] || 0), 0),
    0,
  ),
);

/** Spreadsheet-style keyboard: arrows move between cells, Enter moves down. */
const grid = ref<HTMLElement | null>(null);
function move(e: KeyboardEvent, r: number, c: number) {
  const delta: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], Enter: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
  const d = delta[e.key];
  if (!d) return;
  e.preventDefault();
  const next = grid.value?.querySelector<HTMLInputElement>(`input[data-r="${r + d[0]}"][data-c="${c + d[1]}"]`);
  next?.focus();
  next?.select();
}

function setQty(key: string, raw: string) {
  const n = Math.max(0, Math.floor(Number(raw) || 0));
  qty.value = { ...qty.value, [key]: n };
}

const problem = computed(() => {
  if (!customerId.value) return 'Select a customer';
  if (totalQty.value <= 0) return 'Enter a quantity for at least one size';
  if (Object.values(sizePrice.value).some((p) => p !== null && p !== undefined && p < 0)) return 'A size price cannot be negative';
  return null;
});

let requestKey: string | null = null;
async function submit() {
  if (!m.value || problem.value) return;
  busy.value = true;
  error.value = notice.value = null;
  requestKey ??= crypto.randomUUID();
  try {
    const cells = m.value.matrix.cells.filter((c) => c.productId && (qty.value[cellKey(c.colorValueId, c.sizeValueId)] || 0) > 0).map((c) => ({ productId: c.productId!, quantity: qty.value[cellKey(c.colorValueId, c.sizeValueId)]! }));
    const sizePrices = Object.entries(sizePrice.value).filter(([, v]) => v !== null && v !== undefined && !Number.isNaN(v)).map(([sizeValueId, v]) => ({ sizeValueId, unitPrice: v! }));
    const res = await garmentApi.createMatrixOrder(m.value.id, { requestKey, customerId: customerId.value!, notes: notes.value.trim() || null, cells, sizePrices });
    requestKey = null;
    qty.value = {};
    notice.value = `Quotation ${res.documentNumber} created: ${Number(res.totalQuantity)} pcs, ${formatIdr(res.totalAmount)}.`;
    await load();
    await nextTick();
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The quotation could not be created';
  } finally {
    busy.value = false;
    confirmOpen.value = false;
  }
}

const openSalesOrder = (id: string, number: string | null) => openSales(`/sales/orders/${id}`, number ?? 'Quotation', 'mdi-cart-outline', 'order-detail', id);
const ordersSection = ref<HTMLElement | null>(null);
/** One order opens its form; the Sales list cannot be filtered by model, so several scroll to the in-page list. */
function openOrders() {
  const orders = m.value?.salesOrders ?? [];
  if (orders.length === 1) return openSalesOrder(orders[0]!.id, orders[0]!.documentNumber);
  ordersSection.value?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
const smartButtons = computed<SmartButtonItem[]>(() =>
  m.value
    ? [
        { id: `gm-so-${m.value.id}`, icon: 'mdi-cart-outline', label: 'Sales Orders', count: m.value.salesOrders.length, onClick: openOrders, module: 'sales', permission: 'sales.read' },
        { id: `gm-wo-${m.value.id}`, icon: 'mdi-factory', label: 'Work Orders', count: m.value.workOrderCount, onClick: () => openTab(`/garment/work-orders?modelId=${m.value!.id}`, 'Work Orders', 'mdi-factory', 'work-orders', `modelId=${m.value!.id}`) },
        { id: `gm-tpl-${m.value.id}`, icon: 'mdi-shape-plus-outline', label: 'Variants', count: m.value.variantCount, onClick: () => openProducts(`/products/templates/${m.value!.templateId}`, m.value!.templateName, 'mdi-shape-plus-outline', 'template', m.value!.templateId), module: 'products', permission: 'products.read' },
      ]
    : [],
);

const actions = computed<RecordAction[]>(() => {
  const model = m.value;
  if (!model || !auth.hasPermission('garment.production.manage')) return [];
  return [
    { id: 'work-order', label: 'New work order', icon: 'mdi-factory', onClick: () => openTab(`/garment/work-orders/new?modelId=${model.id}`, 'New Work Order', 'mdi-plus-box-outline', 'work-order-new', `modelId=${model.id}`) },
  ];
});
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <LoadingState v-if="loading && !m" :rows="5" :columns="6" />
    <EmptyState v-else-if="error && !m" icon="mdi-alert-circle-outline" title="The model could not be loaded" :description="error" />
    <template v-else-if="m">
      <RecordHeader
        :title="`${m.code}, ${m.name}`"
        :subtitle="`${m.templateName}, ${m.sizeAttributeName}${m.colorAttributeName ? ` × ${m.colorAttributeName}` : ''}`"
        :actions="actions"
        :smart-buttons="smartButtons"
      />
      <v-alert v-if="notice" type="success" variant="tonal" density="compact" class="mb-4" closable @click:close="notice = null">{{ notice }}</v-alert>
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = null">{{ error }}</v-alert>

      <section class="wp-card mb-4" aria-label="Size matrix">
        <h2 class="wp-section-title">Size matrix</h2>
        <EmptyState v-if="m.matrix.sizes.length === 0" icon="mdi-grid" title="No variants yet" description="Create the variants on the product template first." />
        <template v-else>
          <div ref="grid" class="wp-table-scroll">
            <table class="wp-table matrix">
              <thead>
                <tr>
                  <th>{{ m.colorAttributeName ?? '' }}</th>
                  <th v-for="s in m.matrix.sizes" :key="s.valueId" class="wp-num">{{ s.name }}</th>
                  <th class="wp-num">Total</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(c, r) in m.matrix.colors" :key="c.valueId ?? 'all'">
                  <td class="wp-strong">{{ c.name }}</td>
                  <td v-for="(s, ci) in m.matrix.sizes" :key="s.valueId" class="wp-num">
                    <input
                      v-if="cell(c.valueId, s.valueId)?.productId"
                      class="cell"
                      inputmode="numeric"
                      :value="qty[cellKey(c.valueId, s.valueId)] || ''"
                      :data-r="r"
                      :data-c="ci"
                      :aria-label="`${c.name} size ${s.name}`"
                      placeholder="0"
                      @input="setQty(cellKey(c.valueId, s.valueId), ($event.target as HTMLInputElement).value)"
                      @keydown="move($event, r, ci)"
                      @focus="($event.target as HTMLInputElement).select()"
                    />
                    <span v-else class="wp-muted" title="Variant not created yet">—</span>
                  </td>
                  <td class="wp-num wp-strong">{{ rowQty(c.valueId) }}</td>
                </tr>
              </tbody>
              <tfoot>
                <tr>
                  <td>Total</td>
                  <td v-for="s in m.matrix.sizes" :key="s.valueId" class="wp-num">{{ colQty(s.valueId) }}</td>
                  <td class="wp-num">{{ totalQty }}</td>
                </tr>
                <tr class="price-row">
                  <td>Price / pcs</td>
                  <td v-for="s in m.matrix.sizes" :key="s.valueId" class="wp-num">
                    <input
                      class="cell price"
                      type="number"
                      min="0"
                      step="0.01"
                      :value="sizePrice[s.valueId] ?? ''"
                      :placeholder="m.matrix.cells.find((x) => x.sizeValueId === s.valueId && x.salePrice)?.salePrice ?? ''"
                      :aria-label="`Price for size ${s.name}`"
                      @input="sizePrice[s.valueId] = ($event.target as HTMLInputElement).value === '' ? null : Number(($event.target as HTMLInputElement).value)"
                    />
                  </td>
                  <td class="wp-num">{{ formatIdr(totalCents / 100) }}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p class="wp-hint mt-2">Arrow keys and Enter move between cells. An empty size price uses the variant sales price. The server calculates the final total.</p>
          <div v-if="auth.hasPermission('garment.orders.create') && auth.hasPermission('sales.create')" class="order-row mt-3">
            <v-autocomplete v-model="customerId" :items="customers.map((c) => ({ value: c.id, title: c.name }))" label="Customer *" density="comfortable" variant="outlined" hide-details />
            <v-text-field v-model="notes" label="Order notes" density="comfortable" variant="outlined" hide-details maxlength="2000" />
            <v-btn color="primary" elevation="0" size="large" class="text-none" prepend-icon="mdi-cart-plus" :disabled="Boolean(problem)" :title="problem ?? undefined" @click="confirmOpen = true">Create quotation</v-btn>
          </div>
        </template>
      </section>

      <section v-if="m.salesOrders.length" ref="ordersSection" class="wp-card" aria-label="Orders from the matrix">
        <h2 class="wp-section-title">Orders from the matrix</h2>
        <button v-for="s in m.salesOrders" :key="s.id" type="button" class="so" @click="openSalesOrder(s.id, s.documentNumber)">
          <span class="wp-code">{{ s.documentNumber }}</span> <span class="wp-muted">{{ s.status }}, {{ new Date(s.createdAt).toLocaleDateString('en-GB') }}</span>
        </button>
      </section>

      <ConfirmDialog
        v-model="confirmOpen"
        title="Create a sales quotation?"
        :message="`${totalQty} pcs, estimated ${formatIdr(totalCents / 100)}. The quotation is created as a draft in Sales; confirm and deliver it from there.`"
        confirm-text="Create quotation"
        icon="mdi-cart-plus"
        :loading="busy"
        @confirm="submit"
      />
    </template>
  </div>
</template>

<style scoped>
.matrix {
  min-width: 0;
  width: auto;
}

.matrix th,
.matrix td {
  min-width: 76px;
}

.cell {
  width: 64px;
  padding: 6px 8px;
  text-align: right;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-sm);
  font: inherit;
  font-variant-numeric: tabular-nums;
  color: var(--erp-text-primary);
  background-color: var(--erp-surface);
}

.cell.price {
  width: 96px;
}

.cell:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 1px;
}

.price-row td {
  font-weight: 400 !important;
}

.order-row {
  display: grid;
  grid-template-columns: minmax(220px, 1fr) minmax(220px, 1fr) auto;
  gap: 12px;
  align-items: center;
}

@media (max-width: 720px) {
  .order-row {
    grid-template-columns: 1fr;
  }
}

.so {
  display: block;
  width: 100%;
  padding: 8px 0;
  text-align: left;
  background: none;
  border: none;
  border-top: 1px solid var(--erp-divider);
  cursor: pointer;
}

.so:hover {
  background-color: var(--erp-hover);
}

.so:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: -2px;
}
</style>
