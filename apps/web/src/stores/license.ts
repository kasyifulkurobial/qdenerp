import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import type { LicenseEntitlementsDto } from '@nusa-erp/core-manifest';
import { licensingApi } from '@/features/licensing/licensing.service';

/**
 * Resolved edition and entitlements from the server, used only to hide or lock UI.
 * The backend enforces every license decision; nothing here is an authorization source.
 */
export const useLicenseStore = defineStore('license', () => {
  const entitlements = ref<LicenseEntitlementsDto | null>(null);
  let pending: Promise<void> | null = null;

  async function load(force = false): Promise<void> {
    if (entitlements.value && !force) return;
    if (pending && !force) return pending;
    pending = licensingApi
      .getEntitlements()
      .then((e) => {
        entitlements.value = e;
      })
      .catch(() => {
        // Unknown until the next load; the server still refuses anything unlicensed
      })
      .finally(() => {
        pending = null;
      });
    return pending;
  }

  const edition = computed(() => entitlements.value?.edition ?? 'COMMUNITY');
  const state = computed(() => entitlements.value?.state ?? 'COMMUNITY');
  const hasModule = (id: string) => entitlements.value?.modules.includes(id) ?? false;
  const hasFeature = (key: string) => entitlements.value?.features.includes(key) ?? false;

  return { entitlements, edition, state, load, hasModule, hasFeature };
});
