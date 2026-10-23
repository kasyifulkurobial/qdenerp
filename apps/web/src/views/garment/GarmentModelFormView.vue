<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import type { ProductTemplateDetailDto, ProductTemplateListItemDto } from '@nusa-erp/core-manifest';
import PageHeader from '@/components/common/PageHeader.vue';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { variantsApi } from '@/features/products/variants.service';
import { garmentApi } from '@/features/garment/garment.service';

const router = useRouter();
const open = useTabNavigation('garment');
const templates = ref<ProductTemplateListItemDto[]>([]);
const template = ref<ProductTemplateDetailDto | null>(null);
const code = ref('');
const name = ref('');
const templateId = ref<string | null>(null);
const sizeAttributeId = ref<string | null>(null);
const colorAttributeId = ref<string | null>(null);
const notes = ref('');
const saving = ref(false);
const error = ref<string | null>(null);

onMounted(async () => {
  templates.value = (await variantsApi.getTemplates().catch(() => [])).filter((t) => t.productType === 'GOODS' && t.attributeNames.length <= 2);
});
watch(templateId, async (id) => {
  template.value = id ? await variantsApi.getTemplate(id).catch(() => null) : null;
  sizeAttributeId.value = template.value?.attributes[0]?.id ?? null;
  colorAttributeId.value = template.value?.attributes[1]?.id ?? null;
  if (template.value && !name.value) name.value = template.value.name;
});
const attrOptions = computed(() => (template.value?.attributes ?? []).map((a) => ({ value: a.id, title: a.name })));

async function save() {
  error.value = null;
  if (!/^[A-Za-z0-9-]{2,30}$/.test(code.value) || name.value.trim().length < 2 || !templateId.value || !sizeAttributeId.value) {
    error.value = 'Isi kode (2–30 huruf/angka/-), nama, template, dan atribut ukuran';
    return;
  }
  saving.value = true;
  try {
    const m = await garmentApi.createModel({ code: code.value, name: name.value.trim(), templateId: templateId.value, sizeAttributeId: sizeAttributeId.value, colorAttributeId: colorAttributeId.value, notes: notes.value.trim() || null });
    open(`/garment/models/${m.id}`, m.name, 'mdi-tshirt-crew-outline', 'model', m.id);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Gagal membuat model';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Model Garmen Baru" subtitle="Template harus bervariasi tepat pada ukuran (dan warna bila ada) agar setiap sel matriks menunjuk satu varian.">
      <template #actions>
        <v-btn variant="text" class="text-none" :disabled="saving" @click="router.push('/garment/models')">Batal</v-btn>
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="saving" @click="save">Simpan</v-btn>
      </template>
    </PageHeader>
    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>
    <section class="wp-card">
      <div class="wp-form-grid">
        <v-text-field v-model="code" label="Kode *" placeholder="SRG-A" density="comfortable" variant="outlined" maxlength="30" />
        <v-text-field v-model="name" label="Nama model *" placeholder="Seragam A" density="comfortable" variant="outlined" maxlength="200" />
        <v-select v-model="templateId" :items="templates.map((t) => ({ value: t.id, title: `${t.name} (${t.attributeNames.join(' × ')})` }))" label="Template varian *" no-data-text="Belum ada template barang dengan 1–2 atribut" density="comfortable" variant="outlined" />
        <v-select v-model="sizeAttributeId" :items="attrOptions" label="Atribut ukuran (kolom) *" :disabled="!template" density="comfortable" variant="outlined" />
        <v-select v-model="colorAttributeId" :items="attrOptions" label="Atribut warna (baris)" clearable :disabled="!template || attrOptions.length < 2" density="comfortable" variant="outlined" />
      </div>
      <v-textarea v-model="notes" label="Catatan model" rows="2" auto-grow density="comfortable" variant="outlined" maxlength="2000" />
    </section>
  </div>
</template>
