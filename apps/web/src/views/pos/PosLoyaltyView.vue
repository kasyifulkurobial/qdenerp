<script setup lang="ts">
import { onMounted } from 'vue';
import type { PosLoyaltyProgramDto } from '@nusa-erp/core-manifest';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import ToneChip from '@/components/common/ToneChip.vue';
import { useRequest } from '@/composables/useRequest';
import { usePosNavigation } from '@/features/pos/composables/usePosNavigation';
import { posApi } from '@/features/pos/api/pos.service';
import { formatDateTime, formatIdr } from '@/features/pos/pos.meta';

type Row = PosLoyaltyProgramDto & { uses: number };

const nav = usePosNavigation();
const programs = useRequest(() => posApi.getLoyaltyManage());
onMounted(programs.run);

const TYPE_LABEL: Record<Row['programType'], string> = { LOYALTY_CARD: 'Loyalty card', PROMOTION: 'Promotion', COUPON: 'Voucher' };
const ON = { label: 'Active', color: 'var(--erp-status-success)', bg: 'var(--erp-status-success-bg)' };
const OFF = { label: 'Inactive', color: 'var(--erp-status-neutral)', bg: 'var(--erp-status-neutral-bg)' };

const columns: DataTableColumn[] = [
  { key: 'name', label: 'Program' },
  { key: 'programType', label: 'Type', width: '140px' },
  { key: 'promoCode', label: 'Code', width: '150px' },
  { key: 'reward', label: 'Reward', width: '170px' },
  { key: 'uses', label: 'Used', width: '100px' },
  { key: 'endDate', label: 'Valid until', width: '170px' },
  { key: 'isActive', label: 'Status', width: '110px' },
];

function reward(p: Row): string {
  if (p.programType === 'LOYALTY_CARD') return `1 point per ${formatIdr(p.spendPerPoint ?? 0)}`;
  if (p.rewardType === 'PERCENT') return `${p.rewardValue}% off`;
  if (p.rewardType === 'FIXED') return `${formatIdr(p.rewardValue)} off`;
  return `${p.rewardValue} bonus points`;
}
const open = (p?: Row) => (p ? nav.open(`/pos/loyalty/${p.id}`, p.name, 'mdi-gift-outline', 'loyalty-edit', p.id) : nav.open('/pos/loyalty/new', 'New program', 'mdi-plus-box-outline', 'loyalty-new'));
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Loyalty" subtitle="Promotions that apply by themselves, voucher codes the cashier types, and the loyalty card that sets how points are earned and redeemed.">
      <template #actions><v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-plus" @click="open()">New program</v-btn></template>
    </PageHeader>
    <v-alert v-if="programs.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ programs.error.value }}</v-alert>
    <DataTable :columns="columns" :rows="programs.data.value ?? []" :loading="programs.loading.value" hide-pagination clickable-rows empty-icon="mdi-gift-outline" empty-title="No loyalty programs yet" empty-description="Create a voucher or a promotion to use at the register." @row-click="open">
      <template #cell:name="{ item }"><span class="wp-strong">{{ item.name }}</span></template>
      <template #cell:programType="{ item }">{{ TYPE_LABEL[item.programType as Row['programType']] }}</template>
      <template #cell:promoCode="{ item }"><span v-if="item.promoCode" class="wp-code">{{ item.promoCode }}</span><span v-else class="wp-muted">Automatic</span></template>
      <template #cell:reward="{ item }">{{ reward(item as Row) }}</template>
      <template #cell:uses="{ item }">{{ item.uses }}{{ item.usageLimit ? ` / ${item.usageLimit}` : '' }}</template>
      <template #cell:endDate="{ item }">{{ item.endDate ? formatDateTime(item.endDate) : 'No end date' }}</template>
      <template #cell:isActive="{ item }"><ToneChip :tone="item.isActive ? ON : OFF" /></template>
    </DataTable>
  </div>
</template>
