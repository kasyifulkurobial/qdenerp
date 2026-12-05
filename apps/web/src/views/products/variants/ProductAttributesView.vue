<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { ProductAttributeDto, ProductAttributeValueDto } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { useRequest } from '@/composables/useRequest';
import { useAuthStore } from '@/stores/auth';
import { useProductsStore } from '@/stores/products';
import { variantsApi } from '@/features/products/variants.service';

const auth = useAuthStore();
const productsStore = useProductsStore();
const canCreate = computed(() => auth.hasPermission('products.create'));
const canUpdate = computed(() => auth.hasPermission('products.update'));
const canArchive = computed(() => auth.hasPermission('products.archive'));

const list = useRequest(() => variantsApi.getAttributes());
onMounted(() => list.run());

const columns: DataTableColumn[] = [
  { key: 'name', label: 'Attribute', width: '200px' },
  { key: 'values', label: 'Values (SKU code & price extra)' },
  { key: 'add', label: 'Add value', width: '390px' },
];

// New attribute: name + values typed as "Name:CODE, Name:CODE"
const name = ref('');
const valuesText = ref('');
const error = ref<string | null>(null);
const saving = ref(false);
const parsed = computed(() =>
  valuesText.value
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean)
    .map((v) => {
      const [n, c] = v.split(':').map((x) => x.trim());
      return { name: n!, code: (c || n!).replace(/[^A-Za-z0-9]/g, '').slice(0, 10).toUpperCase() };
    }),
);

async function create() {
  error.value = null;
  if (name.value.trim().length < 2 || parsed.value.length === 0) {
    error.value = 'Enter the attribute name and at least one value';
    return;
  }
  saving.value = true;
  try {
    list.data.value = await variantsApi.createAttribute({ name: name.value.trim(), values: parsed.value });
    name.value = valuesText.value = '';
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Could not create the attribute';
  } finally {
    saving.value = false;
  }
}

const newValue = ref<Record<string, { name: string; code: string; priceExtra: string }>>({});
const slot = (id: string) => (newValue.value[id] ??= { name: '', code: '', priceExtra: '' });

async function addValue(a: ProductAttributeDto) {
  const v = newValue.value[a.id];
  if (!v?.name.trim() || !v.code.trim()) return;
  error.value = null;
  const extraNum = v.priceExtra.trim() === '' ? 0 : Number(v.priceExtra);
  try {
    list.data.value = await variantsApi.addValue(a.id, {
      name: v.name.trim(),
      code: v.code.trim(),
      priceExtra: Number.isFinite(extraNum) ? extraNum : 0,
    });
    newValue.value[a.id] = { name: '', code: '', priceExtra: '' };
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Could not add the value';
  }
}

// Edit attribute dialog
const editAttrOpen = ref(false);
const editAttrId = ref('');
const editAttrName = ref('');
const editAttrBusy = ref(false);

function openEditAttribute(a: ProductAttributeDto) {
  editAttrId.value = a.id;
  editAttrName.value = a.name;
  editAttrOpen.value = true;
}

async function saveEditAttribute() {
  if (editAttrName.value.trim().length < 2) return;
  editAttrBusy.value = true;
  error.value = null;
  try {
    list.data.value = await variantsApi.updateAttribute(editAttrId.value, { name: editAttrName.value.trim() });
    editAttrOpen.value = false;
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Could not update attribute';
  } finally {
    editAttrBusy.value = false;
  }
}

// Edit value dialog
const editValOpen = ref(false);
const editValAttrId = ref('');
const editValId = ref('');
const editValName = ref('');
const editValCode = ref('');
const editValPriceExtra = ref<number>(0);
const editValBusy = ref(false);

function openEditValue(a: ProductAttributeDto, v: ProductAttributeValueDto) {
  editValAttrId.value = a.id;
  editValId.value = v.id;
  editValName.value = v.name;
  editValCode.value = v.code;
  editValPriceExtra.value = parseFloat(v.priceExtra || '0') || 0;
  editValOpen.value = true;
}

async function saveEditValue() {
  if (!editValName.value.trim() || !editValCode.value.trim()) return;
  editValBusy.value = true;
  error.value = null;
  try {
    list.data.value = await variantsApi.updateValue(editValAttrId.value, editValId.value, {
      name: editValName.value.trim(),
      code: editValCode.value.trim().toUpperCase(),
      priceExtra: Number(editValPriceExtra.value) || 0,
    });
    editValOpen.value = false;
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Could not update attribute value';
  } finally {
    editValBusy.value = false;
  }
}

// Delete attribute or value confirmation
const deleteOpen = ref(false);
const deleteTarget = ref<{ kind: 'attr'; attr: ProductAttributeDto } | { kind: 'val'; attr: ProductAttributeDto; val: ProductAttributeValueDto } | null>(null);
const deleteBusy = ref(false);

function askDeleteAttribute(attr: ProductAttributeDto) {
  deleteTarget.value = { kind: 'attr', attr };
  deleteOpen.value = true;
}

function askDeleteValue(attr: ProductAttributeDto, val: ProductAttributeValueDto) {
  deleteTarget.value = { kind: 'val', attr, val };
  deleteOpen.value = true;
}

async function confirmDelete() {
  if (!deleteTarget.value) return;
  deleteBusy.value = true;
  error.value = null;
  try {
    if (deleteTarget.value.kind === 'attr') {
      list.data.value = await variantsApi.deleteAttribute(deleteTarget.value.attr.id);
    } else {
      list.data.value = await variantsApi.deleteValue(deleteTarget.value.attr.id, deleteTarget.value.val.id);
    }
    deleteOpen.value = false;
    deleteTarget.value = null;
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Could not delete';
    deleteOpen.value = false;
  } finally {
    deleteBusy.value = false;
  }
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Variant Attributes" subtitle="Size, colour, material and the like. Value codes build the variant SKU, and price extra adds to the variant sales price." />
    <v-alert v-if="error || list.error.value" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = null">
      {{ error || list.error.value }}
    </v-alert>

    <section v-if="canCreate" class="wp-card mb-4" aria-label="New attribute">
      <h2 class="wp-section-title">New attribute</h2>
      <div class="wp-form-grid">
        <v-text-field v-model="name" label="Attribute name *" placeholder="Size" density="comfortable" variant="outlined" maxlength="60" />
        <v-text-field v-model="valuesText" label="Values *" placeholder="S, M, L, XL  or  Red:RED, Blue:BLU" hint="Separate with commas; optionally Name:CODE" persistent-hint density="comfortable" variant="outlined" />
      </div>
      <div class="wp-toolbar mt-3">
        <span class="wp-muted">{{ parsed.map((v) => `${v.name} (${v.code})`).join(', ') }}</span>
        <v-spacer />
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-plus" :loading="saving" @click="create">Save attribute</v-btn>
      </div>
    </section>

    <DataTable
      :columns="columns"
      :rows="list.data.value ?? []"
      :loading="list.loading.value"
      hide-pagination
      :clickable-rows="false"
      empty-icon="mdi-format-list-checks"
      empty-title="No attributes yet"
      empty-description="Create attributes such as Size or Colour before creating a variant template."
    >
      <template #cell:name="{ item }"><span class="wp-strong">{{ item.name }}</span></template>
      <template #cell:values="{ item }">
        <span v-for="v in item.values" :key="v.id" class="chip">
          <span>{{ v.name }}</span>
          <span class="wp-muted ml-1">{{ v.code }}</span>
          <span v-if="v.priceExtra && Number(v.priceExtra) !== 0" class="price-extra ml-1">
            {{ Number(v.priceExtra) > 0 ? '+' : '' }}{{ productsStore.formatIDR(v.priceExtra) }}
          </span>
          <button
            v-if="canUpdate"
            type="button"
            class="chip-btn"
            :aria-label="`Edit ${v.name}`"
            title="Edit value"
            @click="openEditValue(item, v)"
          >
            <v-icon icon="mdi-pencil-outline" size="13" />
          </button>
          <button
            v-if="canArchive"
            type="button"
            class="chip-btn chip-btn--danger"
            :aria-label="`Delete ${v.name}`"
            title="Delete value"
            @click="askDeleteValue(item, v)"
          >
            <v-icon icon="mdi-close" size="13" />
          </button>
        </span>
      </template>
      <template #cell:add="{ item }">
        <div v-if="canCreate" class="add">
          <input v-model="slot(item.id).name" class="mini" placeholder="Name" :aria-label="`New ${item.name} value`" maxlength="60" />
          <input v-model="slot(item.id).code" class="mini code" placeholder="Code" :aria-label="`New ${item.name} value code`" maxlength="10" />
          <input
            v-model="slot(item.id).priceExtra"
            class="mini extra"
            type="number"
            placeholder="+Price"
            :aria-label="`Extra price for ${item.name}`"
            @keydown.enter="addValue(item)"
          />
          <v-btn size="small" variant="outlined" color="primary" class="text-none" @click="addValue(item)">Add</v-btn>
        </div>
      </template>
      <template v-if="canUpdate || canArchive" #actions="{ item }">
        <v-tooltip v-if="canUpdate" text="Rename attribute" location="top">
          <template #activator="{ props: tip }">
            <v-btn v-bind="tip" icon="mdi-pencil-outline" size="small" variant="text" aria-label="Rename attribute" @click="openEditAttribute(item)" />
          </template>
        </v-tooltip>
        <v-tooltip v-if="canArchive" text="Delete attribute" location="top">
          <template #activator="{ props: tip }">
            <v-btn v-bind="tip" icon="mdi-trash-can-outline" size="small" variant="text" color="error" aria-label="Delete attribute" @click="askDeleteAttribute(item)" />
          </template>
        </v-tooltip>
      </template>
    </DataTable>

    <v-dialog v-model="editAttrOpen" max-width="420" persistent>
      <v-card class="pa-2">
        <v-card-title class="d-flex align-center justify-space-between pt-4 px-4">
          <span class="text-h6">Edit attribute</span>
          <v-btn icon="mdi-close" variant="text" density="compact" aria-label="Close" @click="editAttrOpen = false" />
        </v-card-title>
        <v-card-text class="px-4 py-2">
          <v-text-field v-model="editAttrName" label="Attribute name *" variant="outlined" density="comfortable" maxlength="60" />
        </v-card-text>
        <v-card-actions class="px-4 pb-4">
          <v-spacer />
          <v-btn variant="text" class="text-none" :disabled="editAttrBusy" @click="editAttrOpen = false">Cancel</v-btn>
          <v-btn color="primary" variant="flat" class="text-none" :loading="editAttrBusy" @click="saveEditAttribute">Save</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="editValOpen" max-width="440" persistent>
      <v-card class="pa-2">
        <v-card-title class="d-flex align-center justify-space-between pt-4 px-4">
          <span class="text-h6">Edit attribute value</span>
          <v-btn icon="mdi-close" variant="text" density="compact" aria-label="Close" @click="editValOpen = false" />
        </v-card-title>
        <v-card-text class="px-4 py-2">
          <v-text-field v-model="editValName" label="Value name *" variant="outlined" density="comfortable" maxlength="60" class="mb-2" />
          <v-text-field v-model="editValCode" label="SKU code *" variant="outlined" density="comfortable" maxlength="10" class="mb-2" />
          <v-text-field v-model.number="editValPriceExtra" type="number" label="Price extra (IDR)" prefix="Rp" variant="outlined" density="comfortable" hint="Added to template sales price when generating new variants" persistent-hint />
        </v-card-text>
        <v-card-actions class="px-4 pb-4">
          <v-spacer />
          <v-btn variant="text" class="text-none" :disabled="editValBusy" @click="editValOpen = false">Cancel</v-btn>
          <v-btn color="primary" variant="flat" class="text-none" :loading="editValBusy" @click="saveEditValue">Save</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <ConfirmDialog
      v-model="deleteOpen"
      :title="deleteTarget?.kind === 'attr' ? 'Delete attribute?' : 'Delete attribute value?'"
      :message="deleteTarget?.kind === 'attr'
        ? `Delete attribute '${deleteTarget.attr.name}'? Attributes used on templates cannot be deleted.`
        : `Delete value '${deleteTarget?.kind === 'val' ? deleteTarget.val.name : ''}'? Values used on existing variants cannot be deleted.`"
      confirm-text="Delete"
      color="error"
      icon="mdi-trash-can-outline"
      :loading="deleteBusy"
      @confirm="confirmDelete"
    />
  </div>
</template>

<style scoped>
.chip {
  display: inline-flex;
  align-items: center;
  margin: 2px 6px 2px 0;
  padding: 2px 6px 2px 8px;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-sm);
  font-size: 12px;
}

.price-extra {
  color: var(--erp-primary-hover);
  font-weight: 600;
}

.chip-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin-left: 4px;
  padding: 1px;
  border: none;
  background: transparent;
  color: var(--erp-text-secondary);
  cursor: pointer;
  border-radius: 3px;
}

.chip-btn:hover {
  color: var(--erp-text-primary);
}

.chip-btn--danger:hover {
  color: var(--erp-status-danger);
}

.chip-btn:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 1px;
}

.add {
  display: flex;
  gap: 6px;
  align-items: center;
}

.mini {
  width: 96px;
  padding: 4px 8px;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-sm);
  font: inherit;
  font-size: 13px;
  color: var(--erp-text-primary);
}

.mini.code {
  width: 66px;
}

.mini.extra {
  width: 82px;
}

.mini:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 1px;
}
</style>
