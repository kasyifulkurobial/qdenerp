<script setup lang="ts">
import { TAX_ID_TYPES, TAX_ID_TYPE_LABELS, validateTaxIdentity, type ContactType, type TaxIdType } from '@nusa-erp/core-manifest';
import { useLeaveGuard } from '@/composables/useLeaveGuard';
import { ref, computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useContactsStore, type CreateContactPayload, type UpdateContactPayload } from '@/stores/contacts';
import { useWorkspaceStore } from '@/stores/workspace';
import { useTabBack, useTabNavigation } from '@/composables/useTabNavigation';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';

const route = useRoute();
const router = useRouter();
const contactsStore = useContactsStore();
const workspaceStore = useWorkspaceStore();
const openTab = useTabNavigation('contacts');

const isEditMode = computed(() => !!route.params.id && route.params.id !== 'new');
const contactId = computed(() => (isEditMode.value ? (route.params.id as string) : ''));

// Form States
const type = ref<ContactType>('COMPANY');
const name = ref('');
const isCustomer = ref(true);
const isVendor = ref(false);
const email = ref('');
const phone = ref('');
const mobile = ref('');
const website = ref('');
const parentContactId = ref<string | null>(null);
const notes = ref('');
// Tax identity (Phase 17.1): same rules as the API, shared in core-manifest
const taxIdType = ref<TaxIdType | null>(null);
const taxIdNumber = ref('');
const nitku = ref('');
const isPkp = ref(false);
const taxIdTypeItems = TAX_ID_TYPES.map((value) => ({ value, title: TAX_ID_TYPE_LABELS[value] }));
const hasTin = computed(() => taxIdType.value === 'NPWP' || taxIdType.value === 'NIK');

// Credit Limit & Partner Bank Accounts (Phase 18.4d)
const creditLimit = ref<number>(0);
interface BankAccountRow {
  bankName: string;
  accountNumber: string;
  accountHolder: string;
  branch: string;
  isPrimary: boolean;
}
const bankAccounts = ref<BankAccountRow[]>([]);

function addBankAccount() {
  bankAccounts.value.push({
    bankName: 'BCA',
    accountNumber: '',
    accountHolder: name.value.trim(),
    branch: '',
    isPrimary: bankAccounts.value.length === 0,
  });
  onFormChanged();
}

function removeBankAccount(index: number) {
  const wasPrimary = bankAccounts.value[index]?.isPrimary;
  bankAccounts.value.splice(index, 1);
  if (wasPrimary && bankAccounts.value.length > 0 && bankAccounts.value[0]) {
    bankAccounts.value[0].isPrimary = true;
  }
  onFormChanged();
}

function setPrimaryBankAccount(index: number) {
  bankAccounts.value.forEach((b, i) => {
    b.isPrimary = i === index;
  });
  onFormChanged();
}

// Address States
const addressLabel = ref('Head office');
const street = ref('');
const street2 = ref('');
const city = ref('');
const province = ref('');
const postalCode = ref('');
const countryCode = ref('ID');

// UI States
const isSubmitting = ref(false);
const isLoadingContact = ref(false);
const formErrors = ref<Record<string, string>>({});
const submitError = ref<string | null>(null);
const isDirty = ref(false);
const isDiscardConfirmOpen = ref(false);
// Menu, tab and route changes ask before unsaved changes are lost
const leaveGuard = useLeaveGuard(isDirty, isDiscardConfirmOpen);

onMounted(async () => {
  if (contactsStore.companyOptions.length === 0) {
    await contactsStore.fetchCompanyOptions();
  }

  if (isEditMode.value) {
    isLoadingContact.value = true;
    try {
      const contact = await contactsStore.fetchContactDetail(contactId.value);
      if (contact) {
        type.value = contact.type;
        name.value = contact.name;
        isCustomer.value = contact.isCustomer;
        isVendor.value = contact.isVendor;
        email.value = contact.email || '';
        phone.value = contact.phone || '';
        mobile.value = contact.mobile || '';
        website.value = contact.website || '';
        parentContactId.value = contact.parentContactId || null;
        notes.value = contact.notes || '';
        taxIdType.value = contact.taxIdType;
        taxIdNumber.value = contact.taxIdNumber || '';
        nitku.value = contact.nitku || '';
        isPkp.value = contact.isPkp;
        creditLimit.value = Number(contact.creditLimit ?? 0) || 0;
        bankAccounts.value = (contact.bankAccounts ?? []).map((b) => ({
          bankName: b.bankName,
          accountNumber: b.accountNumber,
          accountHolder: b.accountHolder,
          branch: b.branch || '',
          isPrimary: Boolean(b.isPrimary),
        }));

        const primaryAddr = contact.addresses?.find((a) => a.isPrimary) || contact.addresses?.[0];
        if (primaryAddr) {
          addressLabel.value = primaryAddr.label;
          street.value = primaryAddr.street || '';
          street2.value = primaryAddr.street2 || '';
          city.value = primaryAddr.city || '';
          province.value = primaryAddr.province || '';
          postalCode.value = primaryAddr.postalCode || '';
          countryCode.value = primaryAddr.countryCode || 'ID';
        }

        workspaceStore.updateTabTitle(`contacts:contact-edit:${contact.id}`, `Edit ${contact.name}`);
      } else {
        submitError.value = contactsStore.error || 'The contact was not found.';
      }
    } catch (err: any) {
      submitError.value = err.message || 'Could not load the contact for editing.';
    } finally {
      isLoadingContact.value = false;
    }
  }
});

const availableParentCompanies = computed(() => {
  if (!contactId.value) return contactsStore.companyOptions;
  return contactsStore.companyOptions.filter((c) => c.id !== contactId.value);
});

function onFormChanged() {
  isDirty.value = true;
}

function handleDiscard() {
  if (isDirty.value) {
    isDiscardConfirmOpen.value = true;
  } else {
    navigateBack();
  }
}

function confirmDiscard() {
  if (leaveGuard.leave()) return;
  isDirty.value = false;
  isDiscardConfirmOpen.value = false;
  navigateBack();
}

const tabBack = useTabBack();
function navigateBack() {
  tabBack(() => {
    if (isEditMode.value) {
      router.push(`/contacts/${contactId.value}`);
    } else {
      router.push('/contacts');
    }
  });
}

function openDetail(contact: { id: string; name: string; type: ContactType }) {
  openTab(`/contacts/${contact.id}`, contact.name, contact.type === 'PERSON' ? 'mdi-account-outline' : 'mdi-domain', 'contact-detail', contact.id);
}

async function handleSave() {
  formErrors.value = {};
  submitError.value = null;

  if (!name.value.trim()) {
    formErrors.value.name = 'Enter the contact name';
  }
  if (email.value.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())) {
    formErrors.value.email = 'Enter a valid email address';
  }
  if (!isCustomer.value && !isVendor.value) {
    submitError.value = 'Select at least one category: Customer or Vendor';
    return;
  }
  const tax = validateTaxIdentity({ taxIdType: taxIdType.value, taxIdNumber: taxIdNumber.value, nitku: hasTin.value ? nitku.value : '', isPkp: isPkp.value });
  if (!tax.ok) formErrors.value[tax.field] = tax.error;
  // An address needs a street and a city; nothing is filled in on the user's behalf
  const startedAddress = Boolean(street.value.trim() || street2.value.trim() || city.value.trim() || province.value.trim() || postalCode.value.trim());
  if (startedAddress && !street.value.trim()) formErrors.value.street = 'Enter the street for the address';
  if (startedAddress && !city.value.trim()) formErrors.value.city = 'Enter the city for the address';
  if (Object.keys(formErrors.value).length > 0) return;
  const taxPayload = tax.ok ? tax.value : null;

  isSubmitting.value = true;

  try {
    const addressData = startedAddress
      ? {
          label: addressLabel.value.trim() || 'Head office',
          street: street.value.trim(),
          street2: street2.value.trim() || undefined,
          city: city.value.trim(),
          province: province.value.trim() || undefined,
          postalCode: postalCode.value.trim() || undefined,
          countryCode: countryCode.value.trim() || 'ID',
          isPrimary: true,
        }
      : undefined;

    const cleanBankAccounts = bankAccounts.value
      .filter((b) => b.bankName.trim() && b.accountNumber.trim() && b.accountHolder.trim())
      .map((b) => ({
        bankName: b.bankName.trim(),
        accountNumber: b.accountNumber.trim(),
        accountHolder: b.accountHolder.trim(),
        branch: b.branch.trim() || null,
        isPrimary: b.isPrimary,
      }));

    if (isEditMode.value) {
      const payload: UpdateContactPayload = {
        name: name.value.trim(),
        type: type.value,
        isCustomer: isCustomer.value,
        isVendor: isVendor.value,
        email: email.value.trim() || undefined,
        phone: phone.value.trim() || undefined,
        mobile: mobile.value.trim() || undefined,
        website: website.value.trim() || undefined,
        parentContactId: type.value === 'PERSON' ? parentContactId.value : null,
        notes: notes.value.trim() || undefined,
        creditLimit: isCustomer.value ? Math.max(0, Number(creditLimit.value) || 0) : 0,
        bankAccounts: cleanBankAccounts,
        ...taxPayload,
        address: addressData,
      };

      const result = await contactsStore.updateContact(contactId.value, payload);
      if (!result.success || !result.contact) {
        throw new Error(result.message || 'Could not update the contact');
      }
      const updated = result.contact;
      isDirty.value = false;

      openDetail(updated);
    } else {
      const payload: CreateContactPayload = {
        name: name.value.trim(),
        type: type.value,
        isCustomer: isCustomer.value,
        isVendor: isVendor.value,
        email: email.value.trim() || undefined,
        phone: phone.value.trim() || undefined,
        mobile: mobile.value.trim() || undefined,
        website: website.value.trim() || undefined,
        parentContactId: type.value === 'PERSON' ? parentContactId.value || undefined : undefined,
        notes: notes.value.trim() || undefined,
        creditLimit: isCustomer.value ? Math.max(0, Number(creditLimit.value) || 0) : 0,
        bankAccounts: cleanBankAccounts,
        ...taxPayload,
        address: addressData,
      };

      const result = await contactsStore.createContact(payload);
      if (!result.success || !result.contact) {
        throw new Error(result.message || 'Could not create the contact');
      }
      const created = result.contact;
      isDirty.value = false;

      openDetail(created);
    }
  } catch (err: any) {
    submitError.value = err.message || 'Could not save the contact';
  } finally {
    isSubmitting.value = false;
  }
}
</script>


<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader
      :title="isEditMode ? `Edit ${name || 'contact'}` : 'New contact'"
      subtitle="Contact data is used in sales, purchasing and invoicing."
    >
      <template #actions>
        <v-btn variant="outlined" class="text-none" :disabled="isSubmitting" @click="handleDiscard">Discard</v-btn>
        <v-btn
          color="primary"
          elevation="0"
          class="text-none"
          prepend-icon="mdi-content-save-outline"
          :loading="isSubmitting"
          :disabled="isLoadingContact"
          @click="handleSave"
        >
          Save
        </v-btn>
      </template>
    </PageHeader>

    <v-alert v-if="submitError" type="error" variant="tonal" density="compact" closable class="mb-4" @click:close="submitError = null">
      {{ submitError }}
    </v-alert>

    <LoadingState v-if="isLoadingContact" :rows="5" :columns="2" />

    <form v-else class="form-card" novalidate @submit.prevent="handleSave">
      <div class="choice-row">
        <fieldset class="choice-group">
          <legend class="choice-legend">Contact type</legend>
          <v-radio-group v-model="type" inline hide-details density="compact" @update:model-value="onFormChanged">
            <v-radio label="Company" value="COMPANY" color="primary" />
            <v-radio label="Individual" value="PERSON" color="primary" />
          </v-radio-group>
        </fieldset>
        <fieldset class="choice-group">
          <legend class="choice-legend">Category *</legend>
          <div class="choice-inline">
            <v-checkbox v-model="isCustomer" label="Customer" color="primary" hide-details density="compact" @update:model-value="onFormChanged" />
            <v-checkbox v-model="isVendor" label="Vendor" color="primary" hide-details density="compact" @update:model-value="onFormChanged" />
          </div>
        </fieldset>
      </div>

      <section class="form-section">
        <h2 class="wp-section-title">Identity and communication</h2>
        <div class="form-grid">
          <v-text-field
            v-model="name"
            :label="type === 'PERSON' ? 'Full name *' : 'Company name *'"
            variant="outlined"
            density="comfortable"
            :error-messages="formErrors.name"
            @update:model-value="onFormChanged"
          />
          <v-autocomplete
            v-if="type === 'PERSON'"
            v-model="parentContactId"
            :items="availableParentCompanies"
            item-title="name"
            item-value="id"
            label="Parent company"
            hint="The company this person works for"
            persistent-hint
            variant="outlined"
            density="comfortable"
            clearable
            @update:model-value="onFormChanged"
          />
          <v-text-field
            v-model="email"
            label="Email"
            type="email"
            variant="outlined"
            density="comfortable"
            :error-messages="formErrors.email"
            @update:model-value="onFormChanged"
          />
          <v-text-field v-model="phone" label="Office phone" type="tel" variant="outlined" density="comfortable" @update:model-value="onFormChanged" />
          <v-text-field v-model="mobile" label="Mobile or WhatsApp" type="tel" variant="outlined" density="comfortable" @update:model-value="onFormChanged" />
          <v-text-field v-model="website" label="Website" variant="outlined" density="comfortable" @update:model-value="onFormChanged" />
        </div>
      </section>

      <section class="form-section">
        <h2 class="wp-section-title">Tax identity</h2>
        <div class="form-grid">
          <v-select
            v-model="taxIdType"
            :items="taxIdTypeItems"
            label="Identity type"
            clearable
            variant="outlined"
            density="comfortable"
            hint="NPWP for businesses; NIK for individuals"
            persistent-hint
            @update:model-value="onFormChanged"
          />
          <v-text-field
            v-model="taxIdNumber"
            :label="taxIdType ? `${TAX_ID_TYPE_LABELS[taxIdType]} number` : 'Identity number'"
            :disabled="!taxIdType"
            inputmode="numeric"
            maxlength="40"
            variant="outlined"
            density="comfortable"
            :hint="taxIdType === 'NPWP' ? '16 digits; the old 15-digit format is converted automatically' : undefined"
            persistent-hint
            :error-messages="formErrors.taxIdNumber"
            @update:model-value="onFormChanged"
          />
          <v-text-field
            v-if="hasTin"
            v-model="nitku"
            label="NITKU"
            inputmode="numeric"
            maxlength="40"
            variant="outlined"
            density="comfortable"
            hint="Optional, 22 digits: identity number + 6-digit place of business code"
            persistent-hint
            :error-messages="formErrors.nitku"
            @update:model-value="onFormChanged"
          />
        </div>
        <v-checkbox
          v-model="isPkp"
          label="Taxable entrepreneur (PKP)"
          color="primary"
          density="compact"
          hide-details="auto"
          :error-messages="formErrors.isPkp"
          @update:model-value="onFormChanged"
        />
      </section>

      <section class="form-section">
        <h2 class="wp-section-title">Primary address</h2>
        <div class="form-grid">
          <v-text-field v-model="addressLabel" label="Address label" hint="For example Head office or Warehouse" persistent-hint variant="outlined" density="comfortable" @update:model-value="onFormChanged" />
          <v-text-field v-model="street" label="Street" variant="outlined" density="comfortable" :error-messages="formErrors.street" @update:model-value="onFormChanged" />
          <v-text-field v-model="street2" label="Building, floor or unit" variant="outlined" density="comfortable" @update:model-value="onFormChanged" />
          <v-text-field v-model="city" label="City or regency" variant="outlined" density="comfortable" :error-messages="formErrors.city" @update:model-value="onFormChanged" />
          <v-text-field v-model="province" label="Province" variant="outlined" density="comfortable" @update:model-value="onFormChanged" />
          <v-text-field v-model="postalCode" label="Postal code" variant="outlined" density="comfortable" @update:model-value="onFormChanged" />
          <v-text-field v-model="countryCode" label="Country" readonly disabled variant="outlined" density="comfortable" />
        </div>
      </section>

      <section class="form-section">
        <div class="d-flex align-center justify-space-between mb-3">
          <h2 class="wp-section-title mb-0">Credit limit &amp; bank accounts</h2>
          <v-btn
            variant="outlined"
            size="small"
            class="text-none"
            prepend-icon="mdi-bank-plus"
            @click="addBankAccount"
          >
            Add bank account
          </v-btn>
        </div>
        <div v-if="isCustomer" class="form-grid mb-4">
          <v-text-field
            v-model.number="creditLimit"
            label="Customer credit limit (IDR)"
            type="number"
            min="0"
            prefix="Rp"
            variant="outlined"
            density="comfortable"
            hint="0 = no credit limit warning on Sales Orders and Customer Invoices"
            persistent-hint
            @update:model-value="onFormChanged"
          />
        </div>

        <p v-if="bankAccounts.length === 0" class="text-body-2 text-medium-emphasis mb-0">
          No partner bank accounts added yet. Add bank accounts for vendor payouts or customer refunds.
        </p>
        <div v-else class="d-flex flex-column ga-3">
          <div
            v-for="(acct, idx) in bankAccounts"
            :key="idx"
            class="bank-account-row"
          >
            <v-text-field
              v-model="acct.bankName"
              label="Bank name *"
              placeholder="BCA / Mandiri / BRI / BNI"
              variant="outlined"
              density="compact"
              hide-details
              @update:model-value="onFormChanged"
            />
            <v-text-field
              v-model="acct.accountNumber"
              label="Account number *"
              variant="outlined"
              density="compact"
              hide-details
              @update:model-value="onFormChanged"
            />
            <v-text-field
              v-model="acct.accountHolder"
              label="Account holder *"
              variant="outlined"
              density="compact"
              hide-details
              @update:model-value="onFormChanged"
            />
            <v-text-field
              v-model="acct.branch"
              label="Branch (optional)"
              variant="outlined"
              density="compact"
              hide-details
              @update:model-value="onFormChanged"
            />
            <div class="d-flex align-center ga-2">
              <v-checkbox
                :model-value="acct.isPrimary"
                label="Primary"
                color="primary"
                density="compact"
                hide-details
                @update:model-value="() => setPrimaryBankAccount(idx)"
              />
              <v-btn
                icon="mdi-delete-outline"
                variant="text"
                size="small"
                color="error"
                title="Remove bank account"
                @click="removeBankAccount(idx)"
              />
            </div>
          </div>
        </div>
      </section>

      <section class="form-section">
        <h2 class="wp-section-title">Internal notes</h2>
        <v-textarea
          v-model="notes"
          label="Notes"
          hint="Only visible to your team, for example bank accounts or payment preferences."
          persistent-hint
          rows="3"
          auto-grow
          variant="outlined"
          density="comfortable"
          @update:model-value="onFormChanged"
        />
      </section>
    </form>

    <ConfirmDialog
      v-model="isDiscardConfirmOpen"
      title="Discard changes?"
      message="Changes to this contact are not saved and will be lost."
      confirm-text="Discard changes"
      cancel-text="Keep editing"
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
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
  gap: 12px 16px;
}

.form-section {
  margin-top: 20px;
  padding-top: 20px;
  border-top: 1px solid var(--erp-divider);
}

.choice-row {
  display: flex;
  flex-wrap: wrap;
  gap: 12px 40px;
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
}

.choice-inline {
  display: flex;
  flex-wrap: wrap;
  gap: 0 16px;
}

.bank-account-row {
  display: grid;
  grid-template-columns: 1fr 1.2fr 1.2fr 1fr auto;
  gap: 10px;
  align-items: center;
}

@media (max-width: 900px) {
  .bank-account-row {
    grid-template-columns: 1fr;
  }
}
</style>
