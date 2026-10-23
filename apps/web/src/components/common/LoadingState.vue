<script setup lang="ts">
withDefaults(
  defineProps<{
    rows?: number;
    columns?: number;
    height?: number;
  }>(),
  {
    rows: 5,
    columns: 6,
    height: 48,
  },
);
</script>

<template>
  <div class="erp-loading-state">
    <div
      v-for="r in rows"
      :key="r"
      class="skeleton-row"
      :style="{ height: `${height}px` }"
    >
      <div
        v-for="c in columns"
        :key="c"
        class="skeleton-cell"
        :style="{ width: c === 1 ? '30%' : c === 2 ? '20%' : '15%' }"
      />
    </div>
  </div>
</template>

<style scoped>
.erp-loading-state {
  display: flex;
  flex-direction: column;
  width: 100%;
}

.skeleton-row {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 0 16px;
  border-bottom: 1px solid var(--erp-divider);
}

.skeleton-cell {
  height: 16px;
  border-radius: 4px;
  background: linear-gradient(
    90deg,
    var(--erp-hover) 25%,
    #E4EAE3 37%,
    var(--erp-hover) 63%
  );
  background-size: 400% 100%;
  animation: skeleton-pulse 1.4s ease infinite;
}

@keyframes skeleton-pulse {
  0% {
    background-position: 100% 50%;
  }
  100% {
    background-position: 0 50%;
  }
}

@media (prefers-reduced-motion: reduce) {
  * {
    animation: none !important;
  }
}
</style>
