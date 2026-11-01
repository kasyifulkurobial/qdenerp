<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { COMPANY_LOGO_MAX_BYTES, COMPANY_LOGO_TYPES, validateTaxIdentity, type CompanyProfileDto } from '@nusa-erp/core-manifest';
import { companiesApi } from '@/features/companies/companies.service';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';
import { useLeaveGuard } from '@/composables/useLeaveGuard';
import { useTabBack } from '@/composables/useTabNavigation';
import PageHeader from '@/components/common/PageHeader.vue';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import AppDatePicker from '@/components/common/AppDatePicker.vue';

const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();
const workspace = useWorkspaceStore();
const tabBack = useTabBack();

const id = computed(() => route.params.id as string | undefined);
const isEdit = computed(() => Boolean(id.value));

// Identity (create and edit)
const code = ref('');
const name = ref('');
const currency = ref('IDR');
const country = ref('ID');
// Profile (edit only): printed on documents and receipts
const legalName = ref('');
const isPkp = ref(false);
const pkpSince = ref('');
const npwp = ref('');
const nitku = ref('');
const street = ref('');
const street2 = ref('');
const city = ref('');
const province = ref('');
const postalCode = ref('');
const phone = ref('');
const email = ref('');
const website = ref('');
const receiptHeader = ref('');
const receiptFooter = ref('');
const logoUpdatedAt = ref<string | null>(null);

const loading = ref(false);
const saving = ref(false);
const logoBusy = ref(false);
const submitted = ref(false);
const error = ref<string | null>(null);
const logoError = ref<string | null>(null);
const errors = ref<{ code?: string; name?: string; currency?: string; country?: string }>({});
const fileInput = ref<HTMLInputElement | null>(null);

const isDirty = ref(false);
const discardOpen = ref(false);
const leaveGuard = useLeaveGuard(isDirty, discardOpen);

const formFields = [code, name, currency, country, legalName, isPkp, pkpSince, npwp, nitku, street, street2, city, province, postalCode, phone, email, website, receiptHeader, receiptFooter];
watch(formFields, () => (isDirty.value = true));

/** Same rules as the API (shared in core-manifest); shown after the first save attempt. */
const taxCheck = computed(() => validateTaxIdentity({ taxIdType: 'NPWP', taxIdNumber: npwp.value, nitku: nitku.value, isPkp: isPkp.value }));
const taxError = (field: 'taxIdNumber' | 'nitku' | 'isPkp') =>
  submitted.value && !taxCheck.value.ok && taxCheck.value.field === field ? (field === 'isPkp' ? 'A PKP company must have an NPWP' : taxCheck.value.error) : undefined;

function fill(c: CompanyProfileDto) {
  code.value = c.code;
  name.value = c.name;
  currency.value = c.currency;
  country.value = c.country;
  legalName.value = c.legalName ?? '';
  isPkp.value = c.isPkp;
  pkpSince.value = c.pkpSince ?? '';
  npwp.value = c.npwp ?? '';
  nitku.value = c.nitku ?? '';
  street.value = c.street ?? '';
  street2.value = c.street2 ?? '';
  city.value = c.city ?? '';
  province.value = c.province ?? '';
  postalCode.value = c.postalCode ?? '';
  phone.value = c.phone ?? '';
  email.value = c.email ?? '';
  website.value = c.website ?? '';
  receiptHeader.value = c.receiptHeader ?? '';
  receiptFooter.value = c.receiptFooter ?? '';
  logoUpdatedAt.value = c.logoUpdatedAt;
}

onMounted(async () => {
  if (!isEdit.value) return;
  loading.value = true;
  try {
    const c = await companiesApi.get(id.value!);
    fill(c);
    workspace.updateTabTitle(`workspace:company-edit:${c.id}`, `Edit ${c.code}`);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The company could not be loaded.';
  } finally {
    loading.value = false;
    setTimeout(() => (isDirty.value = false));
  }
});

/** Navigates first and closes this form's tab only when the navigation went through (a guard may stop it). */
async function backToList(notice?: string) {
  const ownTab = isEdit.value ? `workspace:company-edit:${id.value}` : 'workspace:company-new';
  const failure = await router.push({ path: '/admin/companies', state: notice ? { notice } : undefined });
  if (!failure) workspace.closeTab(ownTab);
}

function validateIdentity(): boolean {
  errors.value = {};
  if (!code.value.trim()) errors.value.code = 'Code is required';
  if (!name.value.trim()) errors.value.name = 'Company name is required';
  if (!currency.value.trim()) errors.value.currency = 'Currency is required';
  if (!country.value.trim()) errors.value.country = 'Country code is required';
  return Object.keys(errors.value).length === 0;
}

async function save() {
  submitted.value = true;
  error.value = null;
  if (!validateIdentity()) return;
  if (isEdit.value && !taxCheck.value.ok) return;

  saving.value = true;
  try {
    if (!isEdit.value) {
      const created = await companiesApi.create({
        code: code.value.trim().toUpperCase(),
        name: name.value.trim(),
        currency: currency.value.trim().toUpperCase(),
        country: country.value.trim().toUpperCase(),
      });
      isDirty.value = false;
      // The company selector in the topbar lists the new company immediately
      await authStore.fetchMe();
      workspace.closeTab('workspace:company-new');
      // Next step: the profile printed on documents
      const path = `/admin/companies/${created.id}/edit`;
      workspace.openTab({ moduleId: 'workspace', viewId: 'company-edit', recordId: created.id, title: `Edit ${created.code}`, icon: 'mdi-pencil-outline', path, closable: true });
      router.replace({ path, state: { notice: `Company ${created.name} was added. Complete the profile printed on documents.` } });
      return;
    }

    const updated = await companiesApi.update(id.value!, {
      name: name.value.trim(),
      country: country.value.trim().toUpperCase(),
      legalName: legalName.value,
      isPkp: isPkp.value,
      pkpSince: isPkp.value ? pkpSince.value || null : null,
      npwp: npwp.value,
      nitku: nitku.value,
      street: street.value,
      street2: street2.value,
      city: city.value,
      province: province.value,
      postalCode: postalCode.value,
      phone: phone.value,
      email: email.value,
      website: website.value,
      receiptHeader: receiptHeader.value,
      receiptFooter: receiptFooter.value,
    });
    isDirty.value = false;
    await authStore.fetchMe();
    await backToList(`Profile ${updated.code} saved.`);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'The company could not be saved.';
  } finally {
    saving.value = false;
  }
}

// Logo changes are saved immediately (separate from the form fields)
async function onLogoPicked(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file || !id.value) return;
  logoError.value = null;
  if (!(COMPANY_LOGO_TYPES as readonly string[]).includes(file.type)) {
    logoError.value = 'The logo must be a PNG or JPEG image.';
    return;
  }
  if (file.size > COMPANY_LOGO_MAX_BYTES) {
    logoError.value = 'The logo can be at most 256 KB.';
    return;
  }
  logoBusy.value = true;
  try {
    logoUpdatedAt.value = (await companiesApi.uploadLogo(id.value, file)).logoUpdatedAt;
  } catch (err) {
    logoError.value = err instanceof Error ? err.message : 'The logo could not be uploaded.';
  } finally {
    logoBusy.value = false;
  }
}

async function removeLogo() {
  if (!id.value) return;
  logoBusy.value = true;
  logoError.value = null;
  try {
    await companiesApi.removeLogo(id.value);
    logoUpdatedAt.value = null;
  } catch (err) {
    logoError.value = err instanceof Error ? err.message : 'The logo could not be removed.';
  } finally {
    logoBusy.value = false;
  }
}

/** Shown once after creating a company (router history state). */
const notice = ref<string | null>(typeof window.history.state?.notice === 'string' ? window.history.state.notice : null);
onMounted(() => {
  if (notice.value) window.history.replaceState({ ...window.history.state, notice: undefined }, '');
});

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
    <PageHeader
      :title="isEdit ? `Edit company ${code}` : 'New company'"
      :subtitle="isEdit ? 'This profile and tax identity are printed on quotations, orders, invoices and receipts.' : 'A new head office or branch appears in the company selector as soon as it is saved.'"
    >
      <template #actions>
        <v-btn variant="text" class="text-none" :disabled="saving" @click="discard">Discard</v-btn>
        <v-btn color="primary" elevation="0" class="text-none" prepend-icon="mdi-content-save-outline" :loading="saving" :disabled="loading" @click="save">Save</v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="notice" type="success" variant="tonal" density="compact" class="mb-4" closable @click:close="notice = null">{{ notice }}</v-alert>
    <LoadingState v-if="loading" :rows="4" :columns="3" />

    <form v-else class="wp-card company-form" novalidate @submit.prevent="save">
      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>

      <section class="wp-doc-section" aria-labelledby="co-identity">
        <h2 id="co-identity" class="wp-doc-section-title">Identity</h2>
        <div class="wp-form-grid">
          <v-text-field
            v-model="code"
            label="Code *"
            density="comfortable"
            variant="outlined"
            maxlength="10"
            :disabled="isEdit"
            :hint="isEdit ? 'The code cannot be changed' : 'Up to 10 characters, for example SBY01'"
            persistent-hint
            :error-messages="errors.code"
            @update:model-value="(v: string) => (code = v.toUpperCase())"
          />
          <v-text-field v-model="name" label="Company name *" density="comfortable" variant="outlined" maxlength="120" :error-messages="errors.name" />
          <v-text-field
            v-if="isEdit"
            v-model="legalName"
            label="Legal name"
            density="comfortable"
            variant="outlined"
            maxlength="200"
            hint="Printed on documents, for example PT Nusa Teknologi Mandiri"
            persistent-hint
          />
          <v-text-field
            v-model="currency"
            label="Accounting currency *"
            density="comfortable"
            variant="outlined"
            maxlength="3"
            :disabled="isEdit"
            :hint="isEdit ? 'Cannot be changed after the company is created' : '3-letter ISO code, for example IDR'"
            persistent-hint
            :error-messages="errors.currency"
            @update:model-value="(v: string) => (currency = v.toUpperCase())"
          />
          <v-text-field
            v-model="country"
            label="Country code *"
            density="comfortable"
            variant="outlined"
            maxlength="2"
            hint="2-letter ISO code, for example ID"
            persistent-hint
            :error-messages="errors.country"
            @update:model-value="(v: string) => (country = v.toUpperCase())"
          />
        </div>
      </section>

      <template v-if="isEdit">
        <section class="wp-doc-section" aria-labelledby="co-tax">
          <h2 id="co-tax" class="wp-doc-section-title">Tax identity</h2>
          <v-switch v-model="isPkp" color="primary" inset hide-details="auto" :error-messages="taxError('isPkp')" label="Taxable entrepreneur (PKP)" />
          <div class="wp-form-grid mt-2">
            <v-text-field
              v-model="npwp"
              label="NPWP"
              density="comfortable"
              variant="outlined"
              inputmode="numeric"
              maxlength="30"
              hint="16 digits; the old 15-digit format is converted automatically"
              persistent-hint
              :error-messages="taxError('taxIdNumber')"
            />
            <v-text-field
              v-model="nitku"
              label="NITKU"
              density="comfortable"
              variant="outlined"
              inputmode="numeric"
              maxlength="40"
              hint="22 digits: NPWP + 6-digit business location code (000000 for the head office)"
              persistent-hint
              :error-messages="taxError('nitku')"
            />
            <AppDatePicker v-if="isPkp" v-model="pkpSince" label="PKP registration date" />
          </div>
        </section>

        <section class="wp-doc-section" aria-labelledby="co-address">
          <h2 id="co-address" class="wp-doc-section-title">Address and contact</h2>
          <div class="wp-form-grid">
            <v-text-field v-model="street" label="Street" density="comfortable" variant="outlined" maxlength="255" />
            <v-text-field v-model="street2" label="Building, floor or unit" density="comfortable" variant="outlined" maxlength="255" />
            <v-text-field v-model="city" label="City or regency" density="comfortable" variant="outlined" maxlength="100" />
            <v-text-field v-model="province" label="Province" density="comfortable" variant="outlined" maxlength="100" />
            <v-text-field v-model="postalCode" label="Postal code" density="comfortable" variant="outlined" inputmode="numeric" maxlength="10" />
            <v-text-field v-model="phone" label="Phone" density="comfortable" variant="outlined" maxlength="30" />
            <v-text-field v-model="email" type="email" label="Email" density="comfortable" variant="outlined" maxlength="150" />
            <v-text-field v-model="website" label="Website" density="comfortable" variant="outlined" maxlength="255" />
          </div>
        </section>

        <section class="wp-doc-section" aria-labelledby="co-logo">
          <h2 id="co-logo" class="wp-doc-section-title">Logo</h2>
          <div class="logo-row">
            <div class="logo-preview" :class="{ empty: !logoUpdatedAt }">
              <img v-if="logoUpdatedAt" :src="companiesApi.logoUrl(id!, logoUpdatedAt)" :alt="`Logo ${name}`" />
              <span v-else>No logo yet</span>
            </div>
            <div class="logo-actions">
              <div class="d-flex flex-wrap ga-2">
                <v-btn variant="outlined" class="text-none" prepend-icon="mdi-upload-outline" :loading="logoBusy" @click="fileInput?.click()">
                  {{ logoUpdatedAt ? 'Replace logo' : 'Upload logo' }}
                </v-btn>
                <v-btn v-if="logoUpdatedAt" variant="text" color="error" class="text-none" :disabled="logoBusy" @click="removeLogo">Remove logo</v-btn>
              </div>
              <p class="wp-hint mt-2">PNG or JPEG, at most 256 KB. Logo changes are saved immediately.</p>
              <p v-if="logoError" class="logo-error" role="alert">{{ logoError }}</p>
            </div>
            <!-- avoid-ai-design-ignore: K7 (hidden file picker; its visible trigger is a v-btn with the global :focus-visible ring) -->
            <input ref="fileInput" type="file" accept="image/png,image/jpeg" class="d-none" aria-label="Choose logo file" @change="onLogoPicked" />
          </div>
        </section>

        <section class="wp-doc-section" aria-labelledby="co-receipt">
          <h2 id="co-receipt" class="wp-doc-section-title">POS receipt</h2>
          <div class="wp-form-grid">
            <v-textarea v-model="receiptHeader" label="Receipt header text" rows="2" auto-grow density="comfortable" variant="outlined" maxlength="300" counter />
            <v-textarea v-model="receiptFooter" label="Receipt footer text" rows="2" auto-grow density="comfortable" variant="outlined" maxlength="300" counter hint="For example a thank-you line or the return policy; printed as entered" persistent-hint />
          </div>
        </section>
      </template>
    </form>

    <ConfirmDialog
      v-model="discardOpen"
      title="Discard changes?"
      :message="isEdit ? 'The changes to the company profile are not saved.' : 'The new company is not saved.'"
      confirm-text="Discard changes"
      cancel-text="Stay here"
      color="error"
      icon="mdi-alert-outline"
      @confirm="confirmDiscard"
    />
  </div>
</template>

<style scoped>
.company-form {
  width: 100%;
}

.logo-row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 16px;
}

.logo-preview {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 160px;
  height: 96px;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  background-color: var(--erp-surface);
  overflow: hidden;
}

.logo-preview.empty {
  border-style: dashed;
  color: var(--erp-text-muted);
  font-size: var(--erp-fs-meta);
}

.logo-preview img {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
}

.logo-actions {
  min-width: 0;
  flex: 1 1 240px;
}

.logo-error {
  margin: 4px 0 0;
  font-size: var(--erp-fs-meta);
  color: var(--erp-status-error);
}
</style>
