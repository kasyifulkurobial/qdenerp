<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { DiningAreaDto, RestaurantTableDto } from '@nusa-erp/core-manifest';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { restaurantApi } from '@/features/restaurant/restaurant.service';

const route = useRoute();
const router = useRouter();
const id = computed(() => route.params.id as string | undefined);
const areas = ref<DiningAreaDto[]>([]);
const existing = ref<RestaurantTableDto | null>(null);
const areaId = ref<string | null>(null);
const name = ref('');
const capacity = ref(4);
const isActive = ref(true);
const loading = ref(true);
const saving = ref(false);
const error = ref<string | null>(null);

onMounted(async () => {
  try {
    const [a, t] = await Promise.all([restaurantApi.getAreas(), restaurantApi.getTables()]);
    areas.value = a;
    if (id.value) {
      existing.value = t.find((x) => x.id === id.value) ?? null;
      if (!existing.value) throw new Error('Meja tidak ditemukan');
      areaId.value = existing.value.areaId;
      name.value = existing.value.name;
      capacity.value = existing.value.capacity;
      isActive.value = existing.value.isActive;
    } else {
      areaId.value = a[0]?.id ?? null;
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Gagal memuat meja';
  } finally {
    loading.value = false;
  }
});

async function save() {
  error.value = null;
  if (!areaId.value || !name.value.trim() || capacity.value < 1) {
    error.value = 'Isi area, nama meja, dan kapasitas (min. 1)';
    return;
  }
  saving.value = true;
  try {
    if (existing.value) await restaurantApi.updateTable(existing.value.id, { areaId: areaId.value, name: name.value.trim(), capacity: capacity.value, isActive: isActive.value });
    else await restaurantApi.createTable({ areaId: areaId.value, name: name.value.trim(), capacity: capacity.value });
    router.push('/restaurant/configuration');
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Gagal menyimpan meja';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader :title="existing ? `Meja ${existing.name}` : 'Meja Baru'" subtitle="Satu meja hanya dapat dipakai satu pesanan berjalan.">
      <template #actions>
        <v-btn variant="text" class="text-none" :disabled="saving" @click="router.push('/restaurant/configuration')">Batal</v-btn>
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="saving" :disabled="loading" @click="save">Simpan</v-btn>
      </template>
    </PageHeader>
    <LoadingState v-if="loading" :rows="2" :columns="3" />
    <template v-else>
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>
      <v-alert v-if="existing?.activeOrder" type="info" variant="tonal" density="compact" class="mb-4">Meja sedang dipakai {{ existing.activeOrder.orderNumber }}; meja tidak dapat dinonaktifkan sampai pesanan selesai.</v-alert>
      <section class="wp-card">
        <div class="wp-form-grid">
          <v-select v-model="areaId" :items="areas.map((a) => ({ value: a.id, title: a.name }))" label="Area *" density="comfortable" variant="outlined" />
          <v-text-field v-model="name" label="Nama meja *" placeholder="A1" density="comfortable" variant="outlined" maxlength="30" />
          <v-text-field v-model.number="capacity" type="number" min="1" max="100" label="Kursi *" density="comfortable" variant="outlined" />
          <v-switch v-if="existing" v-model="isActive" label="Aktif" color="primary" inset hide-details :disabled="Boolean(existing.activeOrder)" />
        </div>
      </section>
    </template>
  </div>
</template>
