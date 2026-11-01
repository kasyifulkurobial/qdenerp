<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { LICENSE_MAX_ARTIFACT_LENGTH, type LicenseActivationResultDto, type LicenseVerificationDto } from '@nusa-erp/core-manifest';
import PageHeader from '@/components/common/PageHeader.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import { useRequest } from '@/composables/useRequest';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { useLicenseStore } from '@/stores/license';
import { useModuleRegistryStore } from '@/stores/moduleRegistry';
import { licensingApi } from '@/features/licensing/licensing.service';
import { INSTALL_MODE } from '@/features/licensing/licensing.meta';
import { formatDate } from '@/features/invoicing/invoicing.meta';

const licenseStore = useLicenseStore();
const registry = useModuleRegistryStore();
const open = useTabNavigation('workspace');

const deployment = useRequest(() => licensingApi.getDeployment());
const status = useRequest(() => licensingApi.getStatus());
onMounted(() => {
  deployment.run();
  status.run();
});

const text = ref('');
const file = ref<File | File[] | null>(null);
const fileError = ref<string | null>(null);
const verifying = ref(false);
const verification = ref<LicenseVerificationDto | null>(null);
const requestError = ref<string | null>(null);
const activating = ref(false);
const confirmOpen = ref(false);
const result = ref<LicenseActivationResultDto | null>(null);
const copied = ref(false);

// Any edit invalidates the previous verification: only what was checked can be activated
watch(text, () => {
  verification.value = null;
  requestError.value = null;
});

watch(file, async (value) => {
  fileError.value = null;
  const f = Array.isArray(value) ? value[0] : value;
  if (!f) return;
  if (f.size > LICENSE_MAX_ARTIFACT_LENGTH) {
    fileError.value = `The file is too large (at most ${LICENSE_MAX_ARTIFACT_LENGTH / 1024} KB). Make sure you selected a .lic license file.`;
    return;
  }
  text.value = (await f.text()).trim();
});

const trimmed = computed(() => text.value.trim());
const tooLong = computed(() => trimmed.value.length > LICENSE_MAX_ARTIFACT_LENGTH);
const details = computed(() => verification.value?.license ?? null);

async function copyRequest() {
  if (!deployment.data.value) return;
  try {
    await navigator.clipboard.writeText(deployment.data.value.activationRequest);
    copied.value = true;
    setTimeout(() => (copied.value = false), 2000);
  } catch {
    copied.value = false;
  }
}

async function verify() {
  verifying.value = true;
  requestError.value = null;
  result.value = null;
  try {
    verification.value = await licensingApi.verify(trimmed.value);
  } catch (e) {
    requestError.value = e instanceof Error ? e.message : 'The license could not be checked.';
  } finally {
    verifying.value = false;
  }
}

function requestActivation() {
  if (verification.value?.mode === 'REPLACE') confirmOpen.value = true;
  else activate();
}

async function activate() {
  confirmOpen.value = false;
  activating.value = true;
  requestError.value = null;
  try {
    const call = verification.value?.mode === 'RENEW' ? licensingApi.renew : licensingApi.activate;
    result.value = await call(trimmed.value);
    verification.value = null;
    text.value = '';
    file.value = null;
    await Promise.all([licenseStore.load(true), registry.fetchCatalog(), registry.fetchNavigation(), status.run()]);
  } catch (e) {
    // The server re-checks everything; a conflict here means the installed license changed since verification
    requestError.value = e instanceof Error ? e.message : 'The license could not be activated.';
  } finally {
    activating.value = false;
  }
}

const actionLabel = computed(() =>
  verification.value?.mode === 'RENEW' ? 'Renew license' : verification.value?.mode === 'REPLACE' ? 'Replace license' : 'Activate license',
);
const currentId = computed(() => status.data.value?.license?.licenseId ?? null);
const limitText = (limits: Record<string, number | undefined>) =>
  [limits.maxActiveUsers ? `${limits.maxActiveUsers} active users` : null, limits.maxCompanies ? `${limits.maxCompanies} active companies` : null].filter(Boolean).join(', ') || 'Unlimited';
const openStatus = () => open('/admin/license', 'License', 'mdi-license', 'license');
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader
      title="License activation"
      subtitle="Activation works offline: send the activation request to the license issuer, then upload the signed license file you receive."
    >
      <template #actions>
        <v-btn variant="outlined" class="text-none" prepend-icon="mdi-arrow-left" @click="openStatus">License status</v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="result" type="success" variant="tonal" class="mb-4">
      <div class="wp-strong">{{ result.message }}</div>
      <div class="mt-1">Current edition: {{ result.status.edition === 'ENTERPRISE' ? 'Enterprise' : 'Community' }}.</div>
      <v-btn class="mt-3 text-none" color="primary" elevation="0" size="small" @click="openStatus">View license status</v-btn>
    </v-alert>

    <section class="wp-card mb-4" aria-labelledby="request-title">
      <div class="d-flex flex-wrap align-center justify-space-between ga-2 mb-2">
        <h2 id="request-title" class="wp-section-title mb-0">Activation request</h2>
        <v-btn v-if="deployment.data.value" size="small" variant="outlined" class="text-none" :prepend-icon="copied ? 'mdi-check' : 'mdi-content-copy'" @click="copyRequest">
          {{ copied ? 'Copied' : 'Copy request' }}
        </v-btn>
      </div>
      <p class="wp-hint mb-3">Send this text to the Nusa ERP license issuer. The license is issued for the Deployment ID of this installation only. The text contains no passwords or confidential data.</p>
      <v-alert v-if="deployment.error.value" type="error" variant="tonal" density="compact">{{ deployment.error.value }}</v-alert>
      <v-skeleton-loader v-else-if="deployment.loading.value" type="paragraph" />
      <pre v-else-if="deployment.data.value" class="request">{{ deployment.data.value.activationRequest }}</pre>
    </section>

    <section class="wp-card mb-4" aria-labelledby="license-title">
      <h2 id="license-title" class="wp-section-title">License file</h2>
      <p class="wp-hint mb-3">
        Choose a <span class="mono">.lic</span> file or paste its full content.
        <template v-if="currentId">Currently installed license: <span class="mono">{{ currentId }}</span>.</template>
      </p>
      <v-file-input
        v-model="file"
        label="License file"
        accept=".lic,.txt"
        prepend-icon=""
        prepend-inner-icon="mdi-file-key-outline"
        variant="outlined"
        density="comfortable"
        :error-messages="fileError ?? undefined"
        class="mb-2"
        hide-details="auto"
      />
      <v-textarea
        v-model="text"
        label="License content"
        placeholder="-----BEGIN NUSA ERP LICENSE-----"
        variant="outlined"
        rows="7"
        auto-grow
        class="license-text mt-3"
        :counter="LICENSE_MAX_ARTIFACT_LENGTH"
        :error-messages="tooLong ? 'The license content is too long.' : undefined"
        spellcheck="false"
        autocomplete="off"
      />
      <div class="d-flex flex-wrap ga-2 mt-2">
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-shield-check-outline" :loading="verifying" :disabled="!trimmed || tooLong || activating" @click="verify">
          Check license
        </v-btn>
        <v-btn variant="text" class="text-none" :disabled="!text || verifying || activating" @click="text = ''; file = null">Clear</v-btn>
      </div>
    </section>

    <v-alert v-if="requestError" type="error" variant="tonal" density="compact" class="mb-4">{{ requestError }}</v-alert>

    <section v-if="verification" class="wp-card" aria-labelledby="result-title" aria-live="polite">
      <h2 id="result-title" class="wp-section-title">Check result</h2>
      <v-alert v-if="verification.valid" type="success" variant="tonal" density="compact" class="mb-4">
        The digital signature is valid and the license applies to this installation. {{ verification.mode ? INSTALL_MODE[verification.mode] : '' }}.
      </v-alert>
      <v-alert v-else type="error" variant="tonal" density="compact" class="mb-4">
        <div>{{ verification.error?.message }}</div>
        <ul v-if="verification.error?.details?.length" class="mt-1 mb-0 pl-4">
          <li v-for="d in verification.error.details" :key="d">{{ d }}</li>
        </ul>
      </v-alert>

      <template v-if="details">
        <p v-if="!verification.valid" class="wp-hint mb-3">This license is genuine but cannot be installed. Details:</p>
        <dl class="wp-facts mb-4">
          <div><dt>Organization</dt><dd>{{ details.licensedOrganization }}</dd></div>
          <div><dt>License ID</dt><dd class="mono">{{ details.licenseId }}</dd></div>
          <div><dt>Deployment ID</dt><dd class="mono wrap">{{ details.deploymentId }}</dd></div>
          <div><dt>Valid</dt><dd>{{ formatDate(details.validFrom) }} to {{ formatDate(details.expiresAt) }}</dd></div>
          <div><dt>Grace period</dt><dd>{{ details.gracePeriodDays ? `${details.gracePeriodDays} days` : 'None' }}</dd></div>
          <div><dt>Modules</dt><dd>{{ details.modules.join(', ') || '—' }}</dd></div>
          <div><dt>Features</dt><dd>{{ details.features.join(', ') || '—' }}</dd></div>
          <div><dt>Usage limits</dt><dd>{{ limitText(details.usageLimits) }}</dd></div>
          <div><dt>Signing key</dt><dd class="mono">{{ details.keyId }}</dd></div>
        </dl>
        <v-alert v-if="details.unrecognized.length" type="info" variant="tonal" density="compact" class="mb-4">
          These entitlements are not recognized by this version of the application and will not apply: {{ details.unrecognized.join(', ') }}.
        </v-alert>
      </template>

      <v-btn v-if="verification.valid" color="primary" elevation="0" class="text-none" prepend-icon="mdi-key-outline" :loading="activating" @click="requestActivation">
        {{ actionLabel }}
      </v-btn>
    </section>

    <ConfirmDialog
      v-model="confirmOpen"
      title="Replace the installed license?"
      :message="`License ${currentId ?? ''} will be replaced by ${details?.licenseId ?? ''}. Enterprise entitlements follow the new license. Data and installed modules are not changed.`"
      confirm-text="Replace license"
      :loading="activating"
      @confirm="activate"
    />
  </div>
</template>

<style scoped>
.mono,
.request,
.license-text :deep(textarea) {
  font-family: ui-monospace, 'Cascadia Mono', Consolas, 'Liberation Mono', monospace;
  font-size: 13px;
  letter-spacing: 0;
}

.request {
  margin: 0;
  padding: 12px 14px;
  background-color: var(--erp-background);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  color: var(--erp-text-primary);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.wrap {
  overflow-wrap: anywhere;
}
</style>
