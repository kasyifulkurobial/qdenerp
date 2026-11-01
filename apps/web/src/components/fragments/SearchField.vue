<script setup lang="ts">
import { ref, watch } from 'vue';

const props = withDefaults(
  defineProps<{
    modelValue: string;
    placeholder?: string;
    delay?: number;
    loading?: boolean;
    disabled?: boolean;
  }>(),
  {
    placeholder: 'Search…',
    delay: 350,
    loading: false,
    disabled: false,
  },
);

const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void;
  (e: 'search', value: string): void;
  (e: 'clear'): void;
  /** Enter pressed (e.g. a barcode scanner finishing a code); emitted immediately, without the debounce. */
  (e: 'submit', value: string): void;
}>();

const inputEl = ref<HTMLInputElement | null>(null);
defineExpose({ focus: () => inputEl.value?.focus() });

const localValue = ref(props.modelValue);
let timer: ReturnType<typeof setTimeout> | null = null;

watch(
  () => props.modelValue,
  (val) => {
    if (val !== localValue.value) {
      localValue.value = val;
    }
  },
);

function onInput(e: Event) {
  const target = e.target as HTMLInputElement;
  localValue.value = target.value;
  emit('update:modelValue', target.value);

  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    emit('search', target.value);
  }, props.delay);
}

function onClear() {
  localValue.value = '';
  emit('update:modelValue', '');
  emit('search', '');
  emit('clear');
}
</script>

<template>
  <div class="erp-search-field" :class="{ 'is-active': localValue.length > 0 }">
    <v-icon icon="mdi-magnify" size="18" class="search-icon" />
    <input
      type="text"
      :value="localValue"
      :placeholder="placeholder"
      :disabled="disabled"
      spellcheck="false"
      autocomplete="off"
      class="search-input"
      ref="inputEl"
      @input="onInput"
      @keydown.enter.prevent="emit('submit', localValue)"
    />
    <v-progress-circular
      v-if="loading"
      indeterminate
      size="16"
      width="2"
      color="primary"
      class="mr-2"
    />
    <button
      v-else-if="localValue.length > 0"
      type="button"
      class="clear-btn"
      title="Clear search" aria-label="Clear search"
      @click="onClear"
    >
      <v-icon icon="mdi-close-circle" size="16" />
    </button>
  </div>
</template>

<style scoped>
.erp-search-field {
  display: flex;
  align-items: center;
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md, 8px);
  padding: 0 12px;
  height: 38px;
  box-sizing: border-box;
  min-width: 220px;
  max-width: 100%;
  transition: all 0.2s ease;
}

@media (max-width: 768px) {
  .erp-search-field {
    min-width: 0;
    flex: 1 1 auto;
  }
}

.erp-search-field:focus-within {
  border-color: var(--erp-primary);
  box-shadow: 0 0 0 3px rgba(121, 168, 139, 0.15);
}

.search-icon {
  color: var(--erp-text-secondary);
  margin-right: 8px;
}

.search-input {
  border: none !important;
  outline: none !important;
  box-shadow: none !important;
  background: transparent;
  width: 100%;
  font-size: 13px;
  color: var(--erp-text-primary);
}

.search-input:focus,
.search-input:focus-visible {
  border: none !important;
  outline: none !important;
  box-shadow: none !important;
}

.search-input::placeholder {
  color: var(--erp-text-muted);
}

.clear-btn {
  background: none;
  border: none;
  cursor: pointer;
  padding: 2px;
  display: flex;
  align-items: center;
  color: var(--erp-text-muted);
  transition: color 0.15s ease;
}

.clear-btn:hover {
  color: var(--erp-text-primary);
}
</style>
