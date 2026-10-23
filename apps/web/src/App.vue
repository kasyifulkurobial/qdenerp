<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import BusinessDesktopLayout from '@/layouts/BusinessDesktopLayout.vue';

const route = useRoute();
const isAuthRoute = computed(() => route.meta?.layout === 'auth' || route.name === 'login');
// Operational full-screen workspaces (POS register) render without the ERP shell; they provide their own way back
const isFocusRoute = computed(() => route.meta?.layout === 'focus');
</script>

<template>
  <v-app>
    <router-view v-if="isAuthRoute || isFocusRoute" />
    <BusinessDesktopLayout v-else />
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
