<script setup lang="ts">
import BusinessDesktopLayout from '@/layouts/BusinessDesktopLayout.vue';
</script>

<template>
  <v-app>
    <BusinessDesktopLayout />
  </v-app>
</template>

<style>
/* avoid-ai-design-ignore: T1 */
/* Clean application viewport */
#app {
  width: 100%;
  min-height: 100vh;
  background-color: var(--erp-background);
}
</style>
