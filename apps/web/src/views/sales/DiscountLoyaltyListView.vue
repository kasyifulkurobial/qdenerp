<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import SearchField from '@/components/fragments/SearchField.vue';
import ViewSwitcher, { type ViewMode } from '@/components/common/ViewSwitcher.vue';
import { salesApiService } from '@/features/sales/api/sales.service';

interface LoyaltyProgram {
  id: string;
  name: string;
  programType: 'PROMOTION' | 'COUPON' | 'LOYALTY_CARD' | 'EWALLET';
  rewardType: 'PERCENT' | 'FIXED' | 'POINTS';
  rewardValue: number;
  minPurchase: number;
  promoCode?: string;
  isActive: boolean;
  startDate?: string;
  endDate?: string;
}

const currentViewMode = ref<ViewMode>('list');
const programs = ref<LoyaltyProgram[]>([]);
const loading = ref(false);

const search = ref('');
const dialogOpen = ref(false);
const saving = ref(false);
const newProgram = ref<Partial<LoyaltyProgram>>({
  name: '',
  programType: 'PROMOTION',
  rewardType: 'PERCENT',
  rewardValue: 10,
  minPurchase: 100000,
  promoCode: '',
  isActive: true,
});

const columns: DataTableColumn[] = [
  { key: 'name', label: 'Program Name', sortable: true },
  { key: 'programType', label: 'Program Type', width: '170px' },
  { key: 'reward', label: 'Reward / Discount', width: '180px' },
  { key: 'minPurchase', label: 'Min. Purchase', width: '160px' },
  { key: 'promoCode', label: 'Promo Code', width: '150px' },
  { key: 'isActive', label: 'Status', width: '120px' },
];

async function loadData() {
  loading.value = true;
  try {
    const res = await salesApiService.getLoyaltyPrograms({ search: search.value });
    programs.value = (res as LoyaltyProgram[]) || [];
  } catch (err) {
    console.error('Failed to load loyalty programs:', err);
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  loadData();
});

const filteredPrograms = computed(() => {
  const q = search.value.trim().toLowerCase();
  if (!q) return programs.value;
  return programs.value.filter(
    (p) =>
      p.name.toLowerCase().includes(q) ||
      (p.promoCode && p.promoCode.toLowerCase().includes(q)) ||
      p.programType.toLowerCase().includes(q),
  );
});

function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(amount);
}

function getProgramTypeLabel(type: string): string {
  switch (type) {
    case 'PROMOTION':
      return 'Promotions';
    case 'COUPON':
      return 'Discount Code';
    case 'LOYALTY_CARD':
      return 'Loyalty Cards';
    case 'EWALLET':
      return 'eWallet & Gift';
    default:
      return type;
  }
}

async function saveProgram() {
  if (!newProgram.value.name) return;
  saving.value = true;
  try {
    await salesApiService.createLoyaltyProgram({
      name: newProgram.value.name,
      programType: newProgram.value.programType || 'PROMOTION',
      rewardType: newProgram.value.rewardType || 'PERCENT',
      rewardValue: Number(newProgram.value.rewardValue) || 0,
      minPurchase: Number(newProgram.value.minPurchase) || 0,
      promoCode: newProgram.value.promoCode || undefined,
      isActive: true,
    });
    dialogOpen.value = false;
    newProgram.value = {
      name: '',
      programType: 'PROMOTION',
      rewardType: 'PERCENT',
      rewardValue: 10,
      minPurchase: 100000,
      promoCode: '',
      isActive: true,
    };
    await loadData();
  } catch (err) {
    console.error('Failed to save loyalty program:', err);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <div class="d-flex align-center justify-space-between mb-4">
      <PageHeader
        title="Discount & Loyalty"
        subtitle="Manage promotional discount rules, coupons, vouchers, and customer loyalty reward schemes"
      />
      <v-btn
        color="primary"
        prepend-icon="mdi-plus"
        elevation="0"
        @click="dialogOpen = true"
      >
        New Program
      </v-btn>
    </div>

    <!-- Toolbar: Search on Left, View Switcher on Right -->
    <div class="d-flex align-center justify-space-between flex-wrap gap-3 mb-4">
      <div class="search-box">
        <SearchField
          :model-value="search"
          placeholder="Search loyalty programs or coupons..."
          @update:model-value="(val) => (search = val)"
        />
      </div>
      <div class="d-flex align-center">
        <ViewSwitcher v-model="currentViewMode" :available-views="['list', 'kanban']" />
      </div>
    </div>

    <!-- List View -->
    <DataTable
      v-if="currentViewMode === 'list'"
      :columns="columns"
      :rows="filteredPrograms"
      :loading="loading"
      empty-icon="mdi-ticket-percent-outline"
      empty-title="No Programs Found"
      empty-description="No loyalty programs or discount codes currently defined."
    >
      <template #cell:name="{ item }">
        <div class="font-weight-bold">{{ item.name }}</div>
        <div v-if="item.startDate && item.endDate" class="text-caption text-muted">
          Valid: {{ item.startDate }} - {{ item.endDate }}
        </div>
      </template>

      <template #cell:programType="{ item }">
        <v-chip size="small" variant="tonal" color="primary">
          {{ getProgramTypeLabel(item.programType) }}
        </v-chip>
      </template>

      <template #cell:reward="{ item }">
        <span v-if="item.rewardType === 'PERCENT'" class="font-weight-medium text-success font-weight-bold">
          {{ item.rewardValue }}% Diskon
        </span>
        <span v-else-if="item.rewardType === 'FIXED'" class="font-weight-medium text-success font-weight-bold">
          Potongan {{ formatCurrency(item.rewardValue) }}
        </span>
        <span v-else-if="item.rewardType === 'POINTS'" class="font-weight-medium text-primary font-weight-bold">
          {{ item.rewardValue }}x Poin Loyalitas
        </span>
      </template>

      <template #cell:minPurchase="{ item }">
        <span>{{ formatCurrency(item.minPurchase) }}</span>
      </template>

      <template #cell:promoCode="{ item }">
        <v-chip v-if="item.promoCode" size="x-small" color="secondary" variant="outlined" class="font-mono">
          {{ item.promoCode }}
        </v-chip>
        <span v-else class="text-muted">—</span>
      </template>

      <template #cell:isActive="{ item }">
        <v-chip size="small" :color="item.isActive ? 'success' : 'grey'" variant="tonal">
          {{ item.isActive ? 'Active' : 'Inactive' }}
        </v-chip>
      </template>
    </DataTable>

    <!-- Kanban View -->
    <div v-else>
      <div v-if="!filteredPrograms.length" class="text-center py-12 border rounded-lg bg-surface">
        <v-icon icon="mdi-ticket-percent-outline" size="48" color="grey" class="mb-2" />
        <div class="text-subtitle-1 font-weight-bold">No programs found</div>
        <div class="text-caption text-medium-emphasis">No discount or loyalty programs match your search.</div>
      </div>
      <v-row v-else dense>
        <v-col
          v-for="p in filteredPrograms"
          :key="p.id"
          cols="12"
          sm="6"
          md="4"
        >
          <v-card class="pa-4 h-100 border rounded-lg d-flex flex-column justify-space-between kanban-card">
            <div>
              <div class="d-flex align-center justify-space-between mb-2">
                <v-chip size="x-small" variant="tonal" color="primary">
                  {{ getProgramTypeLabel(p.programType) }}
                </v-chip>
                <v-chip size="x-small" :color="p.isActive ? 'success' : 'grey'" variant="tonal">
                  {{ p.isActive ? 'Active' : 'Inactive' }}
                </v-chip>
              </div>

              <div class="text-subtitle-1 font-weight-bold mb-2">
                {{ p.name }}
              </div>

              <div class="pa-3 bg-grey-lighten-4 rounded-lg mb-3">
                <div class="text-caption text-medium-emphasis">Reward / Benefit</div>
                <div class="text-h6 font-weight-bold text-success">
                  <span v-if="p.rewardType === 'PERCENT'">{{ p.rewardValue }}% Diskon</span>
                  <span v-else-if="p.rewardType === 'FIXED'">Potongan {{ formatCurrency(p.rewardValue) }}</span>
                  <span v-else-if="p.rewardType === 'POINTS'">{{ p.rewardValue }}x Poin Loyalitas</span>
                </div>
                <div class="text-caption text-medium-emphasis mt-1">
                  Min. Belanja: {{ formatCurrency(p.minPurchase) }}
                </div>
              </div>

              <div v-if="p.promoCode" class="d-flex align-center justify-space-between text-caption py-1">
                <span class="text-medium-emphasis">Promo Code:</span>
                <v-chip size="x-small" color="secondary" variant="outlined" class="font-mono">
                  {{ p.promoCode }}
                </v-chip>
              </div>

              <div v-if="p.startDate && p.endDate" class="d-flex align-center justify-space-between text-caption py-1">
                <span class="text-medium-emphasis">Valid Period:</span>
                <span class="text-muted">{{ p.startDate }} - {{ p.endDate }}</span>
              </div>
            </div>
          </v-card>
        </v-col>
      </v-row>
    </div>

    <!-- Create Program Dialog -->
    <v-dialog v-model="dialogOpen" max-width="500px">
      <v-card>
        <v-card-title class="pa-4 font-weight-bold">New Loyalty & Discount Program</v-card-title>
        <v-divider />
        <v-card-text class="pa-4">
          <v-text-field
            v-model="newProgram.name"
            label="Program Name *"
            variant="outlined"
            density="compact"
            class="mb-3"
            placeholder="e.g. Promo Ramadhan 15%"
          />

          <v-select
            v-model="newProgram.programType"
            label="Program Type"
            variant="outlined"
            density="compact"
            class="mb-3"
            :items="[
              { value: 'PROMOTION', title: 'Promotions' },
              { value: 'COUPON', title: 'Discount Code / Voucher' },
              { value: 'LOYALTY_CARD', title: 'Loyalty Cards' },
              { value: 'EWALLET', title: 'eWallet & Gift Card' },
            ]"
          />

          <v-row dense class="mb-3">
            <v-col cols="6">
              <v-select
                v-model="newProgram.rewardType"
                label="Reward Type"
                variant="outlined"
                density="compact"
                :items="[
                  { value: 'PERCENT', title: 'Percentage (%)' },
                  { value: 'FIXED', title: 'Fixed Amount (IDR)' },
                  { value: 'POINTS', title: 'Loyalty Points' },
                ]"
              />
            </v-col>
            <v-col cols="6">
              <v-text-field
                v-model="newProgram.rewardValue"
                label="Value"
                type="number"
                variant="outlined"
                density="compact"
              />
            </v-col>
          </v-row>

          <v-text-field
            v-model="newProgram.minPurchase"
            label="Minimum Purchase (IDR)"
            type="number"
            variant="outlined"
            density="compact"
            class="mb-3"
          />

          <v-text-field
            v-if="newProgram.programType === 'COUPON'"
            v-model="newProgram.promoCode"
            label="Coupon / Voucher Code"
            variant="outlined"
            density="compact"
            class="mb-3"
            placeholder="e.g. PROMO2026"
          />
        </v-card-text>
        <v-divider />
        <v-card-actions class="pa-4 justify-end">
          <v-btn variant="text" @click="dialogOpen = false">Cancel</v-btn>
          <v-btn color="primary" variant="flat" :disabled="!newProgram.name" @click="saveProgram">
            Create Program
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<style scoped>
.search-box {
  min-width: 280px;
  max-width: 380px;
  flex: 1;
}
.gap-3 {
  gap: 12px;
}
.font-mono {
  font-family: monospace;
}
.text-muted {
  color: #64748b;
}
.kanban-card {
  transition: transform 0.15s ease, box-shadow 0.15s ease;
}
.kanban-card:hover {
  transform: translateY(-2px);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);
}
</style>
