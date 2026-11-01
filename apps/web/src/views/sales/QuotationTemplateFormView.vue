<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { salesApiService } from '@/features/sales/api/sales.service';
import { useProductsStore } from '@/stores/products';
import { useWorkspaceStore } from '@/stores/workspace';
import PageHeader from '@/components/common/PageHeader.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import type {
  CreateQuotationTemplateInput,
  UpdateQuotationTemplateInput,
  CreateQuotationTemplateLineInput,
  SalesOrderLineType,
} from '@nusa-erp/core-manifest';

interface TemplateLineRow {
  id?: string;
  sequence: number;
  lineType: SalesOrderLineType;
  productId: string | null;
  name: string;
  quantity: number;
  uomId: string | null;
  unitPrice: number | null;
  discountPercent: number;
  isOptional: boolean;
}

const route = useRoute();
const router = useRouter();
const workspaceStore = useWorkspaceStore();
const productsStore = useProductsStore();

const isEditMode = computed(() => !!route.params.id && route.params.id !== 'new');
const templateId = computed(() => (isEditMode.value ? (route.params.id as string) : ''));

const loading = ref(false);
const saving = ref(false);
const error = ref<string | null>(null);

const activeTab = ref<'lines' | 'terms'>('lines');

// Form state
const name = ref('');
const validityDays = ref<number>(30);
const isActive = ref(true);
const notes = ref('');
const termsAndConditions = ref(
  'Payment is due within 30 days of the document date. Purchased goods with a manufacturing defect can be exchanged within 7 days.',
);
const lines = ref<TemplateLineRow[]>([]);

// Leave guard
const isDiscardDialogOpen = ref(false);

const productOptions = computed(() => {
  return productsStore.products.map((p) => ({
    id: p.id,
    name: p.name,
    sku: p.internalReference || '',
    salePrice: p.salePrice ? Number(p.salePrice) : 0,
    uomId: p.baseUomId,
    displayName: p.internalReference ? `[${p.internalReference}] ${p.name}` : p.name,
  }));
});

const uomOptions = computed(() => {
  return productsStore.uoms.map((u) => ({
    id: u.id,
    name: u.name,
    symbol: u.symbol,
    displayName: `${u.name} (${u.symbol})`,
  }));
});

function formatIdr(amount: number | null | undefined): string {
  if (amount === null || amount === undefined) return 'Rp 0';
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount);
}

function handleAddProduct() {
  const defaultUom = productsStore.uoms[0]?.id || null;
  lines.value.push({
    sequence: lines.value.length + 1,
    lineType: 'PRODUCT',
    productId: null,
    name: '',
    quantity: 1,
    uomId: defaultUom,
    unitPrice: 0,
    discountPercent: 0,
    isOptional: false,
  });
}

function handleAddSection() {
  lines.value.push({
    sequence: lines.value.length + 1,
    lineType: 'SECTION',
    productId: null,
    name: 'New Section',
    quantity: 0,
    uomId: null,
    unitPrice: null,
    discountPercent: 0,
    isOptional: false,
  });
}

function handleAddNote() {
  lines.value.push({
    sequence: lines.value.length + 1,
    lineType: 'NOTE',
    productId: null,
    name: 'Note details...',
    quantity: 0,
    uomId: null,
    unitPrice: null,
    discountPercent: 0,
    isOptional: false,
  });
}

function handleRemoveLine(index: number) {
  lines.value.splice(index, 1);
  lines.value.forEach((l, idx) => {
    l.sequence = idx + 1;
  });
}

function handleProductChange(index: number, newProductId: string | null) {
  const line = lines.value[index];
  if (!line) return;
  line.productId = newProductId;
  if (!newProductId) return;

  const found = productsStore.products.find((p) => p.id === newProductId);
  if (found) {
    if (!line.name || line.name === 'New Section' || line.name === 'Note details...') {
      line.name = found.name;
    }
    line.unitPrice = found.salePrice ? Number(found.salePrice) : 0;
    line.uomId = found.baseUomId || line.uomId;
  }
}

async function loadTemplate() {
  if (!isEditMode.value) {
    handleAddProduct();
    return;
  }

  loading.value = true;
  error.value = null;
  try {
    const data = await salesApiService.getQuotationTemplateById(templateId.value);
    name.value = data.name;
    validityDays.value = data.validityDays;
    isActive.value = data.isActive;
    notes.value = data.notes || '';
    termsAndConditions.value = data.termsAndConditions || '';

    if (data.lines && data.lines.length > 0) {
      lines.value = data.lines.map((l: any, idx: number) => ({
        id: l.id,
        sequence: l.sequence ?? idx + 1,
        lineType: l.lineType || 'PRODUCT',
        productId: l.productId,
        name: l.name,
        quantity: Number(l.quantity) || 1,
        uomId: l.uomId,
        unitPrice: l.unitPrice ? Number(l.unitPrice) : 0,
        discountPercent: Number(l.discountPercent) || 0,
        isOptional: Boolean(l.isOptional),
      }));
    } else {
      handleAddProduct();
    }
  } catch (err: any) {
    error.value = err.message || 'Failed to load quotation template.';
  } finally {
    loading.value = false;
  }
}

async function saveTemplate() {
  if (!name.value.trim()) {
    error.value = 'Template Name is required.';
    return;
  }

  saving.value = true;
  error.value = null;

  try {
    const preparedLines: CreateQuotationTemplateLineInput[] = lines.value.map((l, idx) => ({
      sequence: idx + 1,
      lineType: l.lineType,
      productId: l.lineType === 'PRODUCT' ? l.productId : null,
      name: l.name,
      quantity: l.lineType === 'PRODUCT' ? l.quantity : 0,
      uomId: l.lineType === 'PRODUCT' ? l.uomId : null,
      unitPrice: l.lineType === 'PRODUCT' ? l.unitPrice : null,
      discountPercent: l.lineType === 'PRODUCT' ? l.discountPercent : 0,
      isOptional: l.isOptional,
    }));

    if (isEditMode.value) {
      const payload: UpdateQuotationTemplateInput = {
        name: name.value.trim(),
        validityDays: Number(validityDays.value) || 30,
        notes: notes.value || null,
        termsAndConditions: termsAndConditions.value || null,
        isActive: isActive.value,
        lines: preparedLines,
      };
      await salesApiService.updateQuotationTemplate(templateId.value, payload);
    } else {
      const payload: CreateQuotationTemplateInput = {
        name: name.value.trim(),
        validityDays: Number(validityDays.value) || 30,
        notes: notes.value || null,
        termsAndConditions: termsAndConditions.value || null,
        isActive: isActive.value,
        lines: preparedLines,
      };
      await salesApiService.createQuotationTemplate(payload);
    }

    router.push('/sales/quotation-templates');
  } catch (err: any) {
    error.value = err.message || 'Failed to save quotation template.';
  } finally {
    saving.value = false;
  }
}

function handleDiscard() {
  router.push('/sales/quotation-templates');
}

onMounted(async () => {
  if (productsStore.products.length === 0) {
    await productsStore.fetchProducts({ canBeSold: true, isActive: true, limit: 100 });
  }
  if (productsStore.uoms.length === 0) {
    await productsStore.fetchUoms();
  }
  await loadTemplate();
});
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <LoadingState v-if="loading" :rows="4" :columns="3" />

    <template v-else>
      <PageHeader
        :title="isEditMode ? `Edit Template: ${name}` : 'New Quotation Template'"
        :subtitle="isEditMode ? 'Modify quotation template configuration, preset lines, and terms.' : 'Configure default lines, products, expiration, and terms for new quotations.'"
      >
        <template #actions>
          <div class="d-flex align-center gap-2">
            <v-btn
              variant="outlined"
              color="grey-darken-1"
              class="text-none"
              prepend-icon="mdi-arrow-left"
              @click="handleDiscard"
            >
              Discard
            </v-btn>
            <v-btn
              color="primary"
              elevation="0"
              class="text-none"
              prepend-icon="mdi-content-save-outline"
              :loading="saving"
              @click="saveTemplate"
            >
              Save Template
            </v-btn>
          </div>
        </template>
      </PageHeader>

      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">
        {{ error }}
      </v-alert>

      <div class="wp-card pa-4 pa-md-6 mb-6">
        <!-- Header Details -->
        <div class="form-grid mb-6">
          <div class="form-field full-width">
            <label class="wp-label required">Template Name</label>
            <v-text-field
              v-model="name"
              placeholder="e.g. Standard Service Package / Hardware Bundle"
              variant="outlined"
              density="compact"
              hide-details="auto"
            />
          </div>

          <div class="form-field">
            <label class="wp-label">Quotation Validity (Days)</label>
            <v-text-field
              v-model.number="validityDays"
              type="number"
              min="1"
              max="365"
              placeholder="30"
              variant="outlined"
              density="compact"
              hide-details="auto"
            />
            <span class="text-caption text-muted mt-1">Number of days before generated quotations expire</span>
          </div>

          <div class="form-field d-flex align-center pt-5">
            <v-switch
              v-model="isActive"
              color="primary"
              label="Active (Available in Quotation selector)"
              hide-details
            />
          </div>
        </div>

        <!-- Tabs -->
        <div class="border-b mb-4">
          <v-tabs v-model="activeTab" density="compact" color="primary">
            <v-tab value="lines" prepend-icon="mdi-format-list-bulleted">
              Preset Lines ({{ lines.length }})
            </v-tab>
            <v-tab value="terms" prepend-icon="mdi-text-box-outline">
              Notes & Terms
            </v-tab>
          </v-tabs>
        </div>

        <!-- Tab Content -->
        <v-window v-model="activeTab">
          <!-- Tab 1: Lines Builder -->
          <v-window-item value="lines">
            <div class="table-responsive mb-4">
              <table class="wp-table wp-table-lines">
                <thead>
                  <tr>
                    <th style="width: 50px;">No.</th>
                    <th style="width: 130px;">Type</th>
                    <th style="min-width: 200px;">Product / Item</th>
                    <th style="min-width: 200px;">Description</th>
                    <th style="width: 100px;">Qty</th>
                    <th style="width: 130px;">UoM</th>
                    <th style="width: 150px;">Unit Price</th>
                    <th style="width: 100px;">Disc %</th>
                    <th style="width: 100px;" title="Optional product suggested to customer">Optional</th>
                    <th style="width: 50px;"></th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(line, idx) in lines" :key="idx" :class="{ 'section-row': line.lineType === 'SECTION', 'note-row': line.lineType === 'NOTE' }">
                    <td class="text-center font-weight-medium text-muted">
                      {{ idx + 1 }}
                    </td>

                    <!-- Type -->
                    <td>
                      <v-select
                        v-model="line.lineType"
                        :items="[
                          { title: 'Product', value: 'PRODUCT' },
                          { title: 'Section', value: 'SECTION' },
                          { title: 'Note', value: 'NOTE' },
                        ]"
                        variant="plain"
                        density="compact"
                        hide-details
                      />
                    </td>

                    <!-- Product (Only if PRODUCT) -->
                    <td v-if="line.lineType === 'PRODUCT'">
                      <v-select
                        :model-value="line.productId"
                        :items="productOptions"
                        item-title="displayName"
                        item-value="id"
                        placeholder="Select product..."
                        variant="outlined"
                        density="compact"
                        hide-details
                        clearable
                        @update:model-value="(val) => handleProductChange(idx, val)"
                      />
                    </td>
                    <td v-else colspan="2">
                      <v-text-field
                        v-model="line.name"
                        :placeholder="line.lineType === 'SECTION' ? 'Section header title...' : 'Note content...'"
                        variant="outlined"
                        density="compact"
                        hide-details
                      />
                    </td>

                    <!-- Description (If PRODUCT) -->
                    <td v-if="line.lineType === 'PRODUCT'">
                      <v-text-field
                        v-model="line.name"
                        placeholder="Line description..."
                        variant="outlined"
                        density="compact"
                        hide-details
                      />
                    </td>

                    <!-- Quantity (If PRODUCT) -->
                    <td v-if="line.lineType === 'PRODUCT'">
                      <v-text-field
                        v-model.number="line.quantity"
                        type="number"
                        min="0"
                        variant="outlined"
                        density="compact"
                        hide-details
                      />
                    </td>
                    <td v-else class="text-center text-muted">—</td>

                    <!-- UoM (If PRODUCT) -->
                    <td v-if="line.lineType === 'PRODUCT'">
                      <v-select
                        v-model="line.uomId"
                        :items="uomOptions"
                        item-title="displayName"
                        item-value="id"
                        variant="outlined"
                        density="compact"
                        hide-details
                      />
                    </td>
                    <td v-else class="text-center text-muted">—</td>

                    <!-- Unit Price (If PRODUCT) -->
                    <td v-if="line.lineType === 'PRODUCT'">
                      <v-text-field
                        v-model.number="line.unitPrice"
                        type="number"
                        min="0"
                        variant="outlined"
                        density="compact"
                        hide-details
                      />
                    </td>
                    <td v-else class="text-center text-muted">—</td>

                    <!-- Discount % (If PRODUCT) -->
                    <td v-if="line.lineType === 'PRODUCT'">
                      <v-text-field
                        v-model.number="line.discountPercent"
                        type="number"
                        min="0"
                        max="100"
                        variant="outlined"
                        density="compact"
                        hide-details
                      />
                    </td>
                    <td v-else class="text-center text-muted">—</td>

                    <!-- Optional Item -->
                    <td class="text-center">
                      <v-checkbox
                        v-if="line.lineType === 'PRODUCT'"
                        v-model="line.isOptional"
                        hide-details
                        density="compact"
                        color="primary"
                        class="d-inline-flex justify-center"
                      />
                      <span v-else class="text-muted">—</span>
                    </td>

                    <!-- Remove -->
                    <td class="text-center">
                      <v-btn
                        icon="mdi-close"
                        variant="text"
                        size="small"
                        color="error"
                        @click="handleRemoveLine(idx)"
                      />
                    </td>
                  </tr>

                  <tr v-if="lines.length === 0">
                    <td colspan="10" class="text-center py-6 text-muted">
                      No lines added yet. Add products, sections, or notes below.
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <!-- Add Buttons -->
            <div class="d-flex flex-wrap gap-2 pt-2">
              <v-btn
                variant="tonal"
                color="primary"
                size="small"
                prepend-icon="mdi-plus"
                class="text-none"
                @click="handleAddProduct"
              >
                Add Product
              </v-btn>
              <v-btn
                variant="tonal"
                color="secondary"
                size="small"
                prepend-icon="mdi-format-title"
                class="text-none"
                @click="handleAddSection"
              >
                Add Section
              </v-btn>
              <v-btn
                variant="tonal"
                color="grey-darken-1"
                size="small"
                prepend-icon="mdi-note-text-outline"
                class="text-none"
                @click="handleAddNote"
              >
                Add Note
              </v-btn>
            </div>
          </v-window-item>

          <!-- Tab 2: Notes & Terms -->
          <v-window-item value="terms">
            <div class="pa-2">
              <div class="mb-4">
                <label class="wp-label">Preset Notes</label>
                <v-textarea
                  v-model="notes"
                  rows="3"
                  placeholder="Internal notes or default customer comments..."
                  variant="outlined"
                  density="compact"
                  hide-details="auto"
                />
              </div>

              <div>
                <label class="wp-label">Preset Terms & Conditions</label>
                <v-textarea
                  v-model="termsAndConditions"
                  rows="4"
                  placeholder="Standard warranty, delivery timeline, or payment terms..."
                  variant="outlined"
                  density="compact"
                  hide-details="auto"
                />
              </div>
            </div>
          </v-window-item>
        </v-window>
      </div>
    </template>
  </div>
</template>

<style scoped>
.wp-page {
  width: 100%;
}
.form-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 16px;
}
.full-width {
  grid-column: 1 / -1;
}
.wp-label {
  display: block;
  font-size: 0.8125rem;
  font-weight: 600;
  color: var(--v-theme-on-surface);
  margin-bottom: 6px;
}
.wp-label.required::after {
  content: ' *';
  color: rgb(var(--v-theme-error));
}
.gap-1 {
  gap: 4px;
}
.gap-2 {
  gap: 8px;
}
.table-responsive {
  width: 100%;
  overflow-x: auto;
}
.wp-table {
  width: 100%;
  border-collapse: collapse;
}
.wp-table th,
.wp-table td {
  padding: 8px 10px;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  text-align: left;
  vertical-align: middle;
}
.wp-table th {
  background-color: rgba(var(--v-theme-surface-variant), 0.3);
  font-size: 0.75rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.5px;
}
.section-row {
  background-color: rgba(var(--v-theme-primary), 0.05);
  font-weight: 600;
}
.note-row {
  background-color: rgba(var(--v-theme-surface-variant), 0.15);
  font-style: italic;
}
</style>
