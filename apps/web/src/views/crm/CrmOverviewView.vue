<script setup lang="ts">
import { computed, onMounted } from 'vue';
import { useRoute } from 'vue-router';
import type { CrmActivityDto, CrmRecordListItemDto } from '@nusa-erp/core-manifest';
import { useCrmStore } from '@/stores/crm';
import { useAuthStore } from '@/stores/auth';
import { useTabNavigation } from '@/composables/useTabNavigation';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import ToneChip from '@/components/common/ToneChip.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';

/** CRM overview (/crm/overview) and the CRM report (/crm/reporting): the same dashboard figures from the API. */
const route = useRoute();
const crmStore = useCrmStore();
const authStore = useAuthStore();
const open = useTabNavigation('crm');

const isReporting = computed(() => route.name === 'crm-reporting');
const metrics = computed(() => crmStore.dashboardMetrics);
const canCreate = computed(() => authStore.hasPermission('crm.create'));

onMounted(() => crmStore.fetchDashboard());

function formatIdr(amount: string | number | undefined | null): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : Number(amount || 0);
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(num || 0);
}

const formatDue = (iso: string) => new Date(iso).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const stageColumns: DataTableColumn[] = [
  { key: 'stageName', label: 'Tahapan' },
  { key: 'count', label: 'Peluang', width: '120px' },
  { key: 'totalRevenue', label: 'Estimasi nilai', width: '200px' },
];

const oppColumns: DataTableColumn[] = [
  { key: 'title', label: 'Peluang' },
  { key: 'stageName', label: 'Tahapan', width: '140px' },
  { key: 'expectedRevenue', label: 'Nilai', width: '150px' },
  { key: 'status', label: 'Status', width: '100px' },
];

const activityColumns: DataTableColumn[] = [
  { key: 'title', label: 'Aktivitas' },
  { key: 'dueAt', label: 'Tenggat', width: '140px' },
  { key: 'status', label: 'Status', width: '100px' },
];

const OVERDUE_TONE = { label: 'Terlewat', color: 'var(--erp-status-error)', bg: 'var(--erp-status-error-bg)' };

function openLeadsList() {
  open('/crm/leads', 'Prospek', 'mdi-account-filter-outline', 'leads');
}
function openOpportunitiesList() {
  open('/crm/opportunities', 'Daftar Peluang', 'mdi-handshake-outline', 'opportunities');
}
function openPipeline() {
  open('/crm/pipeline', 'Pipeline Penjualan', 'mdi-view-column-outline', 'pipeline');
}
function openActivitiesList() {
  open('/crm/activities', 'Aktivitas CRM', 'mdi-calendar-check-outline', 'activities');
}
function openNewLead() {
  open('/crm/leads/new', 'Prospek baru', 'mdi-account-plus-outline', 'lead-new');
}
function openNewOpportunity() {
  open('/crm/opportunities/new', 'Peluang baru', 'mdi-plus-circle-outline', 'opportunity-new');
}
function openOpportunity(opp: CrmRecordListItemDto) {
  open(`/crm/opportunities/${opp.id}`, `Peluang: ${opp.title}`, 'mdi-handshake-outline', 'opportunity-detail', opp.id);
}
function openActivityRecord(act: CrmActivityDto) {
  const isLead = act.crmRecordType === 'LEAD';
  const path = isLead ? `/crm/leads/${act.crmRecordId}` : `/crm/opportunities/${act.crmRecordId}`;
  const title = `${isLead ? 'Prospek' : 'Peluang'}: ${act.crmRecordTitle || 'Detail'}`;
  open(path, title, isLead ? 'mdi-account-filter-outline' : 'mdi-handshake-outline', isLead ? 'lead-detail' : 'opportunity-detail', act.crmRecordId);
}
</script>

<template>
  <div class="wp-page crm-page">
    <PageHeader
      :title="isReporting ? 'Laporan CRM' : 'Ringkasan CRM'"
      subtitle="Prospek, nilai pipeline per tahapan, dan tindak lanjut aktivitas tim penjualan."
    >
      <template v-if="canCreate" #actions>
        <v-btn variant="outlined" prepend-icon="mdi-account-plus-outline" @click="openNewLead">Prospek baru</v-btn>
        <v-btn color="primary" variant="flat" prepend-icon="mdi-plus" @click="openNewOpportunity">Peluang baru</v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="crmStore.error && !metrics" type="error" variant="tonal" density="compact" class="mb-4">{{ crmStore.error }}</v-alert>

    <LoadingState v-if="crmStore.isLoading && !metrics" :rows="4" :columns="4" />

    <template v-else-if="metrics">
      <section class="wp-card overview-facts" aria-label="Angka utama CRM">
        <dl class="wp-facts">
          <div>
            <dt>Prospek aktif</dt>
            <dd><button type="button" class="text-link" title="Buka daftar prospek" @click="openLeadsList">{{ metrics.totalActiveLeads }}</button></dd>
          </div>
          <div>
            <dt>Peluang aktif</dt>
            <dd><button type="button" class="text-link" title="Buka daftar peluang" @click="openOpportunitiesList">{{ metrics.totalActiveOpportunities }}</button></dd>
          </div>
          <div>
            <dt>Nilai pipeline</dt>
            <dd>{{ formatIdr(metrics.totalExpectedPipelineRevenue) }}</dd>
          </div>
          <div>
            <dt>Nilai tertimbang probabilitas</dt>
            <dd>{{ formatIdr(metrics.weightedPipelineRevenue) }}</dd>
          </div>
          <div>
            <dt>Rasio menang</dt>
            <dd>{{ metrics.conversionRate }}% <span class="fact-note">({{ metrics.wonOpportunitiesCount }} menang, {{ metrics.lostOpportunitiesCount }} kalah)</span></dd>
          </div>
          <div>
            <dt>Aktivitas terlewat</dt>
            <dd :class="{ 'wp-negative': metrics.overdueActivitiesCount > 0 }">{{ metrics.overdueActivitiesCount }}</dd>
          </div>
        </dl>
      </section>

      <section class="overview-section">
        <div class="section-head">
          <h2 class="wp-section-title">Peluang per tahapan</h2>
          <v-btn variant="text" size="small" append-icon="mdi-arrow-right" @click="openPipeline">Papan pipeline</v-btn>
        </div>
        <DataTable
          :columns="stageColumns"
          :rows="metrics.opportunitiesByStage.map((s) => ({ ...s, id: s.stageId }))"
          :total="metrics.opportunitiesByStage.length"
          hide-pagination
          :clickable-rows="false"
          empty-icon="mdi-view-column-outline"
          empty-title="Belum ada tahapan pipeline"
          empty-description="Tahapan diatur di menu Tahap Pipeline."
        >
          <template #cell:stageName="{ item }"><span class="wp-strong">{{ item.stageName }}</span></template>
          <template #cell:count="{ item }"><span class="wp-num">{{ item.count }}</span></template>
          <template #cell:totalRevenue="{ item }"><span class="wp-num">{{ formatIdr(item.totalRevenue) }}</span></template>
        </DataTable>
      </section>

      <div class="overview-split">
        <section class="overview-section">
          <div class="section-head">
            <h2 class="wp-section-title">Peluang terbaru</h2>
            <v-btn variant="text" size="small" append-icon="mdi-arrow-right" @click="openOpportunitiesList">Semua peluang</v-btn>
          </div>
          <DataTable
            :columns="oppColumns"
            :rows="metrics.recentOpportunities"
            :total="metrics.recentOpportunities.length"
            hide-pagination
            empty-icon="mdi-handshake-outline"
            empty-title="Belum ada peluang"
            empty-description="Peluang baru dan hasil konversi prospek tampil di sini."
            @row-click="openOpportunity"
          >
            <template #cell:title="{ item }">
              <div class="wp-strong">{{ item.title }}</div>
              <div class="wp-muted">{{ item.contactName || 'Tanpa kontak' }}</div>
            </template>
            <template #cell:stageName="{ item }">{{ item.stageName || '—' }}</template>
            <template #cell:expectedRevenue="{ item }"><span class="wp-num">{{ formatIdr(item.expectedRevenue) }}</span></template>
            <template #cell:status="{ item }"><ErpStatusChip :status="item.status" /></template>
          </DataTable>
        </section>

        <section class="overview-section">
          <div class="section-head">
            <h2 class="wp-section-title">Aktivitas mendatang</h2>
            <v-btn variant="text" size="small" append-icon="mdi-arrow-right" @click="openActivitiesList">Semua aktivitas</v-btn>
          </div>
          <DataTable
            :columns="activityColumns"
            :rows="metrics.upcomingActivities"
            :total="metrics.upcomingActivities.length"
            hide-pagination
            empty-icon="mdi-calendar-check-outline"
            empty-title="Tidak ada aktivitas mendatang"
            empty-description="Aktivitas tindak lanjut yang dijadwalkan tampil di sini."
            @row-click="openActivityRecord"
          >
            <template #cell:title="{ item }">
              <div class="wp-strong">{{ item.title }}</div>
              <div class="wp-muted">{{ item.crmRecordTitle || '—' }}</div>
            </template>
            <template #cell:dueAt="{ item }">
              <span class="wp-num" :class="{ 'wp-negative': item.isOverdue }">{{ formatDue(item.dueAt) }}</span>
            </template>
            <template #cell:status="{ item }">
              <ToneChip v-if="item.isOverdue" :tone="OVERDUE_TONE" />
              <ErpStatusChip v-else :status="item.status" :label="item.status === 'PENDING' ? 'Terjadwal' : undefined" />
            </template>
          </DataTable>
        </section>
      </div>
    </template>
  </div>
</template>

<style scoped>
.crm-page {
  padding: 20px var(--erp-page-pad);
}

.overview-facts {
  margin-bottom: 24px;
}

.fact-note {
  font-size: var(--erp-fs-meta);
  font-weight: 400;
  color: var(--erp-text-secondary);
}

.overview-section {
  min-width: 0;
  margin-bottom: 24px;
}

.section-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
}

.section-head .wp-section-title {
  margin: 0;
}

.overview-split {
  display: grid;
  grid-template-columns: minmax(0, 7fr) minmax(0, 5fr);
  gap: 0 24px;
}

@media (max-width: 1279px) {
  .overview-split {
    grid-template-columns: minmax(0, 1fr);
  }
}

.text-link {
  padding: 0;
  border: none;
  background: none;
  font: inherit;
  color: var(--erp-link);
  text-decoration: underline;
  text-underline-offset: 3px;
  cursor: pointer;
}

.text-link:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
  border-radius: 2px;
}
</style>
