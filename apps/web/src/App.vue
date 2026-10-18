<script setup lang="ts">
import BusinessDesktopLayout from '@/layouts/BusinessDesktopLayout.vue';
</script>

<template>
  <v-app>
    <BusinessDesktopLayout />
  </v-app>
</template>

<style>
/* Global reset & typography for professional business OS */
html, body {
  margin: 0;
  padding: 0;
  font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  background-color: #0B0F19;
  color: #F8FAFC;
  overflow: hidden;
  height: 100%;
}

* {
  box-sizing: border-box;
}

::-webkit-scrollbar {
  width: 6px;
  height: 6px;
}

::-webkit-scrollbar-track {
  background: rgba(0, 0, 0, 0.2);
}

::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.15);
  border-radius: 3px;
}

::-webkit-scrollbar-thumb:hover {
  background: rgba(255, 255, 255, 0.25);
}
</style>
