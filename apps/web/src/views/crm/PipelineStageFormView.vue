<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import PageHeader from '@/components/common/PageHeader.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import { useLeaveGuard } from '@/composables/useLeaveGuard';
import { useTabNavigation } from '@/composables/useTabNavigation';
import { useCrmStore } from '@/stores/crm';

/** Full-page create/edit of a pipeline stage (column of the opportunity kanban). */
const route = useRoute();
const crmStore = useCrmStore();
const open = useTabNavigation('crm');

const stageId = computed(() => (typeof route.params.id === 'string' ? route.params.id : null));
const isEditing = computed(() => Boolean(stageId.value));

const name = ref('');
const sequence = ref(10);
const isDefault = ref(false);
const originalName = ref('');

const loading = ref(true);
const saving = ref(false);
const notFound = ref(false);
const error = ref<string | null>(null);
const errors = ref<{ name?: string; sequence?: string }>({});

const isDirty = ref(false);
const discardOpen = ref(false);
const leaveGuard = useLeaveGuard(isDirty, discardOpen);

onMounted(async () => {
  try {
    if (crmStore.stages.length === 0 || isEditing.value) await crmStore.fetchStages();
    if (isEditing.value) {
      const stage = crmStore.stages.find((s) => s.id === stageId.value);
      if (stage) {
        name.value = stage.name;
        originalName.value = stage.name;
        sequence.value = stage.sequence;
        isDefault.value = stage.isDefault;
      } else {
        notFound.value = true;
      }
    } else {
      sequence.value = crmStore.stages.reduce((max, s) => Math.max(max, s.sequence), 0) + 10;
    }
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Gagal memuat tahapan pipeline.';
  } finally {
    loading.value = false;
    setTimeout(() => (isDirty.value = false));
  }
});

watch([name, sequence, isDefault], () => (isDirty.value = true));

function back() {
  open('/crm/stages', 'Tahap Pipeline', 'mdi-tune-variant', 'stages');
}

function onPositiveNumberKeydown(e: KeyboardEvent) {
  if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
}

async function save() {
  errors.value = {};
  error.value = null;
  if (!name.value.trim()) errors.value.name = 'Nama tahapan wajib diisi';
  const seq = Number(sequence.value);
  if (!Number.isFinite(seq) || seq < 1) errors.value.sequence = 'Urutan minimal 1';
  if (Object.keys(errors.value).length) return;

  saving.value = true;
  try {
    const payload = { name: name.value.trim(), sequence: Math.floor(seq), isDefault: isDefault.value };
    if (isEditing.value) await crmStore.updateStage(stageId.value!, payload);
    else await crmStore.createStage(payload);
    isDirty.value = false;
    back();
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Gagal menyimpan tahapan pipeline.';
  } finally {
    saving.value = false;
  }
}

function discard() {
  if (isDirty.value) discardOpen.value = true;
  else back();
}

function confirmDiscard() {
  if (leaveGuard.leave()) return;
  isDirty.value = false;
  discardOpen.value = false;
  back();
}
</script>

<template>
  <div class="wp-page stage-form">
    <PageHeader
      :title="isEditing ? `Ubah tahapan ${originalName}` : 'Tahapan baru'"
      subtitle="Tahapan menjadi kolom papan pipeline, diurutkan dari kiri ke kanan menurut nomor urut."
    >
      <template #actions>
        <v-btn variant="outlined" :disabled="saving" @click="discard">Batal</v-btn>
        <v-btn color="primary" variant="flat" prepend-icon="mdi-content-save-outline" :loading="saving" :disabled="loading || notFound" @click="save">
          Simpan
        </v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="notFound" type="error" variant="tonal" density="compact" class="mb-4">Tahapan ini tidak ditemukan atau sudah dihapus.</v-alert>
    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = null">{{ error }}</v-alert>

    <LoadingState v-if="loading" :rows="2" :columns="2" />
    <form v-else-if="!notFound" class="wp-card" @submit.prevent="save">
      <div class="wp-form-grid">
        <v-text-field v-model="name" label="Nama tahapan *" placeholder="Contoh: Negosiasi kontrak" maxlength="80" :error-messages="errors.name" autofocus />
        <v-text-field
          v-model.number="sequence"
          label="Nomor urut *"
          type="number"
          min="1"
          step="5"
          hint="Angka lebih kecil tampil lebih kiri di papan pipeline."
          persistent-hint
          :error-messages="errors.sequence"
          @keydown="onPositiveNumberKeydown"
        />
      </div>
      <v-checkbox
        v-model="isDefault"
        label="Tahapan awal untuk peluang baru"
        color="primary"
        density="compact"
        hide-details
        class="mt-2"
      />
    </form>

    <ConfirmDialog
      v-model="discardOpen"
      title="Buang perubahan?"
      message="Perubahan pada tahapan ini belum disimpan."
      confirm-text="Buang perubahan"
      cancel-text="Lanjutkan mengubah"
      color="error"
      @confirm="confirmDiscard"
    />
  </div>
</template>

<style scoped>
.stage-form {
  padding: 20px var(--erp-page-pad);
}

.stage-form > * {
  max-width: 880px;
}
</style>
