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
    fileError.value = `Berkas terlalu besar (maksimal ${LICENSE_MAX_ARTIFACT_LENGTH / 1024} KB). Pastikan berkas yang dipilih adalah lisensi .lic.`;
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
    requestError.value = e instanceof Error ? e.message : 'Pemeriksaan lisensi gagal.';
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
    requestError.value = e instanceof Error ? e.message : 'Aktivasi lisensi gagal.';
  } finally {
    activating.value = false;
  }
}

const actionLabel = computed(() =>
  verification.value?.mode === 'RENEW' ? 'Perpanjang Lisensi' : verification.value?.mode === 'REPLACE' ? 'Ganti Lisensi' : 'Aktifkan Lisensi',
);
const currentId = computed(() => status.data.value?.license?.licenseId ?? null);
const limitText = (limits: Record<string, number | undefined>) =>
  [limits.maxActiveUsers ? `${limits.maxActiveUsers} pengguna aktif` : null, limits.maxCompanies ? `${limits.maxCompanies} perusahaan aktif` : null].filter(Boolean).join(', ') || 'Tanpa batas';
const openStatus = () => open('/admin/license', 'Lisensi', 'mdi-license', 'license');
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader
      title="Aktivasi Lisensi"
      subtitle="Aktivasi berjalan offline: kirim permintaan aktivasi ke penerbit lisensi, lalu unggah berkas lisensi bertanda tangan yang Anda terima."
    >
      <template #actions>
        <v-btn variant="outlined" class="text-none" prepend-icon="mdi-arrow-left" @click="openStatus">Status Lisensi</v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="result" type="success" variant="tonal" class="mb-4">
      <div class="wp-strong">{{ result.message }}</div>
      <div class="mt-1">Edisi saat ini: {{ result.status.edition === 'ENTERPRISE' ? 'Enterprise' : 'Community' }}.</div>
      <v-btn class="mt-3 text-none" color="primary" elevation="0" size="small" @click="openStatus">Lihat Status Lisensi</v-btn>
    </v-alert>

    <section class="wp-card mb-4" aria-labelledby="request-title">
      <div class="d-flex flex-wrap align-center justify-space-between ga-2 mb-2">
        <h2 id="request-title" class="wp-section-title mb-0">Permintaan aktivasi</h2>
        <v-btn v-if="deployment.data.value" size="small" variant="outlined" class="text-none" :prepend-icon="copied ? 'mdi-check' : 'mdi-content-copy'" @click="copyRequest">
          {{ copied ? 'Disalin' : 'Salin permintaan' }}
        </v-btn>
      </div>
      <p class="wp-hint mb-3">Kirim teks ini ke penerbit lisensi Nusa ERP. Lisensi diterbitkan khusus untuk Deployment ID instalasi ini. Teks ini tidak berisi kata sandi atau data rahasia.</p>
      <v-alert v-if="deployment.error.value" type="error" variant="tonal" density="compact">{{ deployment.error.value }}</v-alert>
      <v-skeleton-loader v-else-if="deployment.loading.value" type="paragraph" />
      <pre v-else-if="deployment.data.value" class="request">{{ deployment.data.value.activationRequest }}</pre>
    </section>

    <section class="wp-card mb-4" aria-labelledby="license-title">
      <h2 id="license-title" class="wp-section-title">Berkas lisensi</h2>
      <p class="wp-hint mb-3">
        Pilih berkas <span class="mono">.lic</span> atau tempel seluruh isinya.
        <template v-if="currentId">Lisensi terpasang saat ini: <span class="mono">{{ currentId }}</span>.</template>
      </p>
      <v-file-input
        v-model="file"
        label="Berkas lisensi"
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
        label="Isi lisensi"
        placeholder="-----BEGIN NUSA ERP LICENSE-----"
        variant="outlined"
        rows="7"
        auto-grow
        class="license-text mt-3"
        :counter="LICENSE_MAX_ARTIFACT_LENGTH"
        :error-messages="tooLong ? 'Isi lisensi terlalu panjang.' : undefined"
        spellcheck="false"
        autocomplete="off"
      />
      <div class="d-flex flex-wrap ga-2 mt-2">
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-shield-check-outline" :loading="verifying" :disabled="!trimmed || tooLong || activating" @click="verify">
          Periksa Lisensi
        </v-btn>
        <v-btn variant="text" class="text-none" :disabled="!text || verifying || activating" @click="text = ''; file = null">Kosongkan</v-btn>
      </div>
    </section>

    <v-alert v-if="requestError" type="error" variant="tonal" density="compact" class="mb-4">{{ requestError }}</v-alert>

    <section v-if="verification" class="wp-card" aria-labelledby="result-title" aria-live="polite">
      <h2 id="result-title" class="wp-section-title">Hasil pemeriksaan</h2>
      <v-alert v-if="verification.valid" type="success" variant="tonal" density="compact" class="mb-4">
        Tanda tangan digital valid dan lisensi berlaku untuk instalasi ini. {{ verification.mode ? INSTALL_MODE[verification.mode] : '' }}.
      </v-alert>
      <v-alert v-else type="error" variant="tonal" density="compact" class="mb-4">
        <div>{{ verification.error?.message }}</div>
        <ul v-if="verification.error?.details?.length" class="mt-1 mb-0 pl-4">
          <li v-for="d in verification.error.details" :key="d">{{ d }}</li>
        </ul>
      </v-alert>

      <template v-if="details">
        <p v-if="!verification.valid" class="wp-hint mb-3">Lisensi ini asli, tetapi tidak dapat dipasang. Detailnya:</p>
        <dl class="wp-facts mb-4">
          <div><dt>Organisasi</dt><dd>{{ details.licensedOrganization }}</dd></div>
          <div><dt>ID lisensi</dt><dd class="mono">{{ details.licenseId }}</dd></div>
          <div><dt>Deployment ID</dt><dd class="mono wrap">{{ details.deploymentId }}</dd></div>
          <div><dt>Berlaku</dt><dd>{{ formatDate(details.validFrom) }} s.d. {{ formatDate(details.expiresAt) }}</dd></div>
          <div><dt>Masa tenggang</dt><dd>{{ details.gracePeriodDays ? `${details.gracePeriodDays} hari` : 'Tidak ada' }}</dd></div>
          <div><dt>Modul</dt><dd>{{ details.modules.join(', ') || '—' }}</dd></div>
          <div><dt>Fitur</dt><dd>{{ details.features.join(', ') || '—' }}</dd></div>
          <div><dt>Batas penggunaan</dt><dd>{{ limitText(details.usageLimits) }}</dd></div>
          <div><dt>Kunci penanda tangan</dt><dd class="mono">{{ details.keyId }}</dd></div>
        </dl>
        <v-alert v-if="details.unrecognized.length" type="info" variant="tonal" density="compact" class="mb-4">
          Hak berikut tidak dikenali versi aplikasi ini dan tidak akan berlaku: {{ details.unrecognized.join(', ') }}.
        </v-alert>
      </template>

      <v-btn v-if="verification.valid" color="primary" elevation="0" class="text-none" prepend-icon="mdi-key-outline" :loading="activating" @click="requestActivation">
        {{ actionLabel }}
      </v-btn>
    </section>

    <ConfirmDialog
      v-model="confirmOpen"
      title="Ganti lisensi terpasang?"
      :message="`Lisensi ${currentId ?? ''} akan digantikan oleh ${details?.licenseId ?? ''}. Hak Enterprise mengikuti lisensi baru. Data dan modul yang terpasang tidak diubah.`"
      confirm-text="Ganti Lisensi"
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
