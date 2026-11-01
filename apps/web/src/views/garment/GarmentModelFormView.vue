<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import type { ProductTemplateDetailDto, ProductTemplateListItemDto } from '@nusa-erp/core-manifest';
import PageHeader from '@/components/common/PageHeader.vue';
import { useTabBack, useTabNavigation } from '@/composables/useTabNavigation';
import { variantsApi } from '@/features/products/variants.service';
import { garmentApi } from '@/features/garment/garment.service';

const router = useRouter();
const open = useTabNavigation('garment');
const tabBack = useTabBack();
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
    error.value = 'Enter a code (2–30 letters, digits or -), a name, a template and a size attribute';
    return;
  }
  saving.value = true;
  try {
    const m = await garmentApi.createModel({ code: code.value, name: name.value.trim(), templateId: templateId.value, sizeAttributeId: sizeAttributeId.value, colorAttributeId: colorAttributeId.value, notes: notes.value.trim() || null });
    open(`/garment/models/${m.id}`, m.name, 'mdi-tshirt-crew-outline', 'model', m.id);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The model could not be created';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="New garment model" subtitle="The template must vary exactly by size (and colour, if any) so that every matrix cell points to one variant.">
      <template #actions>
        <v-btn variant="outlined" class="text-none" :disabled="saving" @click="tabBack(() => router.push('/garment/models'))">Discard</v-btn>
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="saving" @click="save">Save</v-btn>
      </template>
    </PageHeader>
    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>
    <section class="wp-card">
      <div class="wp-form-grid">
        <v-text-field v-model="code" label="Code *" placeholder="SRG-A" density="comfortable" variant="outlined" maxlength="30" />
        <v-text-field v-model="name" label="Model name *" placeholder="Uniform A" density="comfortable" variant="outlined" maxlength="200" />
        <v-select v-model="templateId" :items="templates.map((t) => ({ value: t.id, title: `${t.name} (${t.attributeNames.join(' × ')})` }))" label="Variant template *" no-data-text="No goods template with 1–2 attributes yet" density="comfortable" variant="outlined" />
        <v-select v-model="sizeAttributeId" :items="attrOptions" label="Size attribute (columns) *" :disabled="!template" density="comfortable" variant="outlined" />
        <v-select v-model="colorAttributeId" :items="attrOptions" label="Colour attribute (rows)" clearable :disabled="!template || attrOptions.length < 2" density="comfortable" variant="outlined" />
      </div>
      <v-textarea v-model="notes" label="Model notes" rows="2" auto-grow density="comfortable" variant="outlined" maxlength="2000" />
    </section>
  </div>
</template>
