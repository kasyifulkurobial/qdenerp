<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { apiClient } from '@/lib/api-client';
import { useWorkspaceStore } from '@/stores/workspace';
import { useLeaveGuard } from '@/composables/useLeaveGuard';
import { useTabBack } from '@/composables/useTabNavigation';
import PageHeader from '@/components/common/PageHeader.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';

interface CompanyItem {
  id: string;
  code: string;
  name: string;
}

interface RoleItem {
  id: string;
  code: string;
  name: string;
  description?: string;
}

const router = useRouter();
const workspace = useWorkspaceStore();
const tabBack = useTabBack();

const companies = ref<CompanyItem[]>([]);
const roles = ref<RoleItem[]>([]);
const loading = ref(true);
const saving = ref(false);
const error = ref<string | null>(null);
const errors = ref<{ email?: string; fullName?: string; password?: string; companies?: string; roles?: string }>({});

const email = ref('');
const fullName = ref('');
const password = ref('');
const companyIds = ref<string[]>([]);
const roleCodes = ref<string[]>(['employee']);

const isDirty = ref(false);
const discardOpen = ref(false);
const leaveGuard = useLeaveGuard(isDirty, discardOpen);

onMounted(async () => {
  try {
    const [c, r] = await Promise.all([apiClient.get<CompanyItem[]>('/companies'), apiClient.get<RoleItem[]>('/roles')]);
    companies.value = c;
    roles.value = r;
    if (c.length > 0) companyIds.value = [c[0]!.id];
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Companies and roles could not be loaded.';
  } finally {
    loading.value = false;
    setTimeout(() => (isDirty.value = false));
  }
});

watch([email, fullName, password, companyIds, roleCodes], () => (isDirty.value = true), { deep: true });

function backToList(notice?: string) {
  workspace.closeTab('workspace:user-new');
  router.push({ path: '/admin/users', state: notice ? { notice } : undefined });
}

async function save() {
  errors.value = {};
  error.value = null;
  if (!email.value.trim()) errors.value.email = 'Email is required';
  else if (!/^[^\s@]+@[^\s@]+$/.test(email.value.trim())) errors.value.email = 'Invalid email format';
  if (!fullName.value.trim()) errors.value.fullName = 'Full name is required';
  if (!password.value) errors.value.password = 'Temporary password is required';
  else if (password.value.length < 6) errors.value.password = 'At least 6 characters';
  if (companyIds.value.length === 0) errors.value.companies = 'Select at least one company';
  if (roleCodes.value.length === 0) errors.value.roles = 'Select at least one role';
  if (Object.keys(errors.value).length) return;

  saving.value = true;
  try {
    await apiClient.post('/users', {
      email: email.value.trim(),
      fullName: fullName.value.trim(),
      password: password.value,
      companyIds: companyIds.value,
      roleCodes: roleCodes.value,
    });
    isDirty.value = false;
    backToList(`User ${fullName.value.trim()} was created.`);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The user could not be saved.';
  } finally {
    saving.value = false;
  }
}

function discard() {
  if (isDirty.value) discardOpen.value = true;
  else tabBack(() => backToList());
}

function confirmDiscard() {
  if (leaveGuard.leave()) return;
  isDirty.value = false;
  discardOpen.value = false;
  tabBack(() => backToList());
}
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader title="New user" subtitle="The user signs in with this email and temporary password, then works in the selected companies.">
      <template #actions>
        <v-btn variant="text" class="text-none" :disabled="saving" @click="discard">Discard</v-btn>
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="saving" :disabled="loading" @click="save">
          Save
        </v-btn>
      </template>
    </PageHeader>

    <LoadingState v-if="loading" :rows="4" :columns="2" />
    <form v-else class="form-card" novalidate @submit.prevent="save">
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>

      <h2 class="wp-section-title">Account</h2>
      <div class="form-grid">
        <v-text-field v-model="fullName" label="Full name *" density="comfortable" variant="outlined" autocomplete="off" :error-messages="errors.fullName" />
        <v-text-field v-model="email" label="Email *" type="email" density="comfortable" variant="outlined" autocomplete="off" :error-messages="errors.email" />
        <v-text-field
          v-model="password"
          label="Temporary password *"
          type="password"
          density="comfortable"
          variant="outlined"
          autocomplete="new-password"
          hint="At least 6 characters. Hand it to the user in person."
          persistent-hint
          :error-messages="errors.password"
        />
      </div>

      <div class="form-section">
        <h2 class="wp-section-title">Access</h2>
        <div class="form-grid">
          <fieldset class="choice-group">
            <legend class="choice-legend">Companies *</legend>
            <v-checkbox
              v-for="c in companies"
              :key="c.id"
              v-model="companyIds"
              :value="c.id"
              :label="`${c.code} · ${c.name}`"
              color="primary"
              density="compact"
              hide-details
            />
            <p v-if="companies.length === 0" class="wp-hint">No companies available to select.</p>
            <p v-if="errors.companies" class="choice-error" role="alert">{{ errors.companies }}</p>
          </fieldset>

          <fieldset class="choice-group">
            <legend class="choice-legend">Roles *</legend>
            <v-checkbox v-for="r in roles" :key="r.id" v-model="roleCodes" :value="r.code" color="primary" density="compact" hide-details>
              <template #label>
                <span>
                  <span class="choice-title">{{ r.name }}</span>
                  <span v-if="r.description" class="choice-desc">{{ r.description }}</span>
                </span>
              </template>
            </v-checkbox>
            <p v-if="errors.roles" class="choice-error" role="alert">{{ errors.roles }}</p>
          </fieldset>
        </div>
        <p class="wp-hint mt-2">The selected roles apply in every selected company.</p>
      </div>
    </form>

    <ConfirmDialog
      v-model="discardOpen"
      title="Discard changes?"
      message="The new user is not saved."
      confirm-text="Discard changes"
      cancel-text="Stay here"
      color="error"
      icon="mdi-alert-outline"
      @confirm="confirmDiscard"
    />
  </div>
</template>

<style scoped>
.form-card {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
  padding: 20px;
  width: 100%;
}

.form-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 12px 16px;
}

.form-section {
  margin-top: 20px;
  padding-top: 20px;
  border-top: 1px solid var(--erp-divider);
}

.choice-group {
  border: none;
  margin: 0;
  padding: 0;
  min-width: 0;
}

.choice-legend {
  font-size: var(--erp-fs-label);
  font-weight: 500;
  color: var(--erp-text-secondary);
  margin-bottom: 4px;
}

.choice-title {
  display: block;
  font-size: var(--erp-fs-body);
  color: var(--erp-text-primary);
}

.choice-desc {
  display: block;
  font-size: var(--erp-fs-meta);
  color: var(--erp-text-secondary);
}

.choice-error {
  margin: 4px 0 0;
  font-size: var(--erp-fs-meta);
  color: var(--erp-status-error);
}
</style>
