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
  width: 100vw;
  height: 100vh;
  overflow: hidden;
  background-color: var(--erp-background);
}
</style>
