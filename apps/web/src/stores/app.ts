import { defineStore } from 'pinia';
import { ref } from 'vue';

export const useAppStore = defineStore('app', () => {
  const isAppLauncherOpen = ref(false);
  const isCommandPaletteOpen = ref(false);
  const apiBaseUrl = ref(import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000/api/v1');

  function openAppLauncher() {
    isAppLauncherOpen.value = true;
    isCommandPaletteOpen.value = false;
  }

  function closeAppLauncher() {
    isAppLauncherOpen.value = false;
  }

  function toggleAppLauncher() {
    isAppLauncherOpen.value = !isAppLauncherOpen.value;
    if (isAppLauncherOpen.value) isCommandPaletteOpen.value = false;
  }

  function openCommandPalette() {
    isCommandPaletteOpen.value = true;
    isAppLauncherOpen.value = false;
  }

  function closeCommandPalette() {
    isCommandPaletteOpen.value = false;
  }

  function toggleCommandPalette() {
    isCommandPaletteOpen.value = !isCommandPaletteOpen.value;
    if (isCommandPaletteOpen.value) isAppLauncherOpen.value = false;
  }

  return {
    isAppLauncherOpen,
    isCommandPaletteOpen,
    apiBaseUrl,
    openAppLauncher,
    closeAppLauncher,
    toggleAppLauncher,
    openCommandPalette,
    closeCommandPalette,
    toggleCommandPalette,
  };
});
