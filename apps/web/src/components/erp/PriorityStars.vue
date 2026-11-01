<script setup lang="ts">
import { computed } from 'vue';

const props = withDefaults(
  defineProps<{
    modelValue?: number;
    readonly?: boolean;
    size?: 'small' | 'medium' | 'large';
  }>(),
  {
    modelValue: 0,
    readonly: false,
    size: 'small',
  },
);

const emit = defineEmits<{
  (e: 'update:modelValue', value: number): void;
  (e: 'change', value: number): void;
}>();

const currentStars = computed(() => {
  const val = Number(props.modelValue);
  if (isNaN(val) || val < 0) return 0;
  return Math.min(3, Math.floor(val));
});

const starSize = computed(() => {
  if (props.size === 'large') return 22;
  if (props.size === 'medium') return 18;
  return 15;
});

function handleStarClick(event: MouseEvent, starIndex: number) {
  event.stopPropagation();
  if (props.readonly) return;
  let nextVal = starIndex;
  // If clicking the current single star, toggle off to 0
  if (starIndex === 1 && currentStars.value === 1) {
    nextVal = 0;
  }
  emit('update:modelValue', nextVal);
  emit('change', nextVal);
}
</script>

<template>
  <div class="priority-stars" :class="[`is-${size}`, { 'is-readonly': readonly }]" role="group" aria-label="Priority rating">
    <button
      v-for="star in 3"
      :key="star"
      type="button"
      class="star-btn"
      :class="{ 'is-active': star <= currentStars }"
      :disabled="readonly"
      :tabindex="readonly ? -1 : 0"
      :aria-label="`${star} star priority`"
      :title="readonly ? `${currentStars} stars` : `Set priority to ${star} star${star > 1 ? 's' : ''}`"
      @click="handleStarClick($event, star)"
    >
      <v-icon
        :icon="star <= currentStars ? 'mdi-star' : 'mdi-star-outline'"
        :size="starSize"
        class="star-icon"
      />
    </button>
  </div>
</template>

<style scoped>
.priority-stars {
  display: inline-flex;
  align-items: center;
  gap: 1px;
}

.star-btn {
  background: transparent;
  border: none;
  padding: 1px;
  margin: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  line-height: 1;
  color: var(--erp-border-strong, #cbd5e1);
  border-radius: var(--erp-radius-xs, 4px);
  cursor: pointer;
  transition: color 0.15s ease, transform 0.1s ease;
}

.star-btn:not(:disabled):hover {
  transform: scale(1.15);
  color: #f59e0b;
}

.star-btn.is-active {
  color: #f59e0b;
}

.priority-stars.is-readonly .star-btn {
  cursor: default;
  pointer-events: none;
}

.star-icon {
  display: inline-block;
  vertical-align: middle;
}
</style>
