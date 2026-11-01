<script setup lang="ts">
import { ref } from 'vue';
import type { ContactListItemDto, ContactDetailDto } from '@nusa-erp/core-manifest';
import { useContactsStore } from '@/stores/contacts';

const props = defineProps<{
  modelValue: boolean;
  contact: ContactListItemDto | ContactDetailDto | null;
  action: 'archive' | 'restore';
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void;
  (e: 'confirmed'): void;
}>();

const contactsStore = useContactsStore();
const isProcessing = ref(false);
const errorMessage = ref<string | null>(null);

async function handleConfirm() {
  if (!props.contact) return;

  isProcessing.value = true;
  errorMessage.value = null;

  try {
    const result = props.action === 'archive'
      ? await contactsStore.archiveContact(props.contact.id)
      : await contactsStore.restoreContact(props.contact.id);

    if (result.success) {
      emit('confirmed');
      emit('update:modelValue', false);
    } else {
      errorMessage.value = result.message || 'The action failed.';
    }
  } catch (err: any) {
    errorMessage.value = err.message || 'Could not connect to the server.';
  } finally {
    isProcessing.value = false;
  }
}
</script>

<template>
  <v-dialog :model-value="modelValue" max-width="480" persistent @update:model-value="emit('update:modelValue', $event)">
    <div class="archive-dialog" role="alertdialog" aria-labelledby="archive-dialog-title">
      <div class="dialog-head">
        <v-icon :icon="action === 'archive' ? 'mdi-archive-outline' : 'mdi-restore'" size="22" :class="action === 'archive' ? 'icon-archive' : 'icon-restore'" />
        <div>
          <h3 id="archive-dialog-title" class="dialog-title">{{ action === 'archive' ? 'Archive contact?' : 'Restore contact?' }}</h3>
          <span class="dialog-subtitle">{{ contact?.name }}</span>
        </div>
      </div>

      <p class="dialog-description">
        <template v-if="action === 'archive'">
          The contact no longer appears in active lists and search. Its transactions, addresses and history are kept, and the
          contact can be restored at any time.
        </template>
        <template v-else>The contact becomes active again and can be used in all modules.</template>
      </p>

      <v-alert v-if="errorMessage" type="error" variant="tonal" density="compact" class="mb-4">{{ errorMessage }}</v-alert>

      <div class="dialog-actions">
        <v-btn variant="text" class="text-none" :disabled="isProcessing" @click="emit('update:modelValue', false)">Cancel</v-btn>
        <v-btn
          :color="action === 'archive' ? 'error' : 'primary'"
          variant="flat"
          class="text-none"
          :loading="isProcessing"
          @click="handleConfirm"
        >
          {{ action === 'archive' ? 'Archive' : 'Restore' }}
        </v-btn>
      </div>
    </div>
  </v-dialog>
</template>

<style scoped>
.archive-dialog {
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

.icon-archive {
  color: var(--erp-status-error);
}

.icon-restore {
  color: var(--erp-link);
}

.dialog-title {
  font-size: var(--erp-fs-section);
  font-weight: 600;
  color: var(--erp-text-primary);
  margin: 0;
}

.dialog-subtitle {
  font-size: var(--erp-fs-label);
  color: var(--erp-text-secondary);
}

.dialog-description {
  font-size: var(--erp-fs-label);
  line-height: 1.5;
  color: var(--erp-text-primary);
  margin: 0 0 16px;
}

.dialog-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
}
</style>
