<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { useCrmStore } from '@/stores/crm';
import { useWorkspaceStore } from '@/stores/workspace';
import LoadingState from '@/components/common/LoadingState.vue';
import LeadFormModal from './LeadFormModal.vue';
import OpportunityFormModal from './OpportunityFormModal.vue';

const router = useRouter();
const crmStore = useCrmStore();
const workspaceStore = useWorkspaceStore();

const isLeadModalOpen = ref(false);
const isOppModalOpen = ref(false);

onMounted(async () => {
  await crmStore.fetchDashboard();
});

function formatIdr(amount: string | number | undefined | null): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : Number(amount || 0);
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(num);
}

function openLeadDetail(lead: any) {
  workspaceStore.openTab({
    moduleId: 'crm',
    viewId: 'lead-detail',
    recordId: lead.id,
    title: `Lead: ${lead.title}`,
    icon: 'mdi-account-filter-outline',
    path: `/crm/leads/${lead.id}`,
    closable: true,
  });
  router.push(`/crm/leads/${lead.id}`);
}

function openOppDetail(opp: any) {
  workspaceStore.openTab({
    moduleId: 'crm',
    viewId: 'opportunity-detail',
    recordId: opp.id,
    title: `Peluang: ${opp.title}`,
    icon: 'mdi-handshake-outline',
    path: `/crm/opportunities/${opp.id}`,
    closable: true,
  });
  router.push(`/crm/opportunities/${opp.id}`);
}

function navigateToPipeline() {
  workspaceStore.openTab({
    moduleId: 'crm',
    viewId: 'pipeline',
    title: 'Pipeline Penjualan',
    icon: 'mdi-view-column-outline',
    path: '/crm/pipeline',
    closable: true,
  });
  router.push('/crm/pipeline');
}
</script>

<template>
  <div class="pa-6" style="background-color: #FAFAF6; min-height: 100vh;">
    <!-- Top Action Bar -->
    <div class="d-flex flex-wrap align-center justify-space-between ga-3 mb-6">
      <div>
        <h1 class="text-h5 font-weight-bold text-primary mb-1">CRM Overview & Analitik</h1>
        <p class="text-body-2 text-medium-emphasis mb-0">
          Ringkasan performa funnel prospek, tahapan peluang, dan tindak lanjut aktivitas tim penjualan.
        </p>
      </div>

      <div class="d-flex ga-2">
        <v-btn
          color="primary"
          variant="outlined"
          prepend-icon="mdi-account-plus-outline"
          class="text-none font-weight-medium rounded-lg"
          @click="isLeadModalOpen = true"
        >
          + Prospek Baru
        </v-btn>
        <v-btn
          color="primary"
          variant="flat"
          prepend-icon="mdi-handshake-outline"
          class="text-none font-weight-medium rounded-lg"
          @click="isOppModalOpen = true"
        >
          + Peluang Baru
        </v-btn>
      </div>
    </div>

    <!-- Loading State -->
    <LoadingState v-if="crmStore.isLoading && !crmStore.dashboardMetrics" message="Memuat metrik ringkasan CRM..." />

    <div v-else-if="crmStore.dashboardMetrics">
      <!-- 6 Main KPI Cards -->
      <v-row class="mb-4">
        <!-- Card 1: Active Leads -->
        <v-col cols="12" sm="6" md="4" lg="2">
          <v-card class="pa-4 rounded-lg border bg-surface" elevation="0">
            <div class="d-flex align-center justify-space-between mb-2">
              <span class="text-caption font-weight-medium text-medium-emphasis">Prospek Aktif</span>
              <v-avatar color="primary" variant="tonal" size="32">
                <v-icon size="16">mdi-account-filter-outline</v-icon>
              </v-avatar>
            </div>
            <div class="text-h5 font-weight-bold mb-1">{{ crmStore.dashboardMetrics.totalActiveLeads }}</div>
            <div class="text-caption text-medium-emphasis">Dalam penelusuran</div>
          </v-card>
        </v-col>

        <!-- Card 2: Active Opportunities -->
        <v-col cols="12" sm="6" md="4" lg="2">
          <v-card class="pa-4 rounded-lg border bg-surface" elevation="0">
            <div class="d-flex align-center justify-space-between mb-2">
              <span class="text-caption font-weight-medium text-medium-emphasis">Peluang Aktif</span>
              <v-avatar color="info" variant="tonal" size="32">
                <v-icon size="16">mdi-handshake-outline</v-icon>
              </v-avatar>
            </div>
            <div class="text-h5 font-weight-bold mb-1">{{ crmStore.dashboardMetrics.totalActiveOpportunities }}</div>
            <div class="text-caption text-medium-emphasis">Sedang dinegosiasi</div>
          </v-card>
        </v-col>

        <!-- Card 3: Total Pipeline Revenue -->
        <v-col cols="12" sm="6" md="4" lg="3">
          <v-card class="pa-4 rounded-lg border bg-surface" elevation="0">
            <div class="d-flex align-center justify-space-between mb-2">
              <span class="text-caption font-weight-medium text-medium-emphasis">Total Nilai Pipeline</span>
              <v-avatar color="success" variant="tonal" size="32">
                <v-icon size="16">mdi-currency-usd</v-icon>
              </v-avatar>
            </div>
            <div class="text-h6 font-weight-bold text-success mb-1">
              {{ formatIdr(crmStore.dashboardMetrics.totalExpectedPipelineRevenue) }}
            </div>
            <div class="text-caption text-medium-emphasis">Estimasi pendapatan total</div>
          </v-card>
        </v-col>

        <!-- Card 4: Weighted Revenue -->
        <v-col cols="12" sm="6" md="4" lg="3">
          <v-card class="pa-4 rounded-lg border bg-surface" elevation="0">
            <div class="d-flex align-center justify-space-between mb-2">
              <span class="text-caption font-weight-medium text-medium-emphasis">Nilai Tertimbang (Weighted)</span>
              <v-avatar color="primary" variant="tonal" size="32">
                <v-icon size="16">mdi-chart-bell-curve</v-icon>
              </v-avatar>
            </div>
            <div class="text-h6 font-weight-bold text-primary mb-1">
              {{ formatIdr(crmStore.dashboardMetrics.weightedPipelineRevenue) }}
            </div>
            <div class="text-caption text-medium-emphasis">Berdasarkan probabilitas</div>
          </v-card>
        </v-col>

        <!-- Card 5: Conversion Rate & Won/Lost -->
        <v-col cols="12" sm="6" md="4" lg="2">
          <v-card class="pa-4 rounded-lg border bg-surface" elevation="0">
            <div class="d-flex align-center justify-space-between mb-2">
              <span class="text-caption font-weight-medium text-medium-emphasis">Rasio Menang (Win)</span>
              <v-avatar color="warning" variant="tonal" size="32">
                <v-icon size="16">mdi-trophy-outline</v-icon>
              </v-avatar>
            </div>
            <div class="text-h5 font-weight-bold mb-1">{{ crmStore.dashboardMetrics.conversionRate }}%</div>
            <div class="text-caption text-medium-emphasis">
              <span class="text-success font-weight-bold">{{ crmStore.dashboardMetrics.wonOpportunitiesCount }} Won</span> /
              <span class="text-error font-weight-bold">{{ crmStore.dashboardMetrics.lostOpportunitiesCount }} Lost</span>
            </div>
          </v-card>
        </v-col>
      </v-row>

      <!-- Pipeline Stage Breakdown Funnel -->
      <v-card class="pa-5 rounded-lg border bg-surface mb-6" elevation="0">
        <div class="d-flex align-center justify-space-between mb-4">
          <div class="d-flex align-center ga-2">
            <v-icon color="primary" size="20">mdi-view-column-outline</v-icon>
            <h2 class="text-subtitle-1 font-weight-bold mb-0">Tahapan Funnel Penjualan</h2>
          </div>
          <v-btn
            variant="text"
            size="small"
            color="primary"
            class="text-none font-weight-bold"
            append-icon="mdi-arrow-right"
            @click="navigateToPipeline"
          >
            Buka Papan Kanban
          </v-btn>
        </div>

        <v-row dense>
          <v-col
            v-for="st in crmStore.dashboardMetrics.opportunitiesByStage"
            :key="st.stageId"
            cols="12"
            sm="6"
            md="3"
          >
            <div class="pa-4 rounded-lg border bg-background h-100">
              <div class="d-flex justify-space-between align-center mb-1">
                <span class="font-weight-bold text-body-2">{{ st.stageName }}</span>
                <v-chip size="x-small" color="primary" variant="tonal" class="font-weight-bold">
                  {{ st.count }} Peluang
                </v-chip>
              </div>
              <div class="text-subtitle-2 font-weight-bold text-success mb-2">
                {{ formatIdr(st.totalRevenue) }}
              </div>
              <v-progress-linear
                :model-value="st.count > 0 ? Math.min(100, st.count * 20) : 0"
                color="primary"
                height="6"
                rounded
              />
            </div>
          </v-col>
        </v-row>
      </v-card>

      <!-- Split Columns: Recent Opportunities & Upcoming Activities -->
      <v-row>
        <!-- Recent Opportunities -->
        <v-col cols="12" md="7">
          <v-card class="pa-5 rounded-lg border bg-surface h-100" elevation="0">
            <div class="d-flex align-center justify-space-between mb-4">
              <div class="d-flex align-center ga-2">
                <v-icon color="primary" size="20">mdi-handshake-outline</v-icon>
                <h3 class="text-subtitle-1 font-weight-bold mb-0">Peluang Penjualan Terbaru</h3>
              </div>
              <v-btn
                variant="text"
                size="small"
                color="primary"
                class="text-none font-weight-medium"
                @click="router.push('/crm/opportunities')"
              >
                Lihat Semua
              </v-btn>
            </div>

            <v-table density="compact" class="bg-transparent">
              <thead>
                <tr>
                  <th class="text-caption font-weight-bold">Judul & Kontak</th>
                  <th class="text-caption font-weight-bold">Tahapan</th>
                  <th class="text-caption font-weight-bold text-right">Nilai</th>
                  <th class="text-caption font-weight-bold text-center">Status</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="opp in crmStore.dashboardMetrics.recentOpportunities"
                  :key="opp.id"
                  class="cursor-pointer hover-bg"
                  @click="openOppDetail(opp)"
                >
                  <td class="py-2">
                    <div class="font-weight-bold text-body-2 text-primary">{{ opp.title }}</div>
                    <div class="text-caption text-medium-emphasis">
                      {{ opp.contactName || 'Tanpa Kontak' }}
                    </div>
                  </td>
                  <td class="py-2">
                    <v-chip size="x-small" variant="tonal" color="primary">
                      {{ opp.stageName || '-' }}
                    </v-chip>
                  </td>
                  <td class="py-2 text-right font-weight-bold text-caption">
                    {{ formatIdr(opp.expectedRevenue) }}
                  </td>
                  <td class="py-2 text-center">
                    <v-chip
                      size="x-small"
                      :color="opp.status === 'WON' ? 'success' : opp.status === 'LOST' ? 'error' : 'info'"
                      variant="flat"
                      class="font-weight-bold text-uppercase"
                    >
                      {{ opp.status }}
                    </v-chip>
                  </td>
                </tr>
                <tr v-if="crmStore.dashboardMetrics.recentOpportunities.length === 0">
                  <td colspan="4" class="text-center py-4 text-medium-emphasis text-caption">
                    Belum ada peluang tercatat.
                  </td>
                </tr>
              </tbody>
            </v-table>
          </v-card>
        </v-col>

        <!-- Overdue & Upcoming Activities -->
        <v-col cols="12" md="5">
          <v-card class="pa-5 rounded-lg border bg-surface h-100" elevation="0">
            <div class="d-flex align-center justify-space-between mb-4">
              <div class="d-flex align-center ga-2">
                <v-icon color="primary" size="20">mdi-calendar-check-outline</v-icon>
                <h3 class="text-subtitle-1 font-weight-bold mb-0">Aktivitas & Tindak Lanjut</h3>
              </div>
              <v-btn
                variant="text"
                size="small"
                color="primary"
                class="text-none font-weight-medium"
                @click="router.push('/crm/activities')"
              >
                Lihat Agenda
              </v-btn>
            </div>

            <div v-if="crmStore.dashboardMetrics.overdueActivitiesCount > 0" class="mb-3">
              <v-alert
                type="warning"
                variant="tonal"
                density="compact"
                icon="mdi-alert-circle-outline"
                class="rounded-lg text-caption font-weight-medium"
              >
                Terdapat <strong>{{ crmStore.dashboardMetrics.overdueActivitiesCount }}</strong> aktivitas yang melewati tenggat waktu!
              </v-alert>
            </div>

            <div class="d-flex flex-column ga-2">
              <div
                v-for="act in crmStore.dashboardMetrics.upcomingActivities"
                :key="act.id"
                class="pa-3 rounded-lg border d-flex align-center justify-space-between"
                :class="act.isOverdue ? 'bg-error-lighten-5 border-error' : 'bg-background'"
              >
                <div class="d-flex align-center ga-3">
                  <v-avatar
                    size="32"
                    :color="act.type === 'MEETING' ? 'success' : act.type === 'CALL' ? 'info' : 'warning'"
                    variant="tonal"
                  >
                    <v-icon size="16">
                      {{
                        act.type === 'MEETING'
                          ? 'mdi-account-group-outline'
                          : act.type === 'CALL'
                          ? 'mdi-phone-outline'
                          : act.type === 'EMAIL'
                          ? 'mdi-email-outline'
                          : 'mdi-checkbox-marked-circle-outline'
                      }}
                    </v-icon>
                  </v-avatar>
                  <div>
                    <div class="font-weight-bold text-body-2">{{ act.title }}</div>
                    <div class="text-caption text-medium-emphasis">
                      {{ act.crmRecordTitle }} • {{ new Date(act.dueAt).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) }}
                    </div>
                  </div>
                </div>

                <v-chip
                  v-if="act.isOverdue"
                  size="x-small"
                  color="error"
                  variant="flat"
                  class="font-weight-bold"
                >
                  Terlewat
                </v-chip>
              </div>

              <div
                v-if="crmStore.dashboardMetrics.upcomingActivities.length === 0"
                class="text-center py-6 text-caption text-medium-emphasis"
              >
                Tidak ada agenda follow-up mendesak saat ini.
              </div>
            </div>
          </v-card>
        </v-col>
      </v-row>
    </div>

    <!-- Modals -->
    <LeadFormModal
      v-model="isLeadModalOpen"
      @saved="crmStore.fetchDashboard"
    />

    <OpportunityFormModal
      v-model="isOppModalOpen"
      @saved="crmStore.fetchDashboard"
    />
  </div>
</template>

<style scoped>
.hover-bg:hover {
  background-color: #EAF3EB !important;
}
.cursor-pointer {
  cursor: pointer;
}
</style>
