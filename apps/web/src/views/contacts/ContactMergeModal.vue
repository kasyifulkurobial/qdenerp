<script setup lang="ts">
import { ref, watch } from 'vue';
import type { ContactDetailDto, ContactListItemDto, ContactMergeResultDto } from '@nusa-erp/core-manifest';
import { contactsApiService } from '@/features/contacts/contacts.service';

const props = defineProps<{
  modelValue: boolean;
  contact: ContactDetailDto | null;
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void;
  (e: 'merged', result: ContactMergeResultDto): void;
}>();

const sourceIds = ref<string[]>([]);
const options = ref<ContactListItemDto[]>([]);
const search = ref('');
const isSearching = ref(false);
const isMerging = ref(false);
const errorMessage = ref<string | null>(null);
let timer: ReturnType<typeof setTimeout> | undefined;

async function load(term: string) {
  if (!props.contact) return;
  isSearching.value = true;
  try {
    const res = await contactsApiService.getContacts({ search: term || undefined, isActive: true, limit: 20, sortBy: 'name', sortOrder: 'asc' });
    const chosen = options.value.filter((o) => sourceIds.value.includes(o.id));
    const rows = res.data.filter((c) => c.id !== props.contact!.id);
    options.value = [...chosen, ...rows.filter((r) => !chosen.some((c) => c.id === r.id))];
  } catch {
    // the list stays as it is
  } finally {
    isSearching.value = false;
  }
}

watch(search, (term) => {
  clearTimeout(timer);
  timer = setTimeout(() => void load(term ?? ''), 300);
});

watch(
  () => props.modelValue,
  (open) => {
    if (!open) return;
    sourceIds.value = [];
    errorMessage.value = null;
    search.value = '';
    options.value = [];
    void load('');
  },
);

async function confirm() {
  if (!props.contact || sourceIds.value.length === 0) return;
  isMerging.value = true;
  errorMessage.value = null;
  try {
    const result = await contactsApiService.mergeContacts(props.contact.id, sourceIds.value);
    emit('merged', result);
    emit('update:modelValue', false);
  } catch (err: any) {
    errorMessage.value = err.message || 'The contacts could not be merged.';
  } finally {
    isMerging.value = false;
  }
}
</script>

<template>
  <v-dialog :model-value="modelValue" max-width="560" persistent @update:model-value="emit('update:modelValue', $event)">
    <div class="merge-dialog" role="dialog" aria-labelledby="merge-dialog-title">
      <div class="dialog-head">
        <v-icon icon="mdi-call-merge" size="22" class="icon-merge" />
        <div>
          <h3 id="merge-dialog-title" class="dialog-title">Merge duplicates into this contact</h3>
          <span class="dialog-subtitle">{{ contact?.name }}</span>
        </div>
      </div>

      <p class="dialog-description">
        The contacts you choose are archived. Their quotations, orders, leads, addresses, bank accounts and tags move to
        <strong>{{ contact?.name }}</strong>, which also takes any detail it is missing (email, phone, tax number).
        Contacts that have invoices, bills, payments or other accounting records cannot be merged: archive those instead.
      </p>

      <v-autocomplete
        v-model="sourceIds"
        v-model:search="search"
        :items="options"
        item-value="id"
        item-title="name"
        label="Contacts to merge"
        placeholder="Search by name, email or phone"
        multiple
        chips
        closable-chips
        clearable
        no-filter
        :loading="isSearching"
        variant="outlined"
        density="comfortable"
        hide-details="auto"
        class="mb-4"
      >
        <template #item="{ props: itemProps, item }">
          <v-list-item v-bind="itemProps" :subtitle="[item.raw.email, item.raw.phone].filter(Boolean).join(' · ') || undefined" />
        </template>
      </v-autocomplete>

      <v-alert v-if="errorMessage" type="error" variant="tonal" density="compact" class="mb-4">{{ errorMessage }}</v-alert>

      <div class="dialog-actions">
        <v-btn variant="text" class="text-none" :disabled="isMerging" @click="emit('update:modelValue', false)">Cancel</v-btn>
        <v-btn color="primary" variant="flat" class="text-none" :loading="isMerging" :disabled="sourceIds.length === 0" @click="confirm">
          Merge {{ sourceIds.length || '' }} {{ sourceIds.length === 1 ? 'contact' : 'contacts' }}
        </v-btn>
      </div>
    </div>
  </v-dialog>
</template>

<style scoped>
.merge-dialog {
  background-color: var(--erp-surface);
  border-radius: var(--erp-radius-lg);
  padding: 24px;
}
.dialog-head {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  margin-bottom: 12px;
}
.icon-merge {
  color: var(--erp-link);
}
.dialog-title {
  font-size: var(--erp-fs-section);
  font-weight: 600;
  color: var(--erp-text-primary);
  margin: 0;
}
.dialog-subtitle {
  font-size: var(--erp-fs-small);
  color: var(--erp-text-secondary);
}
.dialog-description {
  font-size: var(--erp-fs-body);
  color: var(--erp-text-secondary);
  line-height: 1.5;
  margin: 0 0 16px;
}
.dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
