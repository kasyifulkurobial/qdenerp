<script setup lang="ts">
import { computed, ref, watch } from 'vue';

const props = withDefaults(
  defineProps<{
    modelValue?: string | Date | null;
    label?: string;
    placeholder?: string;
    disabled?: boolean;
    readonly?: boolean;
    clearable?: boolean;
    required?: boolean;
    variant?: 'outlined' | 'plain' | 'underlined' | 'filled' | 'solo';
    density?: 'compact' | 'comfortable' | 'default';
    hideDetails?: boolean | 'auto';
    min?: string | Date;
    max?: string | Date;
  }>(),
  {
    modelValue: null,
    label: undefined,
    placeholder: 'mm/dd/yyyy',
    disabled: false,
    readonly: false,
    clearable: true,
    required: false,
    variant: 'outlined',
    density: 'comfortable',
    hideDetails: undefined,
    min: undefined,
    max: undefined,
  },
);

const emit = defineEmits<{
  (e: 'update:modelValue', val: string | null): void;
}>();

const menu = ref(false);

/** Parse incoming modelValue ('YYYY-MM-DD' string or Date) into a JS Date without timezone distortion */
function toDateObj(val: string | Date | null | undefined): Date | null {
  if (!val) return null;
  if (val instanceof Date) return isNaN(val.getTime()) ? null : val;
  const str = String(val).trim();
  if (!str) return null;
  // Format YYYY-MM-DD
  const m = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) {
    const year = parseInt(m[1]!, 10);
    const month = parseInt(m[2]!, 10) - 1;
    const day = parseInt(m[3]!, 10);
    return new Date(year, month, day);
  }
  const parsed = new Date(str);
  return isNaN(parsed.getTime()) ? null : parsed;
}

/** Convert a Date object into 'YYYY-MM-DD' ISO format */
function toIsoDate(d: Date | null): string | null {
  if (!d || isNaN(d.getTime())) return null;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

const internalDate = ref<Date | null>(toDateObj(props.modelValue));

watch(
  () => props.modelValue,
  (newVal) => {
    internalDate.value = toDateObj(newVal);
  },
);

const displayValue = computed(() => {
  if (!internalDate.value) return '';
  const m = String(internalDate.value.getMonth() + 1).padStart(2, '0');
  const d = String(internalDate.value.getDate()).padStart(2, '0');
  const y = internalDate.value.getFullYear();
  return `${m}/${d}/${y}`;
});

function handleDateSelected(val: any) {
  if (!val) {
    internalDate.value = null;
    emit('update:modelValue', null);
    menu.value = false;
    return;
  }
  const dateObj = toDateObj(val);
  internalDate.value = dateObj;
  const iso = toIsoDate(dateObj);
  emit('update:modelValue', iso);
  menu.value = false;
}

function handleClear() {
  internalDate.value = null;
  emit('update:modelValue', null);
}
</script>

<template>
  <v-menu
    v-model="menu"
    :close-on-content-click="false"
    transition="scale-transition"
    location="bottom start"
    :disabled="disabled || readonly"
    :min-width="0"
    width="auto"
    content-class="erp-date-picker-menu-overlay"
  >
    <template #activator="{ props: menuProps }">
      <v-text-field
        v-bind="menuProps"
        :model-value="displayValue"
        :label="label"
        :placeholder="placeholder"
        :variant="variant"
        :density="density"
        :hide-details="hideDetails"
        :clearable="clearable && !disabled && !readonly"
        :disabled="disabled"
        readonly
        prepend-inner-icon="mdi-calendar"
        class="erp-date-picker-input cursor-pointer"
        @click:clear="handleClear"
      />
    </template>

    <v-date-picker
      :model-value="internalDate"
      control-variant="modal"
      show-adjacent-months
      :min="min"
      :max="max"
      color="primary"
      elevation="4"
      rounded="lg"
      class="erp-date-picker-card"
      @update:model-value="handleDateSelected"
    />
  </v-menu>
</template>

<style scoped>
.erp-date-picker-input :deep(input) {
  cursor: pointer;
}
.erp-date-picker-card {
  width: 336px !important;
  max-width: calc(100vw - 32px) !important;
}
</style>

<style>
.erp-date-picker-menu-overlay {
  min-width: 0 !important;
  width: auto !important;
}
</style>
