<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { UtmCampaignDto, UtmMediumDto, UtmSourceDto } from '@nusa-erp/core-manifest';
import { commercialApi } from '@/features/commercial/api';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable from '@/components/common/DataTable.vue';
import SearchField from '@/components/fragments/SearchField.vue';

const activeTab = ref('campaigns');
const loading = ref(false);
const search = ref('');

const campaigns = ref<UtmCampaignDto[]>([]);
const mediums = ref<UtmMediumDto[]>([]);
const sources = ref<UtmSourceDto[]>([]);

const dialogOpen = ref(false);
const newName = ref('');
const saving = ref(false);
const error = ref<string | null>(null);

const columns = [
  { key: 'name', label: 'Name', sortable: true },
  { key: 'created', label: 'Created At' },
];

async function loadData() {
  loading.value = true;
  try {
    const [c, m, s] = await Promise.all([
      commercialApi.listCampaigns(),
      commercialApi.listMediums(),
      commercialApi.listSources(),
    ]);
    campaigns.value = c;
    mediums.value = m;
    sources.value = s;
  } finally {
    loading.value = false;
  }
}

const currentList = computed(() => {
  let list: Array<{ id: string; name: string; createdAt: string }> = [];
  if (activeTab.value === 'campaigns') list = campaigns.value;
  else if (activeTab.value === 'mediums') list = mediums.value;
  else list = sources.value;

  const q = search.value.trim().toLowerCase();
  if (!q) return list;
  return list.filter((item) => item.name.toLowerCase().includes(q));
});

function openCreate() {
  newName.value = '';
  error.value = null;
  dialogOpen.value = true;
}

async function saveItem() {
  if (!newName.value.trim()) {
    error.value = 'Name is required';
    return;
  }
  saving.value = true;
  error.value = null;
  try {
    if (activeTab.value === 'campaigns') {
      await commercialApi.createCampaign({ name: newName.value.trim() });
    } else if (activeTab.value === 'mediums') {
      await commercialApi.createMedium({ name: newName.value.trim() });
    } else {
      await commercialApi.createSource({ name: newName.value.trim() });
    }
    dialogOpen.value = false;
    await loadData();
  } catch (err: any) {
    error.value = err?.message || 'Failed to save UTM item';
  } finally {
    saving.value = false;
  }
}

onMounted(loadData);
</script>

<template>
  <div class="wp-page">
    <PageHeader title="UTM Tracking" subtitle="Marketing campaign parameters, acquisition channels, and origin sources">
      <template #actions>
        <v-btn color="primary" variant="flat" prepend-icon="mdi-plus" @click="openCreate">
          New {{ activeTab === 'campaigns' ? 'Campaign' : activeTab === 'mediums' ? 'Medium' : 'Source' }}
        </v-btn>
      </template>
    </PageHeader>

    <div class="mb-4">
      <v-tabs v-model="activeTab" density="compact" color="primary">
        <v-tab value="campaigns">Campaigns ({{ campaigns.length }})</v-tab>
        <v-tab value="mediums">Mediums ({{ mediums.length }})</v-tab>
        <v-tab value="sources">Sources ({{ sources.length }})</v-tab>
      </v-tabs>
    </div>

    <div class="wp-toolbar">
      <SearchField v-model="search" placeholder="Search UTM parameters..." />
    </div>

    <DataTable :columns="columns" :rows="currentList" :loading="loading">
      <template #cell:name="{ item }">
        <span class="font-weight-medium">{{ item.name }}</span>
      </template>
      <template #cell:created="{ item }">
        <span class="text-caption text-muted">{{ item.createdAt.split('T')[0] }}</span>
      </template>
    </DataTable>

    <!-- Dialog Create -->
    <v-dialog v-model="dialogOpen" max-width="450">
      <v-card class="pa-4">
        <h3 class="text-subtitle-1 font-weight-bold mb-3">
          New {{ activeTab === 'campaigns' ? 'Campaign' : activeTab === 'mediums' ? 'Medium' : 'Source' }}
        </h3>
        <v-alert v-if="error" type="error" density="compact" class="mb-3" closable @click:close="error = null">
          {{ error }}
        </v-alert>
        <v-text-field
          v-model="newName"
          :label="`${activeTab === 'campaigns' ? 'Campaign' : activeTab === 'mediums' ? 'Medium' : 'Source'} Name *`"
          placeholder="e.g. Summer_Sale_2026, Google_Ads, Newsletter"
          variant="outlined"
          density="compact"
          class="mb-3"
        />

        <div class="d-flex justify-end gap-2">
          <v-btn variant="outlined" :disabled="saving" @click="dialogOpen = false">
            Cancel
          </v-btn>
          <v-btn color="primary" variant="flat" :loading="saving" @click="saveItem">
            Save
          </v-btn>
        </div>
      </v-card>
    </v-dialog>
  </div>
</template>

<style scoped>
.wp-page {
  padding: 16px 24px;
}
.wp-toolbar {
  margin-bottom: 16px;
  display: flex;
  align-items: center;
}
</style>
