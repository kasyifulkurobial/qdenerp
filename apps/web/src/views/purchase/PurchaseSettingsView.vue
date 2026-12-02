<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { purchaseApiService } from '@/features/purchase/api/purchase.service';
import { useAuthStore } from '@/stores/auth';
import PageHeader from '@/components/common/PageHeader.vue';
import LoadingState from '@/components/common/LoadingState.vue';

const authStore = useAuthStore();
const canManage = computed(() => authStore.hasPermission('purchase.manage'));

const loading = ref(true);
const saving = ref(false);
const error = ref<string | null>(null);
const saved = ref(false);
const doubleValidation = ref(false);
const amount = ref<number>(20000000);
const lockConfirmedOrders = ref(false);

onMounted(async () => {
  try {
    const s = await purchaseApiService.getSettings();
    doubleValidation.value = s.doubleValidation;
    amount.value = Number(s.doubleValidationAmount);
    lockConfirmedOrders.value = Boolean(s.lockConfirmedOrders);
  } catch (e: any) {
    error.value = e?.message || 'The settings could not be loaded.';
  } finally {
    loading.value = false;
  }
});

const amountValid = computed(() => Number.isFinite(amount.value) && amount.value >= 0);

async function save() {
  if (!amountValid.value) return;
  saving.value = true;
  error.value = null;
  saved.value = false;
  try {
    await purchaseApiService.saveSettings({
      doubleValidation: doubleValidation.value,
      doubleValidationAmount: Number(amount.value),
      lockConfirmedOrders: lockConfirmedOrders.value,
    });
    saved.value = true;
  } catch (e: any) {
    error.value = e?.message || 'The settings could not be saved.';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Purchase settings" subtitle="Approval rules for purchase orders." />

    <LoadingState v-if="loading" :rows="3" :columns="2" />
    <template v-else>
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>
      <v-alert v-if="saved" type="success" variant="tonal" density="compact" closable class="mb-4" @click:close="saved = false">Settings saved.</v-alert>

      <section class="settings-card">
        <h2 class="settings-title">Purchase order approval</h2>
        <v-switch
          v-model="doubleValidation"
          color="primary"
          density="compact"
          hide-details
          :disabled="!canManage"
          label="Require approval for large orders"
        />
        <p class="settings-hint">
          When on, confirming an order at or above the amount below puts it in “To approve”. Users with the
          “Approve Purchase Orders” permission confirm it directly or approve it afterwards.
        </p>
        <v-text-field
          v-model.number="amount"
          type="number"
          min="0"
          step="1000000"
          label="Approval amount (IDR)"
          variant="outlined"
          density="comfortable"
          class="settings-amount"
          :disabled="!doubleValidation || !canManage"
          :error-messages="amountValid ? [] : ['Enter zero or a positive amount']"
        />

        <v-divider class="my-4" />

        <h2 class="settings-title">Lock confirmed orders</h2>
        <v-switch
          v-model="lockConfirmedOrders"
          color="primary"
          density="compact"
          hide-details
          :disabled="!canManage"
          label="Automatically lock confirmed purchase orders"
        />
        <p class="settings-hint">
          When on, confirmed purchase orders are locked immediately to prevent further edits or cancellation until a manager unlocks them.
        </p>

        <v-btn v-if="canManage" color="primary" elevation="0" class="text-none" :loading="saving" :disabled="!amountValid" @click="save">Save</v-btn>
      </section>
    </template>
  </div>
</template>

<style scoped>
.settings-card {
  max-width: 560px;
  padding: 20px;
  background: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
}

.settings-title {
  margin: 0 0 8px;
  font-size: 15px;
  font-weight: 600;
}

.settings-hint {
  margin: 4px 0 16px;
  font-size: 13px;
  color: var(--erp-text-secondary);
}

.settings-amount {
  max-width: 280px;
}
</style>
