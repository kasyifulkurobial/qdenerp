<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useRoute } from 'vue-router';
import type { MrpResupplyResultDto, MrpSubcontractOverviewDto, MrpSubcontractRequirementDto } from '@nusa-erp/core-manifest';
import EmptyState from '@/components/common/EmptyState.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { useAuthStore } from '@/stores/auth';
import { inventoryApi } from '@/features/inventory/api/inventory.service';
import { manufacturingApi } from '@/features/manufacturing/manufacturing.service';
import { formatQty } from '@/features/pos/pos.meta';

const route = useRoute();
const auth = useAuthStore();
const openStock = useTabNavigation('inventory');
const canManage = computed(() => auth.hasPermission('manufacturing.orders.manage'));
const poId = computed(() => (route.query.po as string | undefined) ?? null);

const overview = ref<MrpSubcontractOverviewDto | null>(null);
const requirement = ref<MrpSubcontractRequirementDto | null>(null);
const locations = ref<Array<{ value: string; title: string }>>([]);
const loading = ref(true);
const busy = ref(false);
const error = ref<string | null>(null);
const sent = ref<MrpResupplyResultDto | null>(null);
const form = reactive({ bomId: null as string | null, subcontractorId: null as string | null, quantity: 1, sourceLocationId: null as string | null });

async function load() {
  loading.value = true;
  error.value = null;
  try {
    const [o, l, r] = await Promise.all([
      manufacturingApi.getSubcontractOverview(),
      inventoryApi.getLocations(),
      poId.value ? manufacturingApi.getSubcontractRequirements(poId.value) : Promise.resolve(null),
    ]);
    overview.value = o;
    requirement.value = r;
    // Components come from the company's own stock, never from a subcontractor's location
    locations.value = l.filter((x) => x.type === 'INTERNAL' && !x.code.startsWith('SUBCON/')).map((x) => ({ value: x.id, title: `${x.code} — ${x.name}` }));
    form.sourceLocationId ??= locations.value[0]?.value ?? null;
    form.bomId ??= o.recipes[0]?.bomId ?? null;
    if (!selected.value?.subcontractors.some((s) => s.partnerId === form.subcontractorId)) form.subcontractorId = selected.value?.subcontractors[0]?.partnerId ?? null;
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The subcontracting data could not be loaded';
  } finally {
    loading.value = false;
  }
}
onMounted(load);

const recipeOptions = computed(() => (overview.value?.recipes ?? []).map((r) => ({ value: r.bomId, title: `${r.code}: ${r.productName} (${r.subcontractors.map((x) => x.name).join(', ')})` })));
const selected = computed(() => overview.value?.recipes.find((r) => r.bomId === form.bomId) ?? null);
const vendorOptions = computed(() => (selected.value?.subcontractors ?? []).map((s) => ({ value: s.partnerId, title: s.name })));
const heldBy = computed(() => overview.value?.vendors.find((v) => v.partnerId === form.subcontractorId) ?? null);
function pickRecipe() {
  if (!selected.value?.subcontractors.some((s) => s.partnerId === form.subcontractorId)) form.subcontractorId = selected.value?.subcontractors[0]?.partnerId ?? null;
}

async function send(bomId: string, vendorId: string | null, quantity: number) {
  if (!form.sourceLocationId || !vendorId || !(quantity > 0)) {
    error.value = 'Choose the subcontractor, where the components come from and a quantity above 0';
    return;
  }
  busy.value = true;
  error.value = null;
  sent.value = null;
  try {
    sent.value = await manufacturingApi.resupply({ bomId, subcontractorId: vendorId, quantity, sourceLocationId: form.sourceLocationId });
    await load();
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The components could not be sent';
  } finally {
    busy.value = false;
  }
}
const heldQty = (productId: string) => {
  const h = heldBy.value?.held.find((x) => x.productId === productId);
  return `(${h ? formatQty(h.quantity) : 0} now at ${heldBy.value?.name ?? 'the subcontractor'})`;
};
const openTransfer = () => sent.value && openStock(`/inventory/operations/${sent.value.operationId}`, sent.value.documentNumber, 'mdi-swap-horizontal', 'operation', sent.value.operationId);
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Subcontracting" subtitle="Send components to a subcontractor. When the purchase receipt of the goods is validated, the components are consumed there and added to the cost of the goods.">
    </PageHeader>
    <LoadingState v-if="loading && !overview" :rows="3" :columns="3" />
    <EmptyState v-else-if="error && !overview" icon="mdi-alert-circle-outline" title="Subcontracting could not be loaded" :description="error" />
    <template v-else-if="overview">
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = null">{{ error }}</v-alert>
      <v-alert v-if="sent" type="success" variant="tonal" density="compact" class="mb-4">
        Sent in {{ sent.documentNumber }}: {{ sent.lines.map((l) => `${formatQty(l.quantity)} ${l.uomSymbol} ${l.productName}${l.lotNumber ? ` (lot ${l.lotNumber})` : ''}`).join(', ') }}.
        <v-btn size="small" variant="text" class="text-none" @click="openTransfer">Open the transfer</v-btn>
      </v-alert>

      <section v-if="requirement" class="wp-card mb-4" :aria-label="`Purchase order ${requirement.purchaseOrderNumber}`">
        <h2 class="wp-section-title">{{ requirement.purchaseOrderNumber }} · {{ requirement.vendorName }}</h2>
        <p v-if="requirement.lines.length === 0" class="wp-hint">No line of this order is subcontracted to this vendor.</p>
        <div v-for="l in requirement.lines" :key="l.lineId" class="req">
          <div class="req-head">
            <span class="wp-strong">{{ l.productName }}</span>
            <span class="wp-muted">&nbsp;·&nbsp;{{ formatQty(l.ordered) }} {{ l.uomSymbol }} ordered, {{ formatQty(l.received) }} received, {{ formatQty(l.remaining) }} to go · {{ l.bomCode }}</span>
          </div>
          <div class="wp-table-scroll">
            <table class="wp-table req-table">
              <thead><tr><th>Component</th><th>Needed for the rest</th><th>At the subcontractor</th><th>To send</th></tr></thead>
              <tbody>
                <tr v-for="c in l.components" :key="c.productId">
                  <td class="wp-strong">{{ c.productName }}</td>
                  <td>{{ formatQty(c.needed) }} {{ c.uomSymbol }}</td>
                  <td>{{ formatQty(c.atSubcontractor) }} {{ c.uomSymbol }}</td>
                  <td :class="{ short: Number(c.toSend) > 0 }">{{ formatQty(c.toSend) }} {{ c.uomSymbol }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div v-if="canManage && Number(l.remaining) > 0 && l.components.some((c) => Number(c.toSend) > 0)" class="wp-toolbar mt-2">
            <v-select v-model="form.sourceLocationId" :items="locations" label="Send from" density="compact" variant="outlined" hide-details style="max-width: 320px" />
            <v-btn color="primary" elevation="0" class="text-none" :loading="busy" @click="send(l.bomId, requirement.vendorId, Number(l.remaining))">Send components for {{ formatQty(l.remaining) }} {{ l.uomSymbol }}</v-btn>
          </div>
        </div>
      </section>

      <section class="wp-card mb-4" aria-label="Send components">
        <h2 class="wp-section-title">Send components</h2>
        <p v-if="overview.recipes.length === 0" class="wp-hint">There is no subcontract bill of materials yet. Create one under Bills of Materials with the type Subcontracting.</p>
        <template v-else>
          <div class="wp-form-grid">
            <v-select v-model="form.bomId" :items="recipeOptions" label="Subcontract recipe *" density="comfortable" variant="outlined" @update:model-value="pickRecipe" />
            <v-select v-model="form.subcontractorId" :items="vendorOptions" label="Send to *" density="comfortable" variant="outlined" />
            <v-text-field v-model.number="form.quantity" type="number" min="0" step="any" :label="`Finished goods to cover * (${selected?.uomSymbol ?? ''})`" density="comfortable" variant="outlined" />
            <v-select v-model="form.sourceLocationId" :items="locations" label="Components come from *" density="comfortable" variant="outlined" />
          </div>
          <div v-if="selected" class="mt-3">
            <div class="wp-muted">For {{ formatQty(form.quantity) }} {{ selected.uomSymbol }} of {{ selected.productName }} (the recipe makes {{ formatQty(selected.quantity) }} per run):</div>
            <ul class="comp">
              <li v-for="c in selected.components" :key="c.productId">{{ formatQty(Number(c.perRun) * (Number(form.quantity) / Number(selected.quantity))) }} {{ c.uomSymbol }} {{ c.productName }} <span class="wp-muted">{{ heldQty(c.productId) }}</span></li>
            </ul>
          </div>
          <div v-if="canManage" class="wp-toolbar mt-3">
            <v-spacer />
            <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-truck-delivery-outline" :loading="busy" :disabled="!form.bomId || !form.subcontractorId || !form.sourceLocationId" @click="send(form.bomId!, form.subcontractorId, Number(form.quantity))">Send components</v-btn>
          </div>
        </template>
      </section>

      <section class="wp-card" aria-label="At the subcontractors">
        <h2 class="wp-section-title">Held by each subcontractor</h2>
        <p v-if="overview.vendors.length === 0" class="wp-hint">No subcontractor yet.</p>
        <div v-for="v in overview.vendors" :key="v.partnerId" class="req">
          <div class="req-head"><span class="wp-strong">{{ v.name }}</span> <span v-if="v.locationCode" class="wp-muted wp-code">{{ v.locationCode }}</span></div>
          <p v-if="v.held.length === 0" class="wp-hint">Nothing is held there now.</p>
          <div v-else class="wp-table-scroll">
            <table class="wp-table req-table">
              <thead><tr><th>Product</th><th>Quantity</th></tr></thead>
              <tbody>
                <tr v-for="h in v.held" :key="h.productId"><td class="wp-strong">{{ h.productName }}</td><td>{{ formatQty(h.quantity) }} {{ h.uomSymbol }}</td></tr>
              </tbody>
            </table>
          </div>
        </div>
        <p class="wp-hint mt-2">This stock still belongs to the company and is counted in the stock report at each vendor's own location.</p>
      </section>
    </template>
  </div>
</template>

<style scoped>
.req {
  margin-bottom: 16px;
}

.req-head {
  margin-bottom: 8px;
}

.req-table {
  min-width: 0;
}

.comp {
  margin: 6px 0 0;
  padding-left: 20px;
  font-size: 13px;
}

.short {
  color: var(--erp-status-error);
  font-weight: 600;
}
</style>
