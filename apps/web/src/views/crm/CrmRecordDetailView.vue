<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { CrmActivityDto } from '@nusa-erp/core-manifest';
import { useCrmStore } from '@/stores/crm';
import { useWorkspaceStore } from '@/stores/workspace';
import { useAuthStore } from '@/stores/auth';
import { useTabNavigation } from '@/composables/useTabNavigation';
import PageHeader from '@/components/common/PageHeader.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import ToneChip from '@/components/common/ToneChip.vue';
import RecordSmartButtons, { type SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import ConvertLeadModal from './ConvertLeadModal.vue';
import OpportunityLostModal from './OpportunityLostModal.vue';

const route = useRoute();
const crmStore = useCrmStore();
const workspaceStore = useWorkspaceStore();
const authStore = useAuthStore();
const openTab = useTabNavigation('crm');

const recordId = computed(() => String(route.params.id));
const record = computed(() => crmStore.currentRecord);

const isLead = computed(() => record.value?.recordType === 'LEAD');
const isOpportunity = computed(() => record.value?.recordType === 'OPPORTUNITY');

const isConvertModalOpen = ref(false);
const isLostModalOpen = ref(false);
const activitiesEl = ref<HTMLElement | null>(null);

const canUpdate = computed(() => authStore.hasPermission('crm.update'));

const smartButtons = computed<SmartButtonItem[]>(() => {
  if (!record.value) return [];
  const items: SmartButtonItem[] = [];
  if (record.value.contactId) {
    items.push({
      id: 'contact',
      label: record.value.contactName || 'Kontak',
      icon: 'mdi-account-outline',
      module: 'contacts',
      onClick: () => openContactDetail(record.value!.contactId!),
    });
  }
  if (isOpportunity.value) {
    items.push({ id: 'sales-quotes', label: 'Penawaran penjualan', icon: 'mdi-file-document-outline', module: 'sales', targetPath: '/sales/quotations' });
  }
  items.push({
    id: 'activities',
    label: 'Aktivitas',
    icon: 'mdi-calendar-check-outline',
    count: record.value.activities?.length ?? 0,
    onClick: () => activitiesEl.value?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
  });
  return items;
});

const subtitle = computed(() => {
  if (!record.value) return '';
  const who = record.value.contactName || record.value.contact?.name;
  return [isLead.value ? 'Prospek' : 'Peluang', who].filter(Boolean).join(' · ');
});

function handleEditRecord() {
  if (!record.value) return;
  const path = isLead.value ? `/crm/leads/${record.value.id}/edit` : `/crm/opportunities/${record.value.id}/edit`;
  openTab(path, `Ubah: ${record.value.title}`, isLead.value ? 'mdi-account-edit-outline' : 'mdi-pencil-outline', isLead.value ? 'lead-edit' : 'opportunity-edit', record.value.id);
}

async function loadRecord() {
  if (!recordId.value) return;
  if (crmStore.stages.length === 0) await crmStore.fetchStages();

  if (route.path.includes('/crm/leads')) await crmStore.fetchLeadById(recordId.value);
  else await crmStore.fetchOpportunityById(recordId.value);

  if (record.value) {
    const isLd = record.value.recordType === 'LEAD';
    workspaceStore.updateTabTitle(
      `crm:${isLd ? 'lead-detail' : 'opportunity-detail'}:${record.value.id}`,
      `${isLd ? 'Prospek' : 'Peluang'}: ${record.value.title}`,
    );
  }
}

onMounted(loadRecord);
watch(() => route.params.id, loadRecord);

function formatIdr(amount: string | number | undefined | null): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : Number(amount || 0);
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(num || 0);
}

const formatDateTime = (iso: string) => new Date(iso).toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

const canMoveStage = computed(() => canUpdate.value && isOpportunity.value && record.value?.status === 'ACTIVE');

async function handleStageClick(stageId: string) {
  if (!canMoveStage.value || stageId === record.value?.stageId) return;
  await crmStore.changeOpportunityStage(record.value!.id, stageId);
  await loadRecord();
}

async function handleMarkWon() {
  if (!record.value) return;
  await crmStore.markOpportunityWon(record.value.id);
  await loadRecord();
}

async function handleReopen() {
  if (!record.value) return;
  await crmStore.reopenOpportunity(record.value.id);
  await loadRecord();
}

async function toggleActivityComplete(act: CrmActivityDto) {
  const nextStatus = act.status === 'COMPLETED' ? 'PENDING' : 'COMPLETED';
  await crmStore.updateActivity(act.id, { status: nextStatus });
  await loadRecord();
}

// Activities open on a full page; the record is preset and the page returns here afterwards
function openAddActivity() {
  if (!record.value) return;
  const q = new URLSearchParams({ recordId: record.value.id, recordTitle: record.value.title, from: route.fullPath });
  openTab(`/crm/activities/new?${q}`, 'Aktivitas baru', 'mdi-plus-box-outline', 'activity-new');
}

function openEditActivity(act: CrmActivityDto) {
  openTab(`/crm/activities/${act.id}/edit?${new URLSearchParams({ from: route.fullPath })}`, act.title, 'mdi-calendar-edit', 'activity-edit', act.id);
}

const openContactsTab = useTabNavigation('contacts');
function openContactDetail(contactId: string) {
  openContactsTab(`/contacts/${contactId}`, record.value?.contactName || 'Detail kontak', 'mdi-account-outline', 'contact-detail', contactId);
}

const OVERDUE_TONE = { label: 'Terlewat', color: 'var(--erp-status-error)', bg: 'var(--erp-status-error-bg)' };
</script>

<template>
  <div class="wp-page record-page">
    <LoadingState v-if="crmStore.isLoading && !record" :rows="4" :columns="3" />

    <div v-else-if="record">
      <PageHeader :title="record.title" :subtitle="subtitle">
        <template #actions>
          <v-btn
            v-if="isLead && record.status === 'ACTIVE' && canUpdate"
            color="primary"
            variant="flat"
            prepend-icon="mdi-transit-connection-variant"
            @click="isConvertModalOpen = true"
          >
            Konversi ke peluang
          </v-btn>
          <template v-if="isOpportunity && canUpdate">
            <v-btn v-if="record.status === 'ACTIVE'" color="primary" variant="flat" prepend-icon="mdi-trophy-outline" @click="handleMarkWon">
              Tandai menang
            </v-btn>
            <v-btn v-if="record.status === 'ACTIVE'" color="error" variant="text" prepend-icon="mdi-close-circle-outline" @click="isLostModalOpen = true">
              Tandai kalah
            </v-btn>
            <v-btn v-if="record.status === 'WON' || record.status === 'LOST'" variant="outlined" prepend-icon="mdi-refresh" @click="handleReopen">
              Buka kembali
            </v-btn>
          </template>
          <v-btn v-if="canUpdate" variant="outlined" prepend-icon="mdi-pencil-outline" @click="handleEditRecord">Ubah</v-btn>
        </template>
      </PageHeader>

      <!-- Status, and for opportunities the pipeline stages (click a stage to move an active opportunity) -->
      <div class="record-status">
        <ErpStatusChip :status="record.status" />
        <ol v-if="isOpportunity" class="stage-steps" aria-label="Tahapan pipeline">
          <li v-for="st in crmStore.stages" :key="st.id">
            <button
              type="button"
              class="stage-step"
              :class="{ current: st.id === record.stageId }"
              :disabled="!canMoveStage && st.id !== record.stageId"
              :aria-current="st.id === record.stageId ? 'step' : undefined"
              :title="canMoveStage && st.id !== record.stageId ? `Pindahkan ke ${st.name}` : undefined"
              @click="handleStageClick(st.id)"
            >
              <v-icon :icon="st.id === record.stageId ? 'mdi-check-circle' : 'mdi-circle-outline'" size="15" />
              <span>{{ st.name }}</span>
            </button>
          </li>
        </ol>
      </div>

      <v-alert v-if="record.status === 'LOST' && record.lostReason" type="error" variant="tonal" density="compact" class="mb-4">
        Alasan kalah: {{ record.lostReason }}
      </v-alert>

      <RecordSmartButtons :items="smartButtons" />

      <div class="record-grid">
        <article class="wp-card">
          <section class="wp-doc-section">
            <h2 class="wp-doc-section-title">Nilai dan prioritas</h2>
            <dl class="wp-facts">
              <div>
                <dt>Estimasi nilai</dt>
                <dd>{{ formatIdr(record.expectedRevenue) }}</dd>
              </div>
              <div>
                <dt>Probabilitas</dt>
                <dd>
                  {{ record.probability }}%
                  <v-progress-linear :model-value="record.probability" color="primary" height="4" rounded class="mt-1 prob-bar" aria-hidden="true" />
                </dd>
              </div>
              <div v-if="isOpportunity">
                <dt>Target penutupan</dt>
                <dd>{{ record.expectedClosingDate ? new Date(record.expectedClosingDate).toLocaleDateString('id-ID', { dateStyle: 'long' }) : 'Belum ditentukan' }}</dd>
              </div>
              <div>
                <dt>Prioritas</dt>
                <dd><ErpStatusChip :status="record.priority" /></dd>
              </div>
              <div>
                <dt>Sumber</dt>
                <dd>{{ record.source || '—' }}</dd>
              </div>
            </dl>
          </section>

          <section class="wp-doc-section">
            <div class="section-head">
              <h2 class="wp-doc-section-title">Kontak</h2>
              <v-btn v-if="record.contactId" variant="text" size="small" prepend-icon="mdi-open-in-new" @click="openContactDetail(record.contactId)">
                Buka kontak
              </v-btn>
            </div>
            <dl class="wp-facts">
              <div>
                <dt>Nama kontak</dt>
                <dd>{{ record.contactName || record.contact?.name || 'Belum ditautkan' }}</dd>
              </div>
              <div>
                <dt>Penanggung jawab</dt>
                <dd>{{ record.owner?.fullName || 'Belum ditugaskan' }}</dd>
              </div>
              <div>
                <dt>Email</dt>
                <dd>{{ record.email || '—' }}</dd>
              </div>
              <div>
                <dt>Telepon</dt>
                <dd>{{ record.phone || '—' }}</dd>
              </div>
            </dl>
          </section>

          <section v-if="record.description" class="wp-doc-section">
            <h2 class="wp-doc-section-title">Catatan</h2>
            <p class="record-notes">{{ record.description }}</p>
          </section>

          <section class="wp-doc-section">
            <h2 class="wp-doc-section-title">Informasi sistem</h2>
            <dl class="wp-facts meta-facts">
              <div>
                <dt>Dibuat</dt>
                <dd>{{ formatDateTime(record.createdAt) }}</dd>
              </div>
              <div v-if="record.convertedAt">
                <dt>Dikonversi</dt>
                <dd>{{ formatDateTime(record.convertedAt) }}</dd>
              </div>
              <div>
                <dt>Versi</dt>
                <dd>{{ record.version }}</dd>
              </div>
              <div>
                <dt>ID</dt>
                <dd class="record-id">{{ record.id }}</dd>
              </div>
            </dl>
          </section>
        </article>

        <section ref="activitiesEl" class="wp-card" aria-labelledby="crm-activities-title">
          <div class="section-head">
            <h2 id="crm-activities-title" class="wp-doc-section-title">Aktivitas</h2>
            <v-btn variant="text" size="small" prepend-icon="mdi-plus" @click="openAddActivity">Aktivitas baru</v-btn>
          </div>

          <ul v-if="record.activities && record.activities.length > 0" class="activity-list">
            <li v-for="act in record.activities" :key="act.id" class="activity-item">
              <v-checkbox-btn
                :model-value="act.status === 'COMPLETED'"
                density="compact"
                :aria-label="act.status === 'COMPLETED' ? `Tandai belum selesai: ${act.title}` : `Tandai selesai: ${act.title}`"
                @update:model-value="toggleActivityComplete(act)"
              />
              <div class="activity-body">
                <div class="wp-strong" :class="{ 'is-done': act.status === 'COMPLETED' }">{{ act.title }}</div>
                <div class="wp-muted wp-num">
                  {{ formatDateTime(act.dueAt) }}
                  <ToneChip v-if="act.isOverdue" :tone="OVERDUE_TONE" class="ml-1" />
                </div>
                <div v-if="act.description" class="wp-muted mt-1">{{ act.description }}</div>
              </div>
              <v-tooltip text="Ubah aktivitas" location="top">
                <template #activator="{ props: tip }">
                  <v-btn v-bind="tip" icon="mdi-pencil-outline" size="small" variant="text" aria-label="Ubah aktivitas" @click="openEditActivity(act)" />
                </template>
              </v-tooltip>
            </li>
          </ul>
          <p v-else class="wp-hint">Belum ada aktivitas. Jadwalkan panggilan, pertemuan, atau email tindak lanjut.</p>
        </section>
      </div>
    </div>

    <ConvertLeadModal v-model="isConvertModalOpen" :lead="record" @converted="loadRecord" />
    <OpportunityLostModal v-model="isLostModalOpen" :opportunity="record" @confirmed="loadRecord" />
  </div>
</template>

<style scoped>
.record-page {
  padding: 20px var(--erp-page-pad);
}

.record-status {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  margin-bottom: 16px;
}

.stage-steps {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.stage-step {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 10px;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  background-color: var(--erp-surface);
  color: var(--erp-text-secondary);
  font-size: var(--erp-fs-table);
  cursor: pointer;
}

.stage-step:hover:not(:disabled):not(.current) {
  background-color: var(--erp-hover);
}

.stage-step:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 1px;
}

.stage-step.current {
  background-color: var(--erp-primary-soft);
  border-color: var(--erp-primary);
  color: var(--erp-text-primary);
  font-weight: 600;
  cursor: default;
}

.stage-step:disabled {
  cursor: default;
}

.record-grid {
  display: grid;
  grid-template-columns: minmax(0, 7fr) minmax(0, 5fr);
  gap: 16px;
  align-items: start;
}

@media (max-width: 959px) {
  .record-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

.section-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 12px;
}

.section-head .wp-doc-section-title {
  margin: 0;
}

.prob-bar {
  max-width: 160px;
}

.record-notes {
  margin: 0;
  white-space: pre-wrap;
  color: var(--erp-text-primary);
}

.meta-facts dd {
  font-size: var(--erp-fs-table);
  font-weight: 400;
}

.record-id {
  overflow-wrap: anywhere;
}

.activity-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.activity-item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 0;
  border-top: 1px solid var(--erp-divider);
}

.activity-item:first-child {
  border-top: none;
  padding-top: 0;
}

.activity-body {
  flex: 1 1 auto;
  min-width: 0;
}

.is-done {
  color: var(--erp-text-secondary);
  text-decoration: line-through;
}
</style>
