<script setup lang="ts">
defineProps<{ tone: { label: string; color: string; bg: string } }>();
</script>

<template>
  <span class="tone-chip" :style="{ color: tone.color, backgroundColor: tone.bg }">{{ tone.label }}</span>
</template>

<style scoped>
.tone-chip {
  display: inline-block;
  font-size: 12px;
  font-weight: 600;
  line-height: 1;
  padding: 5px 8px;
  border-radius: var(--erp-radius-sm);
  white-space: nowrap;
}
</style>
