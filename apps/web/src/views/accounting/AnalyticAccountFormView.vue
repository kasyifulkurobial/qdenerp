<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { AnalyticAccountDto, AnalyticPlanDto } from '@nusa-erp/core-manifest';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import { useTabBack } from '@/composables/useTabNavigation';
import { analyticApiService } from '@/features/accounting/api/analytic.service';
import { contactsApiService } from '@/features/contacts/contacts.service';

const route = useRoute();
const router = useRouter();
const tabBack = useTabBack();

const id = computed(() => route.params.id as string | undefined);
const existing = ref<AnalyticAccountDto | null>(null);
const plans = ref<AnalyticPlanDto[]>([]);
const customers = ref<Array<{ value: string; title: string }>>([]);

const planId = ref<string | null>(null);
const name = ref('');
const code = ref('');
const partnerId = ref<string | null>(null);
const isActive = ref(true);

const loading = ref(true);
const saving = ref(false);
const error = ref<string | null>(null);
const fieldErrors = ref<{ plan?: string; name?: string }>({});

onMounted(async () => {
  try {
    const [p, c] = await Promise.all([
      analyticApiService.listPlans(),
      contactsApiService.getContacts({ isActive: true, isCustomer: true, limit: 100 }).catch(() => ({ data: [] as any[] })),
    ]);
    plans.value = p;
    customers.value = (c.data ?? []).map((x: any) => ({ value: x.id, title: x.name }));
    if (id.value) {
      const a = (await analyticApiService.listAccounts({ includeArchived: true })).find((x) => x.id === id.value);
      if (!a) throw new Error('The analytic account was not found');
      existing.value = a;
      planId.value = a.planId;
      name.value = a.name;
      code.value = a.code ?? '';
      partnerId.value = a.partnerId;
      isActive.value = a.isActive;
      if (a.partnerId && !customers.value.some((x) => x.value === a.partnerId)) customers.value.push({ value: a.partnerId, title: a.partnerName ?? 'Customer' });
    } else if (p.length === 1) {
      planId.value = p[0]!.id;
    }
  } catch (e: any) {
    error.value = e?.message || 'The form could not be loaded.';
  } finally {
    loading.value = false;
  }
});

function validate(): boolean {
  fieldErrors.value = {};
  if (!existing.value && !planId.value) fieldErrors.value.plan = 'Select a plan';
  if (name.value.trim().length < 2) fieldErrors.value.name = 'The name needs at least 2 characters';
  return Object.keys(fieldErrors.value).length === 0;
}

async function save() {
  error.value = null;
  if (!validate()) return;
  saving.value = true;
  try {
    const common = { name: name.value.trim(), code: code.value.trim() || null, partnerId: partnerId.value };
    if (existing.value) await analyticApiService.updateAccount(existing.value.id, { ...common, isActive: isActive.value });
    else await analyticApiService.createAccount({ ...common, planId: planId.value! });
    leave();
  } catch (e: any) {
    error.value = e?.message || 'The analytic account could not be saved.';
  } finally {
    saving.value = false;
  }
}

function leave() {
  tabBack(() => router.push('/accounting/analytic'));
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader :title="existing ? `Edit ${existing.name}` : 'New analytic account'" subtitle="Document lines can be split across analytic accounts by percentage.">
      <template #actions>
        <v-btn variant="text" class="text-none" :disabled="saving" @click="leave">Discard</v-btn>
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="saving" :disabled="loading" @click="save">Save</v-btn>
      </template>
    </PageHeader>

    <LoadingState v-if="loading" :rows="3" :columns="3" />
    <template v-else>
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>
      <section class="wp-card" aria-label="Analytic account details">
        <div class="wp-form-grid">
          <v-select
            v-model="planId"
            :items="plans.map((p) => ({ value: p.id, title: p.name }))"
            label="Plan *"
            :disabled="Boolean(existing)"
            :error-messages="fieldErrors.plan"
            hint="The plan cannot change once the account exists"
            persistent-hint
            density="comfortable"
            variant="outlined"
          />
          <v-text-field v-model="name" label="Name *" :error-messages="fieldErrors.name" density="comfortable" variant="outlined" maxlength="150" />
          <v-text-field v-model="code" label="Reference" density="comfortable" variant="outlined" maxlength="30" />
          <v-autocomplete v-model="partnerId" :items="customers" label="Customer" clearable density="comfortable" variant="outlined" />
        </div>
        <v-checkbox v-if="existing" v-model="isActive" label="Active" density="compact" hide-details color="primary" class="mt-2" />
      </section>
    </template>
  </div>
</template>
