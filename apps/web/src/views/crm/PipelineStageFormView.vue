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
const isWonStage = ref(false);
const isFolded = ref(false);
const requirements = ref('');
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
        isWonStage.value = Boolean(stage.isWonStage);
        isFolded.value = Boolean(stage.isFolded);
        requirements.value = stage.requirements || '';
      } else {
        notFound.value = true;
      }
    } else {
      sequence.value = crmStore.stages.reduce((max, s) => Math.max(max, s.sequence), 0) + 10;
    }
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not load pipeline stages.';
  } finally {
    loading.value = false;
    setTimeout(() => (isDirty.value = false));
  }
});

watch([name, sequence, isDefault, isWonStage, isFolded, requirements], () => (isDirty.value = true));

function back() {
  open('/crm/stages', 'Stages', 'mdi-tune-variant', 'stages');
}

function onPositiveNumberKeydown(e: KeyboardEvent) {
  if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
}

async function save() {
  errors.value = {};
  error.value = null;
  if (!name.value.trim()) errors.value.name = 'Enter the stage name';
  const seq = Number(sequence.value);
  if (!Number.isFinite(seq) || seq < 1) errors.value.sequence = 'Sequence must be at least 1';
  if (Object.keys(errors.value).length) return;

  saving.value = true;
  try {
    const payload = {
      name: name.value.trim(),
      sequence: Math.floor(seq),
      isDefault: isDefault.value,
      isWonStage: isWonStage.value,
      isFolded: isFolded.value,
      requirements: requirements.value.trim() || null,
    };
    if (isEditing.value) await crmStore.updateStage(stageId.value!, payload);
    else await crmStore.createStage(payload);
    isDirty.value = false;
    back();
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not save the stage.';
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
      :title="isEditing ? `Edit stage ${originalName}` : 'New stage'"
      subtitle="Each stage is a column on the pipeline board, ordered left to right by sequence."
    >
      <template #actions>
        <v-btn variant="outlined" :disabled="saving" @click="discard">Discard</v-btn>
        <v-btn color="primary" variant="flat" prepend-icon="mdi-content-save-outline" :loading="saving" :disabled="loading || notFound" @click="save">
          Save
        </v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="notFound" type="error" variant="tonal" density="compact" class="mb-4">This stage was not found or has been deleted.</v-alert>
    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4" closable @click:close="error = null">{{ error }}</v-alert>

    <LoadingState v-if="loading" :rows="2" :columns="2" />
    <form v-else-if="!notFound" class="wp-card" @submit.prevent="save">
      <div class="wp-form-grid">
        <v-text-field v-model="name" label="Stage name *" placeholder="e.g. Contract negotiation" maxlength="80" :error-messages="errors.name" autofocus />
        <v-text-field
          v-model.number="sequence"
          label="Sequence *"
          type="number"
          min="1"
          step="5"
          hint="Lower numbers appear further left on the pipeline board."
          persistent-hint
          :error-messages="errors.sequence"
          @keydown="onPositiveNumberKeydown"
        />
      </div>
      <div class="mt-4 d-flex flex-column gap-3">
        <v-checkbox
          v-model="isDefault"
          label="Initial stage for new opportunities"
          color="primary"
          density="compact"
          hide-details
        />
        <v-checkbox
          v-model="isWonStage"
          label="Won Stage (Opportunities moved to this stage are automatically marked as Won)"
          color="success"
          density="compact"
          hide-details
        />
        <v-checkbox
          v-model="isFolded"
          label="Folded in Kanban by default (collapsed into slim column)"
          color="primary"
          density="compact"
          hide-details
        />
      </div>

      <div class="mt-4">
        <v-textarea
          v-model="requirements"
          label="Stage Requirements / Completion Criteria"
          placeholder="e.g. Quotation signed by client, 50% deposit received, NDA executed."
          rows="3"
          variant="outlined"
          density="comfortable"
          hint="Guidance displayed to sales reps when hovering the info icon on the pipeline board."
          persistent-hint
        />
      </div>
    </form>

    <ConfirmDialog
      v-model="discardOpen"
      title="Discard changes?"
      message="Your changes to this stage have not been saved."
      confirm-text="Discard changes"
      cancel-text="Keep editing"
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
  width: 100%;
}
</style>
