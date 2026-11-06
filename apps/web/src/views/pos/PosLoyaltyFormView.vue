<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { PosLoyaltyProgramPayload } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { useLeaveGuard } from '@/composables/useLeaveGuard';
import { useTabBack } from '@/composables/useTabNavigation';
import { posApi } from '@/features/pos/api/pos.service';

const route = useRoute();
const router = useRouter();
const tabBack = useTabBack();
const id = computed(() => route.params.id as string | undefined);
const loading = ref(true);
const saving = ref(false);
const error = ref<string | null>(null);
const dirty = ref(false);
const discardOpen = ref(false);
const leaveGuard = useLeaveGuard(dirty, discardOpen);

const form = reactive<PosLoyaltyProgramPayload & { startDate: string | null; endDate: string | null }>({
  name: '',
  programType: 'COUPON',
  rewardType: 'PERCENT',
  rewardValue: 10,
  minPurchase: 0,
  promoCode: '',
  usageLimit: null,
  perCustomerLimit: null,
  spendPerPoint: 10000,
  pointValue: 1000,
  startDate: null,
  endDate: null,
  isActive: true,
});

const TYPES = [
  { value: 'COUPON', title: 'Voucher (the cashier types a code)' },
  { value: 'PROMOTION', title: 'Promotion (applies by itself)' },
  { value: 'LOYALTY_CARD', title: 'Loyalty card (points per purchase)' },
];
const REWARDS = [
  { value: 'PERCENT', title: 'Percentage off' },
  { value: 'FIXED', title: 'Fixed amount off' },
  { value: 'POINTS', title: 'Bonus points' },
];
const isCard = computed(() => form.programType === 'LOYALTY_CARD');
const isVoucher = computed(() => form.programType === 'COUPON');
const day = (v: string | null | undefined) => (v ? v.slice(0, 10) : null);

onMounted(async () => {
  try {
    if (id.value) {
      const p = await posApi.getLoyaltyProgram(id.value);
      Object.assign(form, { ...p, promoCode: p.promoCode ?? '', startDate: day(p.startDate), endDate: day(p.endDate) });
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The program could not be loaded';
  } finally {
    loading.value = false;
    dirty.value = false;
  }
});

function discard() {
  if (dirty.value) discardOpen.value = true;
  else tabBack(() => router.push('/pos/loyalty'));
}
function confirmDiscard() {
  if (leaveGuard.leave()) return;
  dirty.value = false;
  discardOpen.value = false;
  tabBack(() => router.push('/pos/loyalty'));
}

function touch() {
  dirty.value = true;
}

async function save() {
  error.value = null;
  if (form.name.trim().length < 2) {
    error.value = 'Enter a program name';
    return;
  }
  if (isVoucher.value && !String(form.promoCode ?? '').trim()) {
    error.value = 'A voucher needs a code';
    return;
  }
  saving.value = true;
  try {
    const payload: PosLoyaltyProgramPayload = {
      ...form,
      promoCode: isCard.value ? null : String(form.promoCode ?? '').trim() || null,
      usageLimit: form.usageLimit || null,
      perCustomerLimit: form.perCustomerLimit || null,
      startDate: form.startDate ? new Date(form.startDate).toISOString() : null,
      // The end date is the last valid day, so it runs to the end of that day
      endDate: form.endDate ? new Date(`${form.endDate}T23:59:59`).toISOString() : null,
    };
    if (id.value) await posApi.updateLoyaltyProgram(id.value, payload);
    else await posApi.createLoyaltyProgram(payload);
    dirty.value = false;
    router.push('/pos/loyalty');
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The program could not be saved';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader :title="id ? form.name || 'Program' : 'New loyalty program'" subtitle="Programs apply at the register; the server recomputes every reward at checkout.">
      <template #actions>
        <v-btn variant="outlined" class="text-none" :disabled="saving" @click="discard">Discard</v-btn>
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="saving" :disabled="loading" @click="save">Save</v-btn>
      </template>
    </PageHeader>
    <LoadingState v-if="loading" :rows="3" :columns="3" />
    <template v-else>
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>
      <section class="wp-card mb-4" aria-label="Program">
        <h2 class="wp-section-title">Program</h2>
        <div class="wp-form-grid">
          <v-text-field v-model="form.name" label="Name *" density="comfortable" variant="outlined" maxlength="200" @update:model-value="touch" />
          <v-select v-model="form.programType" :items="TYPES" label="Type *" density="comfortable" variant="outlined" :disabled="Boolean(id)" @update:model-value="touch" />
          <v-text-field v-if="!isCard" v-model="form.promoCode" label="Code" :placeholder="isVoucher ? 'HEMAT10' : 'Leave empty to apply by itself'" density="comfortable" variant="outlined" maxlength="50" :hint="isVoucher ? 'Required. The cashier types it; letters are stored in upper case.' : ''" persistent-hint @update:model-value="touch" />
          <v-switch v-model="form.isActive" label="Active" color="primary" inset hide-details @update:model-value="touch" />
        </div>
      </section>

      <section v-if="isCard" class="wp-card mb-4" aria-label="Points">
        <h2 class="wp-section-title">Points</h2>
        <div class="wp-form-grid">
          <v-text-field v-model.number="form.spendPerPoint" type="number" min="1" label="Rupiah that earn one point *" density="comfortable" variant="outlined" @update:model-value="touch" />
          <v-text-field v-model.number="form.pointValue" type="number" min="1" label="Rupiah one point is worth *" density="comfortable" variant="outlined" @update:model-value="touch" />
        </div>
        <p class="wp-hint mt-2">The newest active loyalty card sets the rates for the whole company. Without one, 1 point per Rp 10.000 and 1 point = Rp 1.000 apply.</p>
      </section>

      <template v-else>
        <section class="wp-card mb-4" aria-label="Reward">
          <h2 class="wp-section-title">Reward</h2>
          <div class="wp-form-grid">
            <v-select v-model="form.rewardType" :items="REWARDS" label="Reward *" density="comfortable" variant="outlined" @update:model-value="touch" />
            <v-text-field v-model.number="form.rewardValue" type="number" min="0" :max="form.rewardType === 'PERCENT' ? 100 : undefined" :label="form.rewardType === 'PERCENT' ? 'Percentage *' : form.rewardType === 'FIXED' ? 'Amount (Rp) *' : 'Points *'" density="comfortable" variant="outlined" @update:model-value="touch" />
            <v-text-field v-model.number="form.minPurchase" type="number" min="0" label="Minimum purchase (Rp)" density="comfortable" variant="outlined" @update:model-value="touch" />
          </div>
        </section>
        <section class="wp-card mb-4" aria-label="Validity and limits">
          <h2 class="wp-section-title">Validity and limits</h2>
          <div class="wp-form-grid">
            <v-text-field v-model="form.startDate" type="date" label="Valid from" density="comfortable" variant="outlined" @update:model-value="touch" />
            <v-text-field v-model="form.endDate" type="date" label="Valid until" density="comfortable" variant="outlined" @update:model-value="touch" />
            <v-text-field v-model.number="form.usageLimit" type="number" min="1" label="Total uses" placeholder="Unlimited" density="comfortable" variant="outlined" @update:model-value="touch" />
            <v-text-field v-model.number="form.perCustomerLimit" type="number" min="1" label="Uses per member" placeholder="Unlimited" density="comfortable" variant="outlined" @update:model-value="touch" />
          </div>
          <p class="wp-hint mt-2">Cancelled sales do not count as a use.</p>
        </section>
      </template>
    </template>
    <ConfirmDialog v-model="discardOpen" title="Discard changes?" message="The loyalty program is not saved." confirm-text="Discard changes" cancel-text="Stay here" color="error" icon="mdi-alert-outline" @confirm="confirmDiscard" />
  </div>
</template>
