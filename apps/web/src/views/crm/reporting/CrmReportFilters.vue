<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { commercialApi } from '@/features/commercial/api';
import { useCrmStore } from '@/stores/crm';
import AppDatePicker from '@/components/common/AppDatePicker.vue';

/** Filter row shared by the CRM report pages. Each page turns on the filters its data supports. */
export interface CrmReportFilterState {
  dateFrom: string | null;
  dateTo: string | null;
  teamId: string | null;
  ownerId: string | null;
  stageId: string | null;
}

const props = withDefaults(
  defineProps<{
    modelValue: CrmReportFilterState;
    date?: boolean;
    team?: boolean;
    owner?: boolean;
    stage?: boolean;
    ownerLabel?: string;
  }>(),
  { date: true, team: true, owner: true, stage: false, ownerLabel: 'Salesperson' },
);
const emit = defineEmits<{ (e: 'update:modelValue', value: CrmReportFilterState): void }>();

const crmStore = useCrmStore();
const teams = ref<Array<{ id: string; name: string }>>([]);
const users = ref<Array<{ id: string; fullName: string }>>([]);

onMounted(async () => {
  const jobs: Promise<unknown>[] = [];
  if (props.team) jobs.push(commercialApi.listSalesTeams().then((t) => (teams.value = t.map((x) => ({ id: x.id, name: x.name })))).catch(() => undefined));
  if (props.owner) jobs.push(commercialApi.getCompanyUsers().then((u) => (users.value = u)).catch(() => undefined));
  if (props.stage && crmStore.stages.length === 0) jobs.push(crmStore.fetchStages());
  await Promise.all(jobs);
});

const stageItems = computed(() => crmStore.stages.map((s) => ({ value: s.id, title: s.name })));
const teamItems = computed(() => teams.value.map((t) => ({ value: t.id, title: t.name })));
const userItems = computed(() => users.value.map((u) => ({ value: u.id, title: u.fullName })));

function set<K extends keyof CrmReportFilterState>(key: K, value: CrmReportFilterState[K]) {
  emit('update:modelValue', { ...props.modelValue, [key]: value || null });
}
</script>

<template>
  <div class="wp-toolbar report-filters">
    <template v-if="date">
      <AppDatePicker :model-value="modelValue.dateFrom" label="From" density="compact" hide-details class="report-date" @update:model-value="set('dateFrom', $event)" />
      <AppDatePicker :model-value="modelValue.dateTo" label="To" density="compact" hide-details class="report-date" @update:model-value="set('dateTo', $event)" />
    </template>
    <v-select v-if="stage" :model-value="modelValue.stageId" :items="stageItems" label="Stage" density="compact" hide-details clearable @update:model-value="set('stageId', $event)" />
    <v-select v-if="team" :model-value="modelValue.teamId" :items="teamItems" label="Sales team" density="compact" hide-details clearable @update:model-value="set('teamId', $event)" />
    <v-select v-if="owner" :model-value="modelValue.ownerId" :items="userItems" :label="ownerLabel" density="compact" hide-details clearable @update:model-value="set('ownerId', $event)" />
    <slot />
  </div>
</template>

<style scoped>
.report-filters {
  min-width: 0;
}
.report-date {
  flex: 0 1 160px;
  min-width: 140px;
}
</style>

<style>
/* Narrow screens: report filters and graph controls use the full row instead of 200px columns */
@media (max-width: 720px) {
  .report-page .wp-toolbar .v-input {
    flex: 1 1 100%;
  }
  .report-page .wp-toolbar .report-date {
    flex: 1 1 calc(50% - 6px);
    min-width: 120px;
  }
}
</style>
