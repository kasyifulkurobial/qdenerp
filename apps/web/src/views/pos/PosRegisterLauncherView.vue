<script setup lang="ts">
import { computed, onMounted } from 'vue';
import PageHeader from '@/components/common/PageHeader.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import ToneChip from '@/components/common/ToneChip.vue';
import { useRequest } from '@/composables/useRequest';
import { useAuthStore } from '@/stores/auth';
import { posApi } from '@/features/pos/api/pos.service';
import { usePosNavigation } from '@/features/pos/composables/usePosNavigation';
import { SESSION_STATUS_META } from '@/features/pos/pos.meta';

const auth = useAuthStore();
const nav = usePosNavigation();
const registers = useRequest(() => posApi.getRegisters());
onMounted(() => registers.run());
const active = computed(() => (registers.data.value ?? []).filter((r) => r.isActive));
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="Buka Kasir" subtitle="Pilih kasir. Layar kasir terbuka penuh tanpa tab ERP; tombol ERP di kiri atas membawa Anda kembali." />
    <v-alert v-if="registers.error.value" type="error" variant="tonal" density="compact" class="mb-4">{{ registers.error.value }}</v-alert>
    <LoadingState v-if="registers.loading.value && !registers.data.value" :rows="3" :columns="3" />
    <EmptyState
      v-else-if="active.length === 0"
      icon="mdi-cash-register"
      title="Belum ada kasir aktif"
      :description="auth.hasPermission('pos.config.manage') ? 'Buat kasir di Konfigurasi POS.' : 'Minta administrator membuat kasir untuk toko Anda.'"
    />
    <div v-else class="launcher">
      <button v-for="r in active" :key="r.id" type="button" class="register-card" @click="nav.enterRegister(r.id)">
        <span class="name">{{ r.name }}</span>
        <span class="wp-muted">{{ r.code }}, {{ r.warehouseName }}, {{ r.stockLocationCode }}</span>
        <span class="state">
          <ToneChip v-if="r.activeSession" :tone="SESSION_STATUS_META[r.activeSession.status]" />
          <span v-if="r.activeSession" class="wp-muted"> {{ r.activeSession.sessionNumber }}, {{ r.activeSession.openedByName }}</span>
          <span v-else class="wp-muted">Belum ada sesi — buka dengan kas awal</span>
        </span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.launcher {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 12px;
}

.register-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  padding: 18px;
  text-align: left;
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}

.register-card:hover {
  border-color: var(--erp-primary);
  background-color: var(--erp-hover);
}

.register-card:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
}

.name {
  font-size: 16px;
  font-weight: 700;
  color: var(--erp-text-primary);
}

.state {
  margin-top: 8px;
}
</style>
