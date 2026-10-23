<script setup lang="ts">
import { ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { apiClient } from '@/lib/api-client';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';
import { useLeaveGuard } from '@/composables/useLeaveGuard';
import PageHeader from '@/components/common/PageHeader.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';

const router = useRouter();
const authStore = useAuthStore();
const workspace = useWorkspaceStore();

const code = ref('');
const name = ref('');
const currency = ref('IDR');
const country = ref('ID');
const saving = ref(false);
const error = ref<string | null>(null);
const errors = ref<{ code?: string; name?: string; currency?: string; country?: string }>({});

const isDirty = ref(false);
const discardOpen = ref(false);
const leaveGuard = useLeaveGuard(isDirty, discardOpen);

watch([code, name, currency, country], () => (isDirty.value = true));

function backToList(notice?: string) {
  workspace.closeTab('workspace:company-new');
  router.push({ path: '/admin/companies', state: notice ? { notice } : undefined });
}

async function save() {
  errors.value = {};
  error.value = null;
  if (!code.value.trim()) errors.value.code = 'Kode wajib diisi';
  if (!name.value.trim()) errors.value.name = 'Nama entitas wajib diisi';
  if (!currency.value.trim()) errors.value.currency = 'Mata uang wajib diisi';
  if (!country.value.trim()) errors.value.country = 'Kode negara wajib diisi';
  if (Object.keys(errors.value).length) return;

  saving.value = true;
  try {
    await apiClient.post('/companies', {
      code: code.value.trim().toUpperCase(),
      name: name.value.trim(),
      currency: currency.value.trim().toUpperCase(),
      country: country.value.trim().toUpperCase(),
    });
    isDirty.value = false;
    // The company selector in the topbar lists the new company immediately
    await authStore.fetchMe();
    backToList(`Entitas ${name.value.trim()} berhasil ditambahkan.`);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Gagal menyimpan entitas.';
  } finally {
    saving.value = false;
  }
}

function discard() {
  if (isDirty.value) discardOpen.value = true;
  else backToList();
}

function confirmDiscard() {
  if (leaveGuard.leave()) return;
  isDirty.value = false;
  discardOpen.value = false;
  backToList();
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Entitas Baru" subtitle="Kantor pusat atau cabang baru langsung tersedia di pemilih entitas setelah disimpan.">
      <template #actions>
        <v-btn variant="text" class="text-none" :disabled="saving" @click="discard">Batal</v-btn>
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="saving" @click="save">Simpan</v-btn>
      </template>
    </PageHeader>

    <form class="form-card" novalidate @submit.prevent="save">
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>
      <div class="form-grid">
        <v-text-field
          v-model="code"
          label="Kode *"
          density="comfortable"
          variant="outlined"
          maxlength="10"
          hint="Maksimal 10 karakter, misalnya SBY01"
          persistent-hint
          :error-messages="errors.code"
          @update:model-value="(v: string) => (code = v.toUpperCase())"
        />
        <v-text-field v-model="name" label="Nama entitas *" density="comfortable" variant="outlined" :error-messages="errors.name" />
        <v-text-field
          v-model="currency"
          label="Mata uang pembukuan *"
          density="comfortable"
          variant="outlined"
          maxlength="3"
          hint="Kode ISO 3 huruf, misalnya IDR"
          persistent-hint
          :error-messages="errors.currency"
          @update:model-value="(v: string) => (currency = v.toUpperCase())"
        />
        <v-text-field
          v-model="country"
          label="Kode negara *"
          density="comfortable"
          variant="outlined"
          maxlength="2"
          hint="Kode ISO 2 huruf, misalnya ID"
          persistent-hint
          :error-messages="errors.country"
          @update:model-value="(v: string) => (country = v.toUpperCase())"
        />
      </div>
    </form>

    <ConfirmDialog
      v-model="discardOpen"
      title="Buang perubahan?"
      message="Data entitas baru belum disimpan."
      confirm-text="Buang perubahan"
      cancel-text="Tetap di sini"
      color="error"
      icon="mdi-alert-outline"
      @confirm="confirmDiscard"
    />
  </div>
</template>

<style scoped>
.form-card {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
  padding: 20px;
  max-width: 880px;
}

.form-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 12px 16px;
}
</style>
