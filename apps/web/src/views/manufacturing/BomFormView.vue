<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { MrpBomDetailDto, MrpBomRevisionDto, MrpWorkCenterDto } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { useLeaveGuard } from '@/composables/useLeaveGuard';
import { useTabBack } from '@/composables/useTabNavigation';
import { useAuthStore } from '@/stores/auth';
import { contactsApiService } from '@/features/contacts/contacts.service';
import { useInventoryLookups } from '@/features/inventory/composables/useInventoryLookups';
import { manufacturingApi } from '@/features/manufacturing/manufacturing.service';
import { formatIdr } from '@/features/invoicing/invoicing.meta';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const tabBack = useTabBack();
const lookups = useInventoryLookups();
const id = computed(() => (route.params.id as string | undefined) ?? null);
const isNew = computed(() => !id.value || id.value === 'new');
const canManage = computed(() => auth.hasPermission('manufacturing.boms.manage'));

const loading = ref(true);
const saving = ref(false);
const error = ref<string | null>(null);
const dirty = ref(false);
const discardOpen = ref(false);
const leaveGuard = useLeaveGuard(dirty, discardOpen);
const detail = ref<MrpBomDetailDto | null>(null);
const workCenters = ref<MrpWorkCenterDto[]>([]);

interface LineRow { componentId: string | null; quantity: number; uomId: string | null }
interface OpRow { name: string; workCenterId: string | null; minutes: number }
interface ByRow { productId: string | null; quantity: number; uomId: string | null; costShare: number }
const form = reactive({ code: '', productId: null as string | null, quantity: 1, uomId: null as string | null, notes: '', isActive: true, type: 'NORMAL' as 'NORMAL' | 'PHANTOM' | 'SUBCONTRACT', makeToOrder: false, autoResupply: false });
const isKit = computed(() => form.type === 'PHANTOM');
const isSub = computed(() => form.type === 'SUBCONTRACT');
// Kits and subcontract recipes have no operations or by-products: nothing is built here
const noWork = computed(() => isKit.value || isSub.value);
const subcontractorIds = ref<string[]>([]);
const vendors = ref<Array<{ value: string; title: string }>>([]);
const revisions = ref<MrpBomRevisionDto[]>([]);
const restoring = ref<string | null>(null);
const lines = ref<LineRow[]>([{ componentId: null, quantity: 1, uomId: null }]);
const operations = ref<OpRow[]>([]);
const byProducts = ref<ByRow[]>([]);

onMounted(async () => {
  try {
    const [wc, vendorPage] = await Promise.all([manufacturingApi.getWorkCenters(), contactsApiService.getContacts({ isVendor: true, isActive: true, limit: 100 }).catch(() => ({ data: [] as Array<{ id: string; name: string }> })), lookups.load()]);
    workCenters.value = wc.filter((w) => w.isActive);
    vendors.value = vendorPage.data.map((c) => ({ value: c.id, title: c.name }));
    if (!isNew.value) {
      const b = await manufacturingApi.getBom(id.value!);
      detail.value = b;
      Object.assign(form, { code: b.code, productId: b.productId, quantity: Number(b.quantity), uomId: b.uomId, notes: b.notes ?? '', isActive: b.isActive, type: b.type, makeToOrder: b.makeToOrder, autoResupply: b.autoResupply });
      revisions.value = await manufacturingApi.getBomRevisions(b.id).catch(() => []);
      lines.value = b.lines.map((l) => ({ componentId: l.componentId, quantity: Number(l.quantity), uomId: l.uomId }));
      operations.value = b.operations.map((o) => ({ name: o.name, workCenterId: o.workCenterId, minutes: Number(o.minutes) }));
      byProducts.value = b.byProducts.map((x) => ({ productId: x.productId, quantity: Number(x.quantity), uomId: x.uomId, costShare: Number(x.costShare) }));
      subcontractorIds.value = b.subcontractors.map((x) => x.partnerId);
      for (const x of b.subcontractors) if (!vendors.value.some((v) => v.value === x.partnerId)) vendors.value.push({ value: x.partnerId, title: x.partnerName });
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The bill of materials could not be loaded';
  } finally {
    loading.value = false;
    dirty.value = false;
  }
});

const touch = () => (dirty.value = true);

async function restore(r: MrpBomRevisionDto) {
  if (!detail.value || dirty.value) return;
  restoring.value = r.id;
  error.value = null;
  try {
    const b = await manufacturingApi.restoreBomRevision(detail.value.id, r.id);
    detail.value = b;
    Object.assign(form, { code: b.code, productId: b.productId, quantity: Number(b.quantity), uomId: b.uomId, notes: b.notes ?? '', isActive: b.isActive, type: b.type, makeToOrder: b.makeToOrder, autoResupply: b.autoResupply });
    lines.value = b.lines.map((l) => ({ componentId: l.componentId, quantity: Number(l.quantity), uomId: l.uomId }));
    operations.value = b.operations.map((o) => ({ name: o.name, workCenterId: o.workCenterId, minutes: Number(o.minutes) }));
    byProducts.value = b.byProducts.map((x) => ({ productId: x.productId, quantity: Number(x.quantity), uomId: x.uomId, costShare: Number(x.costShare) }));
    subcontractorIds.value = b.subcontractors.map((x) => x.partnerId);
    revisions.value = await manufacturingApi.getBomRevisions(b.id).catch(() => []);
    dirty.value = false;
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The revision could not be restored';
  } finally {
    restoring.value = null;
  }
}
// Products of the saved recipe stay selectable even when they are not in the first page of products
const productOptions = computed(() => {
  const options = [...lookups.productOptions.value];
  const known = new Set(options.map((o) => o.value));
  const d = detail.value;
  if (d) {
    for (const [value, title] of [[d.productId, d.productName] as const, ...d.lines.map((l) => [l.componentId, l.componentName] as const), ...d.byProducts.map((x) => [x.productId, x.productName] as const)]) {
      if (!known.has(value)) {
        known.add(value);
        options.push({ value, title });
      }
    }
  }
  return options;
});
const wcOptions = computed(() => workCenters.value.map((w) => ({ value: w.id, title: `${w.name} (${formatIdr(w.costPerHour)}/h)` })));
function pickProduct(p: string | null) {
  touch();
  form.uomId = p ? (lookups.uomOptionsFor(p)[0]?.value ?? null) : null;
}
function pickComponent(row: LineRow, p: string | null) {
  touch();
  row.uomId = p ? (lookups.uomOptionsFor(p)[0]?.value ?? null) : null;
}
const addLine = () => {
  lines.value.push({ componentId: null, quantity: 1, uomId: null });
  touch();
};
const addOp = () => {
  operations.value.push({ name: '', workCenterId: workCenters.value[0]?.id ?? null, minutes: 30 });
  touch();
};
const addBy = () => {
  byProducts.value.push({ productId: null, quantity: 1, uomId: null, costShare: 0 });
  touch();
};
function pickBy(row: ByRow, p: string | null) {
  touch();
  row.uomId = p ? (lookups.uomOptionsFor(p)[0]?.value ?? null) : null;
}
const removeBy = (i: number) => {
  byProducts.value.splice(i, 1);
  touch();
};
const shareTotal = computed(() => byProducts.value.reduce((a, x) => a + (Number(x.costShare) || 0), 0));
const removeLine = (i: number) => {
  lines.value.splice(i, 1);
  touch();
};
const removeOp = (i: number) => {
  operations.value.splice(i, 1);
  touch();
};

async function save() {
  error.value = null;
  if (!form.code.trim() || !form.productId || !form.uomId || !(Number(form.quantity) > 0)) {
    error.value = 'Enter the reference, the finished product, the quantity it makes and its unit';
    return;
  }
  if (lines.value.length === 0 || lines.value.some((l) => !l.componentId || !l.uomId || !(Number(l.quantity) > 0))) {
    error.value = 'Every component needs a product, a unit and a quantity above 0';
    return;
  }
  if (isSub.value && subcontractorIds.value.length === 0) {
    error.value = 'Choose at least one subcontractor';
    return;
  }
  if (!noWork.value && operations.value.some((o) => !o.name.trim() || !o.workCenterId)) {
    error.value = 'Every operation needs a name and a work center';
    return;
  }
  if (byProducts.value.some((x) => !x.productId || !x.uomId || !(Number(x.quantity) > 0))) {
    error.value = 'Every by-product needs a product, a unit and a quantity above 0';
    return;
  }
  if (shareTotal.value >= 100) {
    error.value = 'The cost shares of the by-products must stay below 100%: the finished product carries the rest';
    return;
  }
  saving.value = true;
  try {
    const payload = {
      code: form.code.trim(),
      productId: form.productId,
      quantity: Number(form.quantity),
      uomId: form.uomId,
      notes: form.notes.trim() || null,
      isActive: form.isActive,
      type: form.type,
      makeToOrder: noWork.value ? false : form.makeToOrder,
      autoResupply: isSub.value ? form.autoResupply : false,
      ...(isSub.value ? { subcontractorIds: subcontractorIds.value } : {}),
      ...(detail.value ? { version: detail.value.version } : {}),
      lines: lines.value.map((l) => ({ componentId: l.componentId!, quantity: Number(l.quantity), uomId: l.uomId! })),
      operations: noWork.value ? [] : operations.value.map((o) => ({ name: o.name.trim(), workCenterId: o.workCenterId!, minutes: Number(o.minutes) })),
      byProducts: noWork.value ? [] : byProducts.value.map((x) => ({ productId: x.productId!, quantity: Number(x.quantity), uomId: x.uomId!, costShare: Number(x.costShare) || 0 })),
    };
    detail.value = isNew.value ? await manufacturingApi.createBom(payload) : await manufacturingApi.updateBom(id.value!, payload);
    dirty.value = false;
    router.push('/manufacturing/boms');
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The bill of materials could not be saved';
  } finally {
    saving.value = false;
  }
}

const discard = () => (dirty.value ? (discardOpen.value = true) : tabBack(() => router.push('/manufacturing/boms')));
function confirmDiscard() {
  if (leaveGuard.leave()) return;
  dirty.value = false;
  discardOpen.value = false;
  tabBack(() => router.push('/manufacturing/boms'));
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader :title="isNew ? 'New bill of materials' : form.code || 'Bill of materials'" subtitle="Quantities are for one run of the recipe; manufacturing orders scale them.">
      <template #actions>
        <v-btn variant="outlined" class="text-none" :disabled="saving" @click="discard">Discard</v-btn>
        <v-btn v-if="canManage" color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="saving" :disabled="loading" @click="save">Save</v-btn>
      </template>
    </PageHeader>
    <LoadingState v-if="loading" :rows="3" :columns="3" />
    <template v-else>
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>
      <section class="wp-card mb-4" aria-label="Product">
        <h2 class="wp-section-title">Product</h2>
        <div class="wp-form-grid">
          <v-text-field v-model="form.code" label="Reference *" placeholder="BOM-ROTI-001" maxlength="50" density="comfortable" variant="outlined" :readonly="!canManage" @update:model-value="touch" />
          <v-autocomplete v-model="form.productId" :items="productOptions" label="Finished product *" density="comfortable" variant="outlined" :readonly="!canManage" @update:search="lookups.searchProducts" @update:model-value="pickProduct" />
          <v-text-field v-model.number="form.quantity" type="number" min="0" step="any" label="Quantity made *" density="comfortable" variant="outlined" :readonly="!canManage" @update:model-value="touch" />
          <v-select v-model="form.uomId" :items="lookups.uomOptionsFor(form.productId)" label="Unit *" density="comfortable" variant="outlined" :readonly="!canManage" @update:model-value="touch" />
          <v-text-field v-model="form.notes" label="Notes" maxlength="1000" density="comfortable" variant="outlined" :readonly="!canManage" @update:model-value="touch" />
          <v-select v-model="form.type" :items="[{ value: 'NORMAL', title: 'Manufactured product' }, { value: 'PHANTOM', title: 'Kit (never built; its components are used)' }, { value: 'SUBCONTRACT', title: 'Subcontracting (built by a vendor)' }]" label="Type *" density="comfortable" variant="outlined" :readonly="!canManage || Boolean(detail)" @update:model-value="touch" />
          <v-autocomplete v-if="isSub" v-model="subcontractorIds" :items="vendors" label="Subcontractors *" multiple chips closable-chips density="comfortable" variant="outlined" :readonly="!canManage" @update:model-value="touch" />
          <v-switch v-if="isSub" v-model="form.autoResupply" label="Send components when a purchase order is confirmed" color="primary" inset hide-details :disabled="!canManage" @update:model-value="touch" />
          <v-switch v-if="!noWork" v-model="form.makeToOrder" label="Make to order" color="primary" inset hide-details :disabled="!canManage" @update:model-value="touch" />
          <v-switch v-model="form.isActive" label="Active" color="primary" inset hide-details :disabled="!canManage" @update:model-value="touch" />
        </div>
      </section>

      <section class="wp-card mb-4" aria-label="Components">
        <h2 class="wp-section-title">Components</h2>
        <div v-for="(l, i) in lines" :key="`l${i}`" class="row">
          <v-autocomplete v-model="l.componentId" :items="productOptions" label="Component *" density="compact" variant="outlined" hide-details :readonly="!canManage" @update:search="lookups.searchProducts" @update:model-value="pickComponent(l, $event)" />
          <v-text-field v-model.number="l.quantity" type="number" min="0" step="any" label="Quantity *" density="compact" variant="outlined" hide-details :readonly="!canManage" @update:model-value="touch" />
          <v-select v-model="l.uomId" :items="lookups.uomOptionsFor(l.componentId)" label="Unit *" density="compact" variant="outlined" hide-details :readonly="!canManage" @update:model-value="touch" />
          <v-btn v-if="canManage" icon="mdi-close" size="small" variant="text" :aria-label="`Remove component ${i + 1}`" @click="removeLine(i)" />
        </div>
        <v-btn v-if="canManage" variant="text" color="primary" class="text-none mt-2" prepend-icon="mdi-plus" @click="addLine">Add a component</v-btn>
      </section>

      <v-alert v-if="isSub" type="info" variant="tonal" density="compact" class="mb-4">Components are sent to the subcontractor (Subcontracting screen). When the purchase receipt of the goods from one of these vendors is validated, the components for the quantity received are consumed there and added to the receipt value: the goods cost the vendor's price plus the components.</v-alert>
      <v-alert v-if="form.makeToOrder && !noWork" type="info" variant="tonal" density="compact" class="mb-4">Confirming a sales order for this product opens a draft manufacturing order for the quantity sold.</v-alert>
      <section v-if="!noWork" class="wp-card mb-4" aria-label="Operations">
        <h2 class="wp-section-title">Operations</h2>
        <p v-if="operations.length === 0" class="wp-hint">No operations: the cost of the finished goods is only its components. Add one to include labor or machine time.</p>
        <div v-for="(o, i) in operations" :key="`o${i}`" class="row">
          <v-text-field v-model="o.name" label="Operation *" placeholder="Mix and bake" maxlength="100" density="compact" variant="outlined" hide-details :readonly="!canManage" @update:model-value="touch" />
          <v-select v-model="o.workCenterId" :items="wcOptions" label="Work center *" density="compact" variant="outlined" hide-details :readonly="!canManage" no-data-text="Create a work center first" @update:model-value="touch" />
          <v-text-field v-model.number="o.minutes" type="number" min="0" step="any" label="Minutes per run *" density="compact" variant="outlined" hide-details :readonly="!canManage" @update:model-value="touch" />
          <v-btn v-if="canManage" icon="mdi-close" size="small" variant="text" :aria-label="`Remove operation ${i + 1}`" @click="removeOp(i)" />
        </div>
        <v-btn v-if="canManage" variant="text" color="primary" class="text-none mt-2" prepend-icon="mdi-plus" @click="addOp">Add an operation</v-btn>
      </section>

      <section v-if="!noWork" class="wp-card mb-4" aria-label="By-products">
        <h2 class="wp-section-title">By-products</h2>
        <p v-if="byProducts.length === 0" class="wp-hint">Other goods that come out of the same run (bran from milling, offcuts). Each takes a share of the run's cost; the finished product carries the rest.</p>
        <div v-for="(x, i) in byProducts" :key="`b${i}`" class="row row4">
          <v-autocomplete v-model="x.productId" :items="productOptions" label="By-product *" density="compact" variant="outlined" hide-details :readonly="!canManage" @update:search="lookups.searchProducts" @update:model-value="pickBy(x, $event)" />
          <v-text-field v-model.number="x.quantity" type="number" min="0" step="any" label="Quantity *" density="compact" variant="outlined" hide-details :readonly="!canManage" @update:model-value="touch" />
          <v-select v-model="x.uomId" :items="lookups.uomOptionsFor(x.productId)" label="Unit *" density="compact" variant="outlined" hide-details :readonly="!canManage" @update:model-value="touch" />
          <v-text-field v-model.number="x.costShare" type="number" min="0" max="99.99" step="any" label="Cost share (%)" density="compact" variant="outlined" hide-details :readonly="!canManage" @update:model-value="touch" />
          <v-btn v-if="canManage" icon="mdi-close" size="small" variant="text" :aria-label="`Remove by-product ${i + 1}`" @click="removeBy(i)" />
        </div>
        <p v-if="byProducts.length" class="wp-hint mt-1">The finished product carries {{ Math.max(0, 100 - shareTotal).toFixed(2) }}% of the cost.</p>
        <v-btn v-if="canManage" variant="text" color="primary" class="text-none mt-2" prepend-icon="mdi-plus" @click="addBy">Add a by-product</v-btn>
      </section>

      <section v-if="detail && revisions.length" class="wp-card mb-4" aria-label="Revisions">
        <h2 class="wp-section-title">Revisions (now revision {{ detail.revision }})</h2>
        <div class="wp-table-scroll">
          <table class="wp-table">
            <thead><tr><th>Revision</th><th>Saved over on</th><th>By</th><th>Components</th><th /></tr></thead>
            <tbody>
              <tr v-for="r in revisions" :key="r.id">
                <td class="wp-strong">{{ r.revision }}</td>
                <td>{{ new Date(r.createdAt).toLocaleString('en-GB') }}</td>
                <td>{{ r.createdByName ?? '—' }}</td>
                <td>{{ r.componentCount }}{{ r.operationCount ? `, ${r.operationCount} operation(s)` : '' }}</td>
                <td><v-btn v-if="canManage" size="small" variant="outlined" class="text-none" :loading="restoring === r.id" :disabled="dirty || Boolean(restoring)" @click="restore(r)">Restore as new revision</v-btn></td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="wp-hint mt-2">Orders keep the revision they were planned with; restoring never deletes the history.</p>
      </section>

      <section v-if="detail" class="wp-card" aria-label="Cost">
        <h2 class="wp-section-title">Cost at current prices (as last saved)</h2>
        <dl class="wp-facts">
          <div><dt>Components</dt><dd>{{ formatIdr(detail.materialCost) }}</dd></div>
          <div v-if="detail.type === 'SUBCONTRACT'"><dt>Vendor price</dt><dd>{{ Number(detail.serviceCost) ? formatIdr(detail.serviceCost) : 'None set' }}</dd></div>
          <div v-else><dt>Operations</dt><dd>{{ formatIdr(detail.laborCost) }}</dd></div>
          <div><dt>Per run</dt><dd class="wp-strong">{{ formatIdr(detail.totalCost) }}</dd></div>
          <div><dt>Per unit made</dt><dd class="wp-strong">{{ formatIdr(detail.unitCost) }}</dd></div>
        </dl>
        <p class="wp-hint mt-2">Components use the average cost of the product (its purchase price while no stock has been received){{ detail.type === 'SUBCONTRACT' ? ', and the vendor price is the cheapest valid Vendor Price of the subcontractors (Purchase > Vendor Prices)' : '' }}. The real cost is fixed when an order is done.</p>
      </section>
    </template>
    <ConfirmDialog v-model="discardOpen" title="Discard changes?" message="The bill of materials is not saved." confirm-text="Discard changes" cancel-text="Stay here" color="error" icon="mdi-alert-outline" @confirm="confirmDiscard" />
  </div>
</template>

<style scoped>
.row4 {
  grid-template-columns: minmax(180px, 3fr) minmax(100px, 1fr) minmax(120px, 1.2fr) minmax(110px, 1fr) 40px !important;
}

.row {
  display: grid;
  grid-template-columns: minmax(180px, 3fr) minmax(110px, 1fr) minmax(130px, 1.2fr) 40px;
  gap: 12px;
  align-items: center;
  margin-bottom: 10px;
}

@media (max-width: 720px) {
  .row {
    grid-template-columns: 1fr 1fr;
  }
}
</style>
