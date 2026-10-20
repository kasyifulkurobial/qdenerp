<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { CrmRecordDetailDto, CrmActivityDto } from '@nusa-erp/core-manifest';
import { useCrmStore } from '@/stores/crm';
import { useWorkspaceStore } from '@/stores/workspace';
import { useAuthStore } from '@/stores/auth';
import LoadingState from '@/components/common/LoadingState.vue';
import RecordSmartButtons, { type SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import LeadFormModal from './LeadFormModal.vue';
import ConvertLeadModal from './ConvertLeadModal.vue';
import OpportunityFormModal from './OpportunityFormModal.vue';
import OpportunityLostModal from './OpportunityLostModal.vue';
import ActivityFormModal from './ActivityFormModal.vue';

const route = useRoute();
const router = useRouter();
const crmStore = useCrmStore();
const workspaceStore = useWorkspaceStore();
const authStore = useAuthStore();

const recordId = computed(() => String(route.params.id));
const record = computed(() => crmStore.currentRecord);

const isLead = computed(() => record.value?.recordType === 'LEAD');
const isOpportunity = computed(() => record.value?.recordType === 'OPPORTUNITY');

// Modals
const isEditLeadModalOpen = ref(false);
const isConvertModalOpen = ref(false);
const isEditOppModalOpen = ref(false);
const isLostModalOpen = ref(false);
const isActivityModalOpen = ref(false);
const selectedActivityForEdit = ref<CrmActivityDto | null>(null);

const canUpdate = computed(() => authStore.hasPermission('crm.update'));

const smartButtons = computed<SmartButtonItem[]>(() => {
  if (!record.value) return [];
  const items: SmartButtonItem[] = [];
  if (record.value.contactId) {
    items.push({
      id: 'contact',
      label: record.value.contactName || 'Kontak Klien',
      icon: 'mdi-account-outline',
      targetPath: `/contacts/${record.value.contactId}`,
    });
  }
  if (isOpportunity.value) {
    items.push({
      id: 'sales-quotes',
      label: 'Penawaran Sales',
      icon: 'mdi-file-document-outline',
      targetPath: `/sales/quotations`,
    });
  }
  items.push({
    id: 'activities',
    label: 'Aktivitas Terjadwal',
    icon: 'mdi-calendar-check-outline',
    count: record.value.activities?.length || 0,
  });
  return items;
});

function handleEditRecord() {
  if (!record.value) return;
  const path = isLead.value ? `/crm/leads/${record.value.id}/edit` : `/crm/opportunities/${record.value.id}/edit`;
  workspaceStore.openTab({
    moduleId: 'crm',
    viewId: isLead.value ? 'lead-edit' : 'opportunity-edit',
    recordId: record.value.id,
    title: `Edit: ${record.value.title}`,
    icon: isLead.value ? 'mdi-account-edit-outline' : 'mdi-pencil-outline',
    path,
    closable: true,
  });
  router.push(path);
}

async function loadRecord() {
  if (!recordId.value) return;
  if (crmStore.stages.length === 0) {
    await crmStore.fetchStages();
  }

  // Check route path to determine lead or opportunity
  if (route.path.includes('/crm/leads')) {
    await crmStore.fetchLeadById(recordId.value);
  } else {
    await crmStore.fetchOpportunityById(recordId.value);
  }

  if (record.value) {
    const isLd = record.value.recordType === 'LEAD';
    const titlePrefix = isLd ? 'Lead: ' : 'Peluang: ';
    workspaceStore.updateTabTitle(
      `crm:${isLd ? 'lead' : 'opportunity'}:${record.value.id}`,
      `${titlePrefix}${record.value.title}`
    );
  }
}

onMounted(() => {
  loadRecord();
});

watch(() => route.params.id, () => {
  loadRecord();
});

function formatIdr(amount: string | number | undefined | null): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : Number(amount || 0);
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(num);
}

async function handleStageClick(stageId: string) {
  if (!canUpdate.value || !isOpportunity.value || record.value?.status !== 'ACTIVE') return;
  if (stageId === record.value?.stageId) return;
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

function openAddActivityModal() {
  selectedActivityForEdit.value = null;
  isActivityModalOpen.value = true;
}

function openEditActivityModal(act: CrmActivityDto) {
  selectedActivityForEdit.value = act;
  isActivityModalOpen.value = true;
}

function openContactDetail(contactId: string) {
  workspaceStore.openTab({
    moduleId: 'contacts',
    viewId: 'contact-detail',
    recordId: contactId,
    title: record.value?.contactName || 'Detail Kontak',
    icon: 'mdi-account-outline',
    path: `/contacts/${contactId}`,
    closable: true,
  });
  router.push(`/contacts/${contactId}`);
}
</script>

<template>
  <div class="pa-6" style="background-color: #FAFAF6; min-height: 100vh;">
    <!-- Loading State -->
    <LoadingState v-if="crmStore.isLoading && !record" message="Memuat detail data CRM..." />

    <div v-else-if="record">
      <!-- Breadcrumb & Top Bar -->
      <div class="d-flex align-center justify-space-between flex-wrap ga-3 mb-4">
        <div class="d-flex align-center ga-2">
          <v-btn
            icon="mdi-arrow-left"
            variant="text"
            size="small"
            color="primary"
            @click="router.back()"
          />
          <div>
            <div class="text-caption text-medium-emphasis">
              CRM / {{ isLead ? 'Prospek Bisnis (Lead)' : 'Peluang Penjualan (Opportunity)' }}
            </div>
            <h1 class="text-h5 font-weight-bold text-primary mb-0 d-flex align-center ga-2">
              <span>{{ record.title }}</span>
              <v-chip
                size="small"
                :color="
                  record.status === 'WON'
                    ? 'success'
                    : record.status === 'LOST'
                    ? 'error'
                    : record.status === 'ARCHIVED'
                    ? 'secondary'
                    : 'info'
                "
                variant="flat"
                class="font-weight-bold text-uppercase"
              >
                {{ record.status }}
              </v-chip>
            </h1>
          </div>
        </div>

        <!-- Action Buttons -->
        <div class="d-flex align-center ga-2">
          <!-- Lead specific: Convert -->
          <v-btn
            v-if="isLead && record.status === 'ACTIVE' && canUpdate"
            color="success"
            variant="flat"
            prepend-icon="mdi-transit-connection-variant"
            class="text-none font-weight-bold rounded-lg"
            @click="isConvertModalOpen = true"
          >
            Konversi ke Peluang
          </v-btn>

          <!-- Opportunity specific: Won / Lost / Reopen -->
          <template v-if="isOpportunity && canUpdate">
            <v-btn
              v-if="record.status === 'ACTIVE'"
              color="success"
              variant="flat"
              prepend-icon="mdi-trophy-outline"
              class="text-none font-weight-bold rounded-lg"
              @click="handleMarkWon"
            >
              Tandai Menang (Won)
            </v-btn>

            <v-btn
              v-if="record.status === 'ACTIVE'"
              color="error"
              variant="outlined"
              prepend-icon="mdi-close-circle-outline"
              class="text-none font-weight-bold rounded-lg"
              @click="isLostModalOpen = true"
            >
              Tandai Kalah (Lost)
            </v-btn>

            <v-btn
              v-if="record.status === 'WON' || record.status === 'LOST'"
              color="primary"
              variant="outlined"
              prepend-icon="mdi-refresh"
              class="text-none font-weight-bold rounded-lg"
              @click="handleReopen"
            >
              Buka Kembali
            </v-btn>
          </template>

          <!-- Edit Button -->
          <v-btn
            v-if="canUpdate"
            color="primary"
            variant="outlined"
            prepend-icon="mdi-pencil-outline"
            class="text-none font-weight-medium rounded-lg"
            @click="handleEditRecord"
          >
            Edit
          </v-btn>
        </div>
      </div>

      <!-- Pipeline Stages Visual Funnel Bar (For Opportunities) -->
      <v-card v-if="isOpportunity" class="pa-3 mb-6 rounded-lg border bg-surface" elevation="0">
        <div class="d-flex align-center ga-2 overflow-x-auto py-1">
          <div
            v-for="(st, idx) in crmStore.stages"
            :key="st.id"
            class="d-flex align-center flex-grow-1 stage-step py-2 px-3 rounded-lg border"
            :class="{
              'bg-primary text-white font-weight-bold border-primary': st.id === record.stageId,
              'bg-surface-variant cursor-pointer': st.id !== record.stageId && record.status === 'ACTIVE',
              'opacity-60': record.status !== 'ACTIVE',
            }"
            @click="handleStageClick(st.id)"
          >
            <v-icon
              size="18"
              class="mr-2"
              :color="st.id === record.stageId ? 'white' : 'primary'"
            >
              {{ st.id === record.stageId ? 'mdi-check-circle' : 'mdi-circle-outline' }}
            </v-icon>
            <span class="text-caption font-weight-medium text-truncate">
              {{ idx + 1 }}. {{ st.name }}
            </span>
          </div>
        </div>
      </v-card>

      <!-- Lost Reason Banner if LOST -->
      <v-alert
        v-if="record.status === 'LOST' && record.lostReason"
        type="error"
        variant="tonal"
        icon="mdi-close-circle-outline"
        class="mb-6 rounded-lg font-weight-medium"
      >
        <strong>Alasan Kekalahan:</strong> {{ record.lostReason }}
      </v-alert>

      <!-- Smart Buttons Row -->
      <RecordSmartButtons :items="smartButtons" class="mb-4" />

      <v-row>
        <!-- Left Column: Commercial & Contact Data -->
        <v-col cols="12" md="7">
          <v-card class="pa-5 rounded-lg border bg-surface mb-6" elevation="0">
            <h2 class="text-subtitle-1 font-weight-bold mb-4 text-primary d-flex align-center ga-2">
              <v-icon size="20">mdi-information-outline</v-icon>
              Informasi Komersial & Prospek
            </h2>

            <v-row dense class="mb-4">
              <!-- Expected Revenue -->
              <v-col cols="12" sm="6">
                <div class="pa-3 rounded bg-surface-variant">
                  <div class="text-caption text-medium-emphasis">Estimasi Nilai Penjualan</div>
                  <div class="text-h6 font-weight-bold text-success">
                    {{ formatIdr(record.expectedRevenue) }}
                  </div>
                </div>
              </v-col>

              <!-- Probability -->
              <v-col cols="12" sm="6">
                <div class="pa-3 rounded bg-surface-variant">
                  <div class="d-flex justify-space-between align-center">
                    <span class="text-caption text-medium-emphasis">Probabilitas Kemenangan</span>
                    <span class="font-weight-bold text-caption text-primary">{{ record.probability }}%</span>
                  </div>
                  <v-progress-linear
                    :model-value="record.probability"
                    color="primary"
                    height="6"
                    rounded
                    class="mt-2"
                  />
                </div>
              </v-col>

              <!-- Target Closing Date -->
              <v-col cols="12" sm="6">
                <div class="pa-3 rounded bg-surface-variant">
                  <div class="text-caption text-medium-emphasis">Target Tanggal Penutupan</div>
                  <div class="text-body-2 font-weight-bold">
                    {{ record.expectedClosingDate ? new Date(record.expectedClosingDate).toLocaleDateString('id-ID', { dateStyle: 'long' }) : 'Belum ditentukan' }}
                  </div>
                </div>
              </v-col>

              <!-- Priority & Source -->
              <v-col cols="12" sm="6">
                <div class="pa-3 rounded bg-surface-variant">
                  <div class="text-caption text-medium-emphasis">Prioritas & Sumber</div>
                  <div class="d-flex align-center ga-2 mt-1">
                    <v-chip size="x-small" color="primary" variant="tonal" class="font-weight-bold">
                      {{ record.priority }}
                    </v-chip>
                    <span class="text-caption">• {{ record.source || 'Tidak ada sumber' }}</span>
                  </div>
                </div>
              </v-col>
            </v-row>

            <v-divider class="my-4" />

            <!-- Contact Information -->
            <div class="d-flex align-center justify-space-between mb-3">
              <h3 class="text-subtitle-2 font-weight-bold mb-0">Kontak Calon Pelanggan</h3>
              <v-btn
                v-if="record.contactId"
                variant="text"
                size="small"
                color="primary"
                prepend-icon="mdi-open-in-new"
                class="text-none font-weight-medium"
                @click="openContactDetail(record.contactId)"
              >
                Buka di Modul Kontak
              </v-btn>
            </div>

            <v-row dense>
              <v-col cols="12" sm="6">
                <div class="text-caption text-medium-emphasis">Nama Kontak / Instansi:</div>
                <div class="font-weight-bold text-body-2">
                  {{ record.contactName || record.contact?.name || 'Belum ditautkan' }}
                </div>
              </v-col>

              <v-col cols="12" sm="6">
                <div class="text-caption text-medium-emphasis">Sales Owner / Penanggung Jawab:</div>
                <div class="font-weight-bold text-body-2">
                  {{ record.owner?.fullName || 'Belum ditugaskan' }}
                </div>
              </v-col>

              <v-col cols="12" sm="6" class="mt-2">
                <div class="text-caption text-medium-emphasis">Email:</div>
                <div class="font-weight-medium text-body-2 text-primary">
                  {{ record.email || '-' }}
                </div>
              </v-col>

              <v-col cols="12" sm="6" class="mt-2">
                <div class="text-caption text-medium-emphasis">Nomor Telepon:</div>
                <div class="font-weight-medium text-body-2">
                  {{ record.phone || '-' }}
                </div>
              </v-col>
            </v-row>

            <!-- Description -->
            <div v-if="record.description" class="mt-4 pt-4 border-t">
              <div class="text-caption text-medium-emphasis mb-1">Catatan Kebutuhan & Strategi:</div>
              <div class="text-body-2 whitespace-pre-wrap pa-3 rounded bg-surface-variant">
                {{ record.description }}
              </div>
            </div>
          </v-card>
        </v-col>

        <!-- Right Column: Activities Timeline & Audit Info -->
        <v-col cols="12" md="5">
          <!-- Activities Section -->
          <v-card class="pa-5 rounded-lg border bg-surface mb-6" elevation="0">
            <div class="d-flex align-center justify-space-between mb-4">
              <div class="d-flex align-center ga-2">
                <v-icon color="primary" size="20">mdi-calendar-check-outline</v-icon>
                <h3 class="text-subtitle-1 font-weight-bold mb-0">Aktivitas Terkait</h3>
              </div>
              <v-btn
                color="primary"
                variant="tonal"
                size="small"
                prepend-icon="mdi-plus"
                class="text-none font-weight-bold"
                @click="openAddActivityModal"
              >
                Tambah
              </v-btn>
            </div>

            <div v-if="record.activities && record.activities.length > 0" class="d-flex flex-column ga-2">
              <div
                v-for="act in record.activities"
                :key="act.id"
                class="pa-3 rounded-lg border d-flex align-start justify-space-between ga-2"
                :class="act.isOverdue ? 'bg-error-lighten-5 border-error' : 'bg-background'"
              >
                <div class="d-flex align-start ga-2 flex-grow-1">
                  <v-checkbox-btn
                    :model-value="act.status === 'COMPLETED'"
                    color="success"
                    density="compact"
                    class="mt-0"
                    @update:model-value="toggleActivityComplete(act)"
                  />
                  <div>
                    <div
                      class="text-body-2 font-weight-bold"
                      :class="{ 'text-decoration-line-through text-medium-emphasis': act.status === 'COMPLETED' }"
                    >
                      {{ act.title }}
                    </div>
                    <div class="text-caption text-medium-emphasis">
                      {{ new Date(act.dueAt).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) }}
                      <span v-if="act.isOverdue" class="text-error font-weight-bold ml-1">(Terlewat)</span>
                    </div>
                    <div v-if="act.description" class="text-caption text-medium-emphasis mt-1">
                      {{ act.description }}
                    </div>
                  </div>
                </div>

                <v-btn
                  icon="mdi-pencil-outline"
                  size="x-small"
                  variant="text"
                  color="primary"
                  @click="openEditActivityModal(act)"
                />
              </div>
            </div>

            <div v-else class="text-center py-6 text-caption text-medium-emphasis">
              Belum ada aktivitas follow-up. Jadwalkan panggilan, meeting, atau email sekarang.
            </div>
          </v-card>

          <!-- Audit & System Information -->
          <v-card class="pa-4 rounded-lg border bg-surface" elevation="0">
            <h4 class="text-caption font-weight-bold text-medium-emphasis text-uppercase mb-2">Informasi Sistem</h4>
            <div class="text-caption d-flex justify-space-between py-1 border-b">
              <span class="text-medium-emphasis">Tipe Rekaman:</span>
              <span class="font-weight-medium">{{ record.recordType }}</span>
            </div>
            <div class="text-caption d-flex justify-space-between py-1 border-b">
              <span class="text-medium-emphasis">Versi Optimistik:</span>
              <span class="font-weight-medium">v{{ record.version }}</span>
            </div>
            <div class="text-caption d-flex justify-space-between py-1 border-b">
              <span class="text-medium-emphasis">Dibuat Pada:</span>
              <span>{{ new Date(record.createdAt).toLocaleString('id-ID') }}</span>
            </div>
            <div v-if="record.convertedAt" class="text-caption d-flex justify-space-between py-1 border-b">
              <span class="text-medium-emphasis">Dikonversi Pada:</span>
              <span class="text-success font-weight-medium">{{ new Date(record.convertedAt).toLocaleString('id-ID') }}</span>
            </div>
            <div class="text-caption d-flex justify-space-between py-1">
              <span class="text-medium-emphasis">ID Unik:</span>
              <span class="font-monospace text-truncate" style="max-width: 180px;">{{ record.id }}</span>
            </div>
          </v-card>
        </v-col>
      </v-row>
    </div>

    <!-- Modals -->
    <LeadFormModal
      v-model="isEditLeadModalOpen"
      :lead="record"
      @saved="loadRecord"
    />

    <ConvertLeadModal
      v-model="isConvertModalOpen"
      :lead="record"
      @converted="loadRecord"
    />

    <OpportunityFormModal
      v-model="isEditOppModalOpen"
      :opportunity="record"
      @saved="loadRecord"
    />

    <OpportunityLostModal
      v-model="isLostModalOpen"
      :opportunity="record"
      @confirmed="loadRecord"
    />

    <ActivityFormModal
      v-model="isActivityModalOpen"
      :activity="selectedActivityForEdit"
      :default-crm-record-id="record?.id"
      :default-crm-record-title="record?.title"
      @saved="loadRecord"
    />
  </div>
</template>

<style scoped>
.stage-step {
  transition: all 0.2s ease;
}
.whitespace-pre-wrap {
  white-space: pre-wrap;
}
</style>
