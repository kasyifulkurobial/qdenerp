<script setup lang="ts">
import { computed } from 'vue';
import { useDisplay } from 'vuetify';
import PageHeader from './PageHeader.vue';
import ToneChip from './ToneChip.vue';
import RecordSmartButtons, { type SmartButtonItem } from './RecordSmartButtons.vue';

export interface RecordAction {
  id: string;
  label: string;
  icon?: string;
  onClick: () => void;
  /** The next step of the workflow: filled button. Keep it to one, at most two. */
  primary?: boolean;
  /** Destructive (cancel, mark as lost): always in the "More" menu, shown in the error colour */
  danger?: boolean;
  /** Rare actions (print, duplicate): "More" menu */
  secondary?: boolean;
  loading?: boolean;
  disabled?: boolean;
}

export interface RecordStep {
  key: string;
  label: string;
}

/**
 * Header of every record page (documents with a workflow, CRM records):
 *   breadcrumb · title + status · smart buttons (right)
 *   action buttons (left) ····················· stage bar (right)
 * On small screens only the primary actions stay visible (the rest go to "More") and the stage bar becomes a
 * single "current stage" control.
 */
const props = withDefaults(
  defineProps<{
    title: string;
    subtitle?: string;
    status?: { label: string; color: string; bg: string } | null;
    actions?: RecordAction[];
    smartButtons?: SmartButtonItem[];
    steps?: RecordStep[];
    currentStep?: string | null;
    /** Steps the user may click to move the record (e.g. CRM stages) */
    stepsClickable?: boolean;
  }>(),
  { subtitle: undefined, status: null, actions: () => [], smartButtons: () => [], steps: () => [], currentStep: null, stepsClickable: false },
);
const emit = defineEmits<{ step: [key: string] }>();

const { smAndDown } = useDisplay();

const visible = computed(() => props.actions.filter((a) => !a.danger && !a.secondary && (!smAndDown.value || a.primary)));
const overflow = computed(() => props.actions.filter((a) => !visible.value.includes(a)));
const currentIndex = computed(() => props.steps.findIndex((s) => s.key === props.currentStep));
const currentLabel = computed(() => props.steps[currentIndex.value]?.label ?? '');

function pickStep(key: string) {
  if (props.stepsClickable && key !== props.currentStep) emit('step', key);
}
</script>

<template>
  <div class="record-header">
    <PageHeader :title="title" :subtitle="subtitle">
      <template v-if="status" #title-extra><ToneChip :tone="status" /></template>
      <template v-if="smartButtons.length" #actions>
        <RecordSmartButtons :items="smartButtons" compact />
      </template>
    </PageHeader>

    <div v-if="actions.length || steps.length" class="control-bar">
      <div class="actions" role="toolbar" aria-label="Actions">
        <v-btn
          v-for="a in visible"
          :key="a.id"
          :color="a.primary ? 'primary' : undefined"
          :variant="a.primary ? 'flat' : 'outlined'"
          :prepend-icon="a.icon"
          :loading="a.loading"
          :disabled="a.disabled"
          class="text-none"
          @click="a.onClick"
        >
          {{ a.label }}
        </v-btn>
        <v-menu v-if="overflow.length" location="bottom start">
          <template #activator="{ props: menu }">
            <v-btn v-bind="menu" variant="outlined" class="text-none" append-icon="mdi-chevron-down" aria-label="More actions">More</v-btn>
          </template>
          <v-list density="compact" min-width="220" class="py-1">
            <v-list-item
              v-for="a in overflow"
              :key="a.id"
              :prepend-icon="a.icon"
              :disabled="a.disabled || a.loading"
              :base-color="a.danger ? 'error' : undefined"
              @click="a.onClick"
            >
              <v-list-item-title>{{ a.label }}</v-list-item-title>
            </v-list-item>
          </v-list>
        </v-menu>
      </div>

      <template v-if="steps.length">
        <!-- Small screens: the current stage, with the others in a menu when the record can move -->
        <div v-if="smAndDown" class="steps-compact">
          <v-menu v-if="stepsClickable" location="bottom end">
            <template #activator="{ props: menu }">
              <v-btn v-bind="menu" variant="outlined" class="text-none" append-icon="mdi-chevron-down" :aria-label="`Stage: ${currentLabel}. Change stage`">
                <span class="step-prefix">Stage:</span>{{ currentLabel }}
              </v-btn>
            </template>
            <v-list density="compact" min-width="200" class="py-1">
              <v-list-item v-for="s in steps" :key="s.key" :active="s.key === currentStep" color="primary" @click="pickStep(s.key)">
                <v-list-item-title>{{ s.label }}</v-list-item-title>
              </v-list-item>
            </v-list>
          </v-menu>
          <span v-else class="step-current"><span class="step-prefix">Status:</span>{{ currentLabel }}</span>
        </div>

        <ol v-else class="steps" aria-label="Stages">
          <li v-for="(s, i) in steps" :key="s.key">
            <component
              :is="stepsClickable ? 'button' : 'span'"
              :type="stepsClickable ? 'button' : undefined"
              class="step"
              :class="{ current: i === currentIndex, done: i < currentIndex, clickable: stepsClickable && i !== currentIndex }"
              :aria-current="i === currentIndex ? 'step' : undefined"
              :title="stepsClickable && i !== currentIndex ? `Move to ${s.label}` : undefined"
              @click="pickStep(s.key)"
            >
              <v-icon v-if="i < currentIndex" icon="mdi-check" size="14" aria-hidden="true" />
              {{ s.label }}
              <span class="sr-only">{{ i < currentIndex ? ' (done)' : i === currentIndex ? ' (current)' : '' }}</span>
            </component>
          </li>
        </ol>
      </template>
    </div>
  </div>
</template>

<style scoped>
.record-header {
  margin-bottom: 16px;
}

.record-header :deep(.page-header) {
  align-items: flex-start;
  margin-bottom: 12px;
}

.control-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px 16px;
  padding: 10px 0;
  border-top: 1.5px solid #BFC9DA;
  border-bottom: 1.5px solid #BFC9DA;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

/* Outlined action buttons with strong neutral border */
.actions :deep(.v-btn--variant-outlined) {
  border: 1.5px solid #BFC9DA !important;
  color: var(--erp-text-primary, #0E1B33) !important;
  background-color: var(--erp-surface, #FFFFFF) !important;
  font-weight: 500;
}

.actions :deep(.v-btn--variant-outlined .v-btn__overlay),
.actions :deep(.v-btn--variant-outlined .v-btn__border) {
  border: none !important;
  border-color: transparent !important;
  opacity: 0 !important;
}

.actions :deep(.v-btn--variant-outlined:hover) {
  background-color: var(--erp-primary-soft, #E4EEFA) !important;
  border-color: #0F4F9C !important;
  color: #344C40 !important;
}

/* Stage pipeline with strong neutral border and high-contrast stages */
.steps {
  display: inline-flex;
  align-items: stretch;
  margin: 0;
  padding: 0;
  list-style: none;
  margin-left: auto;
  border: 1.5px solid #BFC9DA;
  border-radius: var(--erp-radius-md, 6px);
  overflow-x: auto;
  max-width: 100%;
  scrollbar-width: none;
  -ms-overflow-style: none;
  background-color: var(--erp-surface, #FFFFFF);
  box-shadow: 0 1px 2px rgba(14, 27, 51, 0.05);
}

.steps::-webkit-scrollbar {
  display: none;
}

.steps li {
  position: relative;
  display: flex;
  align-items: stretch;
  flex-shrink: 0;
}

.steps li + li {
  border-left: 1.5px solid #BFC9DA;
}

.step {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 34px;
  padding: 0 16px;
  border: none;
  background-color: #FFFFFF;
  color: #37473F;
  font: inherit;
  font-size: var(--erp-fs-table, 13px);
  font-weight: 500;
  white-space: nowrap;
  transition: all 0.15s ease;
}

.step.done {
  background-color: #D4E3F7;
  color: #142E20 !important;
  font-weight: 600;
}

.step.current {
  background-color: #344C40;
  color: #FFFFFF !important;
  font-weight: 700;
}

.step:not(.current):not(.done) {
  background-color: #F8FAF8;
  color: #37473F;
}

.step.clickable {
  cursor: pointer;
}

.step.clickable:hover:not(.current) {
  background-color: #E4EEFA;
  color: #0E1B33;
}

.step:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: -2px;
}

.steps-compact {
  margin-left: auto;
}

.step-current {
  display: inline-flex;
  align-items: center;
  height: 34px;
  padding: 0 14px;
  border-radius: var(--erp-radius-md, 6px);
  border: 1.5px solid #BFC9DA;
  background-color: #344C40;
  color: #FFFFFF;
  font-size: var(--erp-fs-table, 13px);
  font-weight: 700;
}

.step-prefix {
  margin-right: 4px;
  font-weight: 400;
  color: rgba(255, 255, 255, 0.75);
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
</style>
