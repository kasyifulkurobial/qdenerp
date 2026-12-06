<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { TagDto } from '@nusa-erp/core-manifest';
import { commercialApi } from '@/features/commercial/api';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable from '@/components/common/DataTable.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';

const TAG_COLOR_PALETTE = [
  { name: 'Azure', hex: '#1664C0' },
  { name: 'Light azure', hex: '#6FA3E6' },
  { name: 'Emerald', hex: '#10B981' },
  { name: 'Teal', hex: '#0D9488' },
  { name: 'Sky Blue', hex: '#0284C7' },
  { name: 'Indigo', hex: '#6366F1' },
  { name: 'Violet', hex: '#8B5CF6' },
  { name: 'Purple', hex: '#A855F7' },
  { name: 'Rose', hex: '#F43F5E' },
  { name: 'Pink', hex: '#EC4899' },
  { name: 'Amber', hex: '#F59E0B' },
  { name: 'Orange', hex: '#F97316' },
  { name: 'Charcoal', hex: '#334155' },
  { name: 'Slate', hex: '#64748B' },
];

const tags = ref<TagDto[]>([]);
const loading = ref(false);
const search = ref('');

const dialogOpen = ref(false);
const isEdit = ref(false);
const editId = ref('');
const tagName = ref('');
const tagColor = ref('#1664C0');
const saving = ref(false);
const error = ref<string | null>(null);

const deleteDialogOpen = ref(false);
const tagToDelete = ref<TagDto | null>(null);

const columns = [
  { key: 'name', label: 'Tag Name', sortable: true },
  { key: 'color', label: 'Color Preview' },
  { key: 'actions', label: 'Actions', width: '120px' },
];

const filteredTags = computed(() => {
  const q = search.value.trim().toLowerCase();
  if (!q) return tags.value;
  return tags.value.filter((t) => t.name.toLowerCase().includes(q));
});

async function loadData() {
  loading.value = true;
  try {
    tags.value = await commercialApi.listTags();
  } finally {
    loading.value = false;
  }
}

function openCreate() {
  isEdit.value = false;
  editId.value = '';
  tagName.value = '';
  tagColor.value = '#1664C0';
  error.value = null;
  dialogOpen.value = true;
}

function openEdit(tag: TagDto) {
  isEdit.value = true;
  editId.value = tag.id;
  tagName.value = tag.name;
  tagColor.value = tag.colorHex || '#1664C0';
  error.value = null;
  dialogOpen.value = true;
}

async function saveTag() {
  if (!tagName.value.trim()) {
    error.value = 'Tag name is required';
    return;
  }
  saving.value = true;
  error.value = null;
  try {
    if (isEdit.value) {
      await commercialApi.updateTag(editId.value, { name: tagName.value.trim(), colorHex: tagColor.value });
    } else {
      await commercialApi.createTag({ name: tagName.value.trim(), colorHex: tagColor.value });
    }
    dialogOpen.value = false;
    await loadData();
  } catch (err: any) {
    error.value = err?.message || 'Failed to save tag';
  } finally {
    saving.value = false;
  }
}

function confirmDelete(tag: TagDto) {
  tagToDelete.value = tag;
  deleteDialogOpen.value = true;
}

async function executeDelete() {
  if (!tagToDelete.value) return;
  try {
    await commercialApi.deleteTag(tagToDelete.value.id);
    deleteDialogOpen.value = false;
    tagToDelete.value = null;
    await loadData();
  } catch (err: any) {
    alert(err?.message || 'Failed to delete tag');
  }
}

onMounted(loadData);
</script>

<template>
  <div class="wp-page">
    <PageHeader title="Tags" subtitle="Commercial categorization tags shared across CRM leads, opportunities, and sales orders">
      <template #actions>
        <v-btn color="primary" variant="flat" prepend-icon="mdi-plus" @click="openCreate">
          New Tag
        </v-btn>
      </template>
    </PageHeader>

    <div class="wp-toolbar">
      <SearchField v-model="search" placeholder="Search tags..." />
    </div>

    <DataTable :columns="columns" :rows="filteredTags" :loading="loading">
      <template #cell:name="{ item }">
        <span class="font-weight-medium">{{ item.name }}</span>
      </template>
      <template #cell:color="{ item }">
        <div class="d-flex align-center gap-2">
          <span
            class="tag-badge"
            :style="{ backgroundColor: item.colorHex || '#1664C0' }"
          />
          <span class="text-caption text-muted">{{ item.colorHex || 'Default azure' }}</span>
        </div>
      </template>
      <template #cell:actions="{ item }">
        <v-btn icon="mdi-pencil" size="small" variant="text" title="Edit tag" @click="openEdit(item)" />
        <v-btn icon="mdi-delete-outline" size="small" variant="text" color="error" title="Delete tag" @click="confirmDelete(item)" />
      </template>
    </DataTable>

    <!-- Dialog Create / Edit -->
    <v-dialog v-model="dialogOpen" max-width="480">
      <v-card class="pa-4">
        <h3 class="text-subtitle-1 font-weight-bold mb-3">{{ isEdit ? 'Edit Tag' : 'New Tag' }}</h3>
        <v-alert v-if="error" type="error" density="compact" class="mb-3" closable @click:close="error = null">
          {{ error }}
        </v-alert>
        <v-text-field
          v-model="tagName"
          label="Tag Name *"
          placeholder="e.g. VIP, Retail, Prospect 2026, Fast-Track"
          variant="outlined"
          density="compact"
          class="mb-3"
          autofocus
        />

        <!-- Visual Color Palette Picker -->
        <div class="mb-4">
          <label class="text-caption font-weight-medium text-muted d-block mb-2">Select Tag Color *</label>
          <div class="color-palette-grid mb-3">
            <button
              v-for="color in TAG_COLOR_PALETTE"
              :key="color.hex"
              type="button"
              class="color-swatch-circle"
              :class="{ 'is-selected': tagColor.toLowerCase() === color.hex.toLowerCase() }"
              :style="{ backgroundColor: color.hex }"
              :title="color.name"
              @click="tagColor = color.hex"
            >
              <v-icon
                v-if="tagColor.toLowerCase() === color.hex.toLowerCase()"
                icon="mdi-check"
                size="16"
                color="white"
              />
            </button>
            <label class="color-swatch-circle color-picker-custom" title="Pick custom color">
              <input type="color" v-model="tagColor" class="sr-only" />
              <v-icon icon="mdi-palette" size="18" color="var(--erp-text-secondary)" />
            </label>
          </div>
          <div class="d-flex align-center gap-2 preview-row">
            <span class="text-caption text-muted">Preview:</span>
            <v-chip
              size="small"
              variant="flat"
              :style="{ backgroundColor: tagColor + '22', color: tagColor, border: `1px solid ${tagColor}` }"
            >
              {{ tagName.trim() || 'Tag Name' }}
            </v-chip>
          </div>
        </div>

        <div class="d-flex justify-end gap-2">
          <v-btn variant="outlined" :disabled="saving" @click="dialogOpen = false">
            Cancel
          </v-btn>
          <v-btn color="primary" variant="flat" :loading="saving" @click="saveTag">
            Save Tag
          </v-btn>
        </div>
      </v-card>
    </v-dialog>

    <ConfirmDialog
      v-model="deleteDialogOpen"
      title="Delete Tag"
      :message="`Are you sure you want to delete tag '${tagToDelete?.name}'?`"
      confirm-text="Delete"
      color="error"
      @confirm="executeDelete"
    />
  </div>
</template>

<style scoped>
.wp-page {
  padding: 16px 24px;
}
.wp-toolbar {
  margin-bottom: 16px;
  display: flex;
  align-items: center;
}
.tag-badge {
  display: inline-block;
  width: 14px;
  height: 14px;
  border-radius: 4px;
}
.color-palette-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
}
.color-swatch-circle {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  border: 2px solid transparent;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: transform 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease;
  box-shadow: 0 1px 3px rgba(0,0,0,0.12);
}
.color-swatch-circle:hover {
  transform: scale(1.12);
}
.color-swatch-circle.is-selected {
  border-color: #ffffff;
  box-shadow: 0 0 0 2px var(--erp-primary, #1664C0), 0 2px 6px rgba(0,0,0,0.25);
}
.color-picker-custom {
  background-color: var(--erp-bg-subtle, #f1f5f9);
  border: 1px dashed var(--erp-border-strong, #cbd5e1);
  position: relative;
  overflow: hidden;
}
.preview-row {
  padding: 8px 12px;
  background-color: var(--erp-bg-subtle, #f8fafc);
  border-radius: var(--erp-radius-sm, 6px);
  border: 1px solid var(--erp-border, #e2e8f0);
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  border: 0;
}
</style>
