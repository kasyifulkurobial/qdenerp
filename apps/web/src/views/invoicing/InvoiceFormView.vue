<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter, type RouteLocationNormalized } from 'vue-router';
import type { ContactListItemDto, InvoiceDetailDto, ProductListItemDto, UomDto } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { useWorkspaceStore } from '@/stores/workspace';
import { contactsApiService } from '@/features/contacts/contacts.service';
import { productsApiService } from '@/features/products/products.service';
import InvoiceLinesEditor, { type EditableInvoiceLine } from '@/features/invoicing/components/InvoiceLinesEditor.vue';
import { invoicingApi } from '@/features/invoicing/api/invoicing.service';
import { useInvoicingNavigation } from '@/features/invoicing/composables/useInvoicingNavigation';
import { DOCUMENT_META } from '@/features/invoicing/invoicing.meta';

const route = useRoute();
const router = useRouter();
const workspace = useWorkspaceStore();
const nav = useInvoicingNavigation();

const id = computed(() => route.params.id as string | undefined);
const isEdit = computed(() => Boolean(id.value));
const documentType = ref<'CUSTOMER_INVOICE' | 'VENDOR_BILL' | InvoiceDetailDto['documentType']>(route.query.type === 'VENDOR_BILL' ? 'VENDOR_BILL' : 'CUSTOMER_INVOICE');
const meta = computed(() => DOCUMENT_META[documentType.value]);
const isVendor = computed(() => meta.value.side === 'VENDOR');

const existing = ref<InvoiceDetailDto | null>(null);
const partnerId = ref<string | null>(null);
const invoiceDate = ref(new Date().toISOString().slice(0, 10));
const dueDate = ref(new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10));
const vendorReference = ref('');
const notes = ref('');
const lines = ref<EditableInvoiceLine[]>([{ key: 1, lineKind: 'PRODUCT', productId: null, productName: null, description: '', quantity: 1, uomId: null, unitPrice: null, discountPercent: 0 }]);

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
      }));
      if (inv.status !== 'DRAFT') error.value = 'Hanya dokumen berstatus Draf yang dapat diubah. Gunakan nota kredit untuk koreksi.';
    }
    const [c, p, u] = await Promise.all([
      contactsApiService.getContacts({ isActive: true, limit: 100, ...(isVendor.value ? { isVendor: true } : { isCustomer: true }) }),
      productsApiService.getProducts({ isActive: true, limit: 100 }),
      productsApiService.getUoms(),
    ]);
    partners.value = c.data;
    products.value = p.data;
    uoms.value = u;
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Gagal memuat data formulir';
  } finally {
    loading.value = false;
    setTimeout(() => (isDirty.value = false));
  }
});

watch([partnerId, invoiceDate, dueDate, vendorReference, notes, lines], () => (isDirty.value = true), { deep: true });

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

function onProductSelected(productId: string, key: number) {
  const p = products.value.find((x) => x.id === productId);
  if (!p) return;
  lines.value = lines.value.map((l) =>
    l.key === key ? { ...l, uomId: p.baseUomId, unitPrice: Number(isVendor.value ? p.purchasePrice : p.salePrice) } : l,
  );
}

function validate(): boolean {
  fieldErrors.value = {};
  lineErrors.value = {};
  if (!partnerId.value) fieldErrors.value.partner = isVendor.value ? 'Pilih vendor' : 'Pilih pelanggan';
  for (const l of lines.value) {
    if (l.lineKind === 'DOWN_PAYMENT_DEDUCTION') continue;
    if (!isLinked.value && !l.productId && !l.description.trim()) lineErrors.value[l.key] = 'Pilih produk atau isi deskripsi';
    else if (!l.quantity || l.quantity <= 0) lineErrors.value[l.key] = 'Kuantitas harus lebih dari 0';
    else if (l.unitPrice === null || l.unitPrice < 0) lineErrors.value[l.key] = 'Harga satuan tidak boleh kosong atau negatif';
  }
  if (Object.keys(lineErrors.value).length) error.value = 'Periksa kembali baris dokumen yang ditandai.';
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
        },
  );
  const header = {
    invoiceDate: new Date(invoiceDate.value).toISOString(),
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
    error.value = err instanceof Error ? err.message : 'Gagal menyimpan dokumen';
  } finally {
    saving.value = false;
  }
}

function cancel() {
  if (existing.value) nav.openInvoice(existing.value);
  else router.push(meta.value.listPath);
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
      :title="isEdit ? `Edit ${existing?.documentNumber ?? `Draf ${meta.label}`}` : `${meta.label} Baru`"
      subtitle="Draf tidak berdampak ke jurnal. Nomor dokumen diberikan saat diposting."
    >
      <template #actions>
        <v-btn variant="text" class="text-none" :disabled="saving" @click="cancel">Batal</v-btn>
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="saving" :disabled="loading || (isEdit && existing?.status !== 'DRAFT')" @click="save">
          Simpan Draf
        </v-btn>
      </template>
    </PageHeader>

    <LoadingState v-if="loading" :rows="4" :columns="3" />
    <template v-else>
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>
      <v-alert v-if="isLinked" type="info" variant="tonal" density="compact" class="mb-4">
        Dokumen ini berasal dari {{ existing?.originDocumentNumber ?? 'dokumen lain' }}. Produk, satuan, dan mitra tetap; kuantitas, harga, dan diskon dapat disesuaikan. Batas kuantitas diperiksa ulang saat posting.
      </v-alert>

      <section class="form-card mb-4" aria-label="Informasi dokumen">
        <div class="form-grid">
          <v-autocomplete
            v-model="partnerId"
            :items="partnerOptions"
            :label="isVendor ? 'Vendor *' : 'Pelanggan *'"
            :disabled="isLinked"
            density="comfortable"
            variant="outlined"
            :error-messages="fieldErrors.partner"
          />
          <v-text-field v-if="isVendor" v-model="vendorReference" label="Nomor tagihan dari vendor" hint="Referensi eksternal; duplikat untuk vendor yang sama ditolak" persistent-hint density="comfortable" variant="outlined" maxlength="100" />
          <v-text-field v-model="invoiceDate" type="date" :label="isVendor ? 'Tanggal tagihan' : 'Tanggal faktur'" density="comfortable" variant="outlined" />
          <v-text-field v-model="dueDate" type="date" label="Jatuh tempo" density="comfortable" variant="outlined" />
        </div>
        <v-textarea v-model="notes" label="Catatan" rows="2" auto-grow density="comfortable" variant="outlined" hide-details class="mt-2" />
      </section>

      <section class="form-card" aria-label="Baris dokumen">
        <h2 class="section-title">Baris</h2>
        <InvoiceLinesEditor
          v-model="lines"
          :linked="isLinked"
          :product-options="productOptions"
          :uom-options-for="uomOptionsFor"
          :errors="lineErrors"
          @search-products="onSearchProducts"
          @product-selected="onProductSelected"
        />
      </section>
    </template>

    <ConfirmDialog
      v-model="discardOpen"
      title="Buang perubahan?"
      message="Perubahan pada dokumen ini belum disimpan dan akan hilang."
      confirm-text="Buang perubahan"
      cancel-text="Tetap di sini"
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
