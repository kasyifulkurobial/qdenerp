<script setup lang="ts">
import { useLeaveGuard } from '@/composables/useLeaveGuard';
import { ref, computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { ContactType } from '@nusa-erp/core-manifest';
import { useContactsStore, type CreateContactPayload, type UpdateContactPayload } from '@/stores/contacts';
import { useWorkspaceStore } from '@/stores/workspace';
import { useTabNavigation } from '@/composables/useTabNavigation';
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

// Address States
const addressLabel = ref('Kantor Pusat');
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

        workspaceStore.openTab({
          moduleId: 'contacts',
          viewId: 'contact-edit',
          recordId: contact.id,
          title: `Ubah ${contact.name}`,
          icon: 'mdi-account-edit-outline',
          path: `/contacts/${contact.id}/edit`,
          closable: true,
        });
      } else {
        submitError.value = contactsStore.error || 'Kontak tidak ditemukan.';
      }
    } catch (err: any) {
      submitError.value = err.message || 'Gagal memuat detail kontak untuk diubah.';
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

function navigateBack() {
  if (isEditMode.value) {
    router.push(`/contacts/${contactId.value}`);
  } else {
    router.push('/contacts');
  }
}

function openDetail(contact: { id: string; name: string; type: ContactType }) {
  openTab(`/contacts/${contact.id}`, contact.name, contact.type === 'PERSON' ? 'mdi-account-outline' : 'mdi-domain', 'contact-detail', contact.id);
}

async function handleSave() {
  formErrors.value = {};
  submitError.value = null;

  if (!name.value.trim()) {
    formErrors.value.name = 'Nama kontak bisnis wajib diisi';
  }
  if (email.value.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())) {
    formErrors.value.email = 'Format email tidak valid';
  }
  if (!isCustomer.value && !isVendor.value) {
    submitError.value = 'Minimal pilih salah satu kategori: Pelanggan atau Vendor';
    return;
  }
  if (Object.keys(formErrors.value).length > 0) return;

  isSubmitting.value = true;

  try {
    const hasAddress = Boolean(
      street.value.trim() ||
        city.value.trim() ||
        province.value.trim() ||
        postalCode.value.trim(),
    );

    const addressData = hasAddress
      ? {
          label: addressLabel.value.trim() || 'Kantor Pusat',
          street: street.value.trim() || '-',
          street2: street2.value.trim() || undefined,
          city: city.value.trim() || 'Jakarta',
          province: province.value.trim() || undefined,
          postalCode: postalCode.value.trim() || undefined,
          countryCode: countryCode.value.trim() || 'ID',
          isPrimary: true,
        }
      : undefined;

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
        address: addressData,
      };

      const result = await contactsStore.updateContact(contactId.value, payload);
      if (!result.success || !result.contact) {
        throw new Error(result.message || 'Gagal memperbarui kontak');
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
        address: addressData,
      };

      const result = await contactsStore.createContact(payload);
      if (!result.success || !result.contact) {
        throw new Error(result.message || 'Gagal membuat kontak');
      }
      const created = result.contact;
      isDirty.value = false;

      openDetail(created);
    }
  } catch (err: any) {
    submitError.value = err.message || 'Gagal menyimpan kontak';
  } finally {
    isSubmitting.value = false;
  }
}
</script>


<template>
  <div class="wp-page pa-4 pa-md-6">
    <PageHeader
      :title="isEditMode ? `Ubah ${name || 'Kontak'}` : 'Kontak Baru'"
      subtitle="Data kontak dipakai di penjualan, pembelian, dan penagihan."
    >
      <template #actions>
        <v-btn variant="text" class="text-none" :disabled="isSubmitting" @click="handleDiscard">Batal</v-btn>
        <v-btn
          color="primary"
          elevation="0"
          class="text-none"
          prepend-icon="mdi-content-save-outline"
          :loading="isSubmitting"
          :disabled="isLoadingContact"
          @click="handleSave"
        >
          Simpan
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
          <legend class="choice-legend">Jenis kontak</legend>
          <v-radio-group v-model="type" inline hide-details density="compact" @update:model-value="onFormChanged">
            <v-radio label="Perusahaan" value="COMPANY" color="primary" />
            <v-radio label="Individu" value="PERSON" color="primary" />
          </v-radio-group>
        </fieldset>
        <fieldset class="choice-group">
          <legend class="choice-legend">Kategori *</legend>
          <div class="choice-inline">
            <v-checkbox v-model="isCustomer" label="Pelanggan" color="primary" hide-details density="compact" @update:model-value="onFormChanged" />
            <v-checkbox v-model="isVendor" label="Vendor" color="primary" hide-details density="compact" @update:model-value="onFormChanged" />
          </div>
        </fieldset>
      </div>

      <section class="form-section">
        <h2 class="wp-section-title">Identitas dan komunikasi</h2>
        <div class="form-grid">
          <v-text-field
            v-model="name"
            :label="type === 'PERSON' ? 'Nama lengkap *' : 'Nama perusahaan *'"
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
            label="Perusahaan induk"
            hint="Perusahaan tempat orang ini bekerja"
            persistent-hint
            variant="outlined"
            density="comfortable"
            clearable
            @update:model-value="onFormChanged"
          />
          <v-text-field
            v-model="email"
            label="E-mail"
            type="email"
            variant="outlined"
            density="comfortable"
            :error-messages="formErrors.email"
            @update:model-value="onFormChanged"
          />
          <v-text-field v-model="phone" label="Telepon kantor" type="tel" variant="outlined" density="comfortable" @update:model-value="onFormChanged" />
          <v-text-field v-model="mobile" label="Ponsel atau WhatsApp" type="tel" variant="outlined" density="comfortable" @update:model-value="onFormChanged" />
          <v-text-field v-model="website" label="Situs web" variant="outlined" density="comfortable" @update:model-value="onFormChanged" />
        </div>
      </section>

      <section class="form-section">
        <h2 class="wp-section-title">Alamat utama</h2>
        <div class="form-grid">
          <v-text-field v-model="addressLabel" label="Label alamat" hint="Misalnya Kantor Pusat atau Gudang" persistent-hint variant="outlined" density="comfortable" @update:model-value="onFormChanged" />
          <v-text-field v-model="street" label="Jalan" variant="outlined" density="comfortable" @update:model-value="onFormChanged" />
          <v-text-field v-model="street2" label="Gedung, lantai, atau unit" variant="outlined" density="comfortable" @update:model-value="onFormChanged" />
          <v-text-field v-model="city" label="Kota atau kabupaten" variant="outlined" density="comfortable" @update:model-value="onFormChanged" />
          <v-text-field v-model="province" label="Provinsi" variant="outlined" density="comfortable" @update:model-value="onFormChanged" />
          <v-text-field v-model="postalCode" label="Kode pos" variant="outlined" density="comfortable" @update:model-value="onFormChanged" />
          <v-text-field v-model="countryCode" label="Negara" readonly disabled variant="outlined" density="comfortable" />
        </div>
      </section>

      <section class="form-section">
        <h2 class="wp-section-title">Catatan internal</h2>
        <v-textarea
          v-model="notes"
          label="Catatan"
          hint="Hanya terlihat oleh tim internal, misalnya rekening bank atau preferensi pembayaran."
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
      title="Buang perubahan?"
      message="Perubahan pada kontak ini belum disimpan."
      confirm-text="Buang perubahan"
      cancel-text="Tetap di sini"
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
  max-width: 960px;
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
</style>
