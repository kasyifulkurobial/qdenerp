<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { MrpWorkCenterDto } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { useLeaveGuard } from '@/composables/useLeaveGuard';
import { useTabBack } from '@/composables/useTabNavigation';
import { manufacturingApi } from '@/features/manufacturing/manufacturing.service';

const route = useRoute();
const router = useRouter();
const tabBack = useTabBack();
const id = computed(() => (route.params.id as string | undefined) ?? null);
const isNew = computed(() => !id.value || id.value === 'new');
const existing = ref<MrpWorkCenterDto | null>(null);
const form = reactive({ code: '', name: '', costPerHour: 0, isActive: true });
const loading = ref(true);
const saving = ref(false);
const error = ref<string | null>(null);
const dirty = ref(false);
const discardOpen = ref(false);
const leaveGuard = useLeaveGuard(dirty, discardOpen);

onMounted(async () => {
  try {
    if (!isNew.value) {
      existing.value = (await manufacturingApi.getWorkCenters()).find((w) => w.id === id.value) ?? null;
      if (!existing.value) throw new Error('Work center not found');
      Object.assign(form, { code: existing.value.code, name: existing.value.name, costPerHour: Number(existing.value.costPerHour), isActive: existing.value.isActive });
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The work center could not be loaded';
  } finally {
    loading.value = false;
    dirty.value = false;
  }
});

async function save() {
  error.value = null;
  if (!form.code.trim() || form.name.trim().length < 2 || !(Number(form.costPerHour) >= 0)) {
    error.value = 'Enter a code, a name and the cost per hour (0 or more)';
    return;
  }
  saving.value = true;
  try {
    const payload = { code: form.code.trim(), name: form.name.trim(), costPerHour: Number(form.costPerHour), isActive: form.isActive, ...(existing.value ? { version: existing.value.version } : {}) };
    if (existing.value) await manufacturingApi.updateWorkCenter(existing.value.id, payload);
    else await manufacturingApi.createWorkCenter(payload);
    dirty.value = false;
    router.push('/manufacturing/work-centers');
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The work center could not be saved';
  } finally {
    saving.value = false;
  }
}
const touch = () => (dirty.value = true);
const discard = () => (dirty.value ? (discardOpen.value = true) : tabBack(() => router.push('/manufacturing/work-centers')));
function confirmDiscard() {
  if (leaveGuard.leave()) return;
  dirty.value = false;
  discardOpen.value = false;
  tabBack(() => router.push('/manufacturing/work-centers'));
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader :title="existing ? existing.name : 'New work center'" subtitle="Changing the rate affects new manufacturing orders; orders already created keep the rate they were planned with.">
      <template #actions>
        <v-btn variant="outlined" class="text-none" :disabled="saving" @click="discard">Discard</v-btn>
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="saving" :disabled="loading" @click="save">Save</v-btn>
      </template>
    </PageHeader>
    <LoadingState v-if="loading" :rows="2" :columns="3" />
    <template v-else>
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>
      <section class="wp-card">
        <div class="wp-form-grid">
          <v-text-field v-model="form.code" label="Code *" placeholder="OVEN-1" maxlength="20" density="comfortable" variant="outlined" @update:model-value="touch" />
          <v-text-field v-model="form.name" label="Name *" maxlength="100" density="comfortable" variant="outlined" @update:model-value="touch" />
          <v-text-field v-model.number="form.costPerHour" type="number" min="0" step="any" label="Cost per hour (Rp) *" density="comfortable" variant="outlined" @update:model-value="touch" />
          <v-switch v-if="existing" v-model="form.isActive" label="Active" color="primary" inset hide-details @update:model-value="touch" />
        </div>
      </section>
    </template>
    <ConfirmDialog v-model="discardOpen" title="Discard changes?" message="The work center is not saved." confirm-text="Discard changes" cancel-text="Stay here" color="error" icon="mdi-alert-outline" @confirm="confirmDiscard" />
  </div>
</template>
