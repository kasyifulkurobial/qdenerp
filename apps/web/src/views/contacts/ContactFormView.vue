<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { ContactType } from '@nusa-erp/core-manifest';
import { useContactsStore, type CreateContactPayload, type UpdateContactPayload } from '@/stores/contacts';
import { useWorkspaceStore } from '@/stores/workspace';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import LoadingState from '@/components/common/LoadingState.vue';

const route = useRoute();
const router = useRouter();
const contactsStore = useContactsStore();
const workspaceStore = useWorkspaceStore();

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
const formErrors = ref<Record<string, string>>({});
const submitError = ref<string | null>(null);
const isDirty = ref(false);
const isDiscardConfirmOpen = ref(false);

onMounted(async () => {
  if (contactsStore.companyOptions.length === 0) {
    await contactsStore.fetchContacts({ type: 'COMPANY', limit: 100 });
  }

  if (isEditMode.value) {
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
          title: `Edit ${contact.name}`,
          icon: 'mdi-pencil',
          path: `/contacts/${contact.id}/edit`,
          closable: true,
        });
      }
    } catch (err: any) {
      submitError.value = err.message || 'Gagal memuat detail kontak untuk diedit.';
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

      workspaceStore.openTab({
        moduleId: 'contacts',
        viewId: 'contact-detail',
        recordId: updated.id,
        title: updated.name,
        icon: 'mdi-account-outline',
        path: `/contacts/${updated.id}`,
        closable: true,
      });
      router.push(`/contacts/${updated.id}`);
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

      workspaceStore.openTab({
        moduleId: 'contacts',
        viewId: 'contact-detail',
        recordId: created.id,
        title: created.name,
        icon: 'mdi-account-outline',
        path: `/contacts/${created.id}`,
        closable: true,
      });
      router.push(`/contacts/${created.id}`);
    }
  } catch (err: any) {
    submitError.value = err.message || 'Gagal menyimpan kontak';
  } finally {
    isSubmitting.value = false;
  }
}
</script>

<template>
  <div class="contact-form-view pa-6">
    <!-- Header -->
    <div class="form-header d-flex align-center justify-space-between mb-6 pb-4 border-b">
      <div>
        <div class="d-flex align-center gap-2">
          <v-btn
            icon="mdi-arrow-left"
            variant="text"
            size="small"
            color="primary"
            @click="handleDiscard"
          />
          <h1 class="text-h5 font-weight-bold deep-sage--text">
            {{ isEditMode ? `Edit Kontak: ${name || '...'}` : 'Buat Kontak Bisnis Baru' }}
          </h1>
        </div>
        <p class="text-caption text-medium-emphasis ml-8">
          Formulir lengkap manajemen data master rekanan bisnis pelanggan dan vendor
        </p>
      </div>

      <!-- Action Buttons -->
      <div class="d-flex align-center gap-2">
        <v-btn
          variant="outlined"
          color="secondary"
          class="text-none font-weight-medium"
          :disabled="isSubmitting"
          @click="handleDiscard"
        >
          Batalkan / Buang
        </v-btn>
        <v-btn
          color="primary"
          variant="flat"
          prepend-icon="mdi-content-save-outline"
          class="text-none font-weight-medium shadow-sm"
          :loading="isSubmitting"
          @click="handleSave"
        >
          Simpan Kontak
        </v-btn>
      </div>
    </div>

    <!-- Error Alert -->
    <v-alert
      v-if="submitError"
      type="error"
      variant="tonal"
      closable
      class="mb-6 rounded-lg"
      @click:close="submitError = null"
    >
      {{ submitError }}
    </v-alert>

    <LoadingState v-if="contactsStore.isLoading && isEditMode && !name" message="Memuat data kontak..." />

    <!-- Form Body -->
    <v-card elevation="0" border rounded="lg" class="pa-6 contact-paper">
      <!-- Contact Type & Badges -->
      <div class="d-flex flex-wrap align-center justify-space-between gap-4 mb-6 pb-4 border-b">
        <div class="d-flex align-center gap-4">
          <v-radio-group
            v-model="type"
            inline
            hide-details
            @update:model-value="onFormChanged"
          >
            <v-radio label="Perusahaan / Badan Usaha" value="COMPANY" color="primary" />
            <v-radio label="Individu / Perorangan" value="INDIVIDUAL" color="primary" />
          </v-radio-group>
        </div>

        <!-- Classification Checkboxes -->
        <div class="d-flex align-center gap-4">
          <v-checkbox
            v-model="isCustomer"
            label="Pelanggan (Customer)"
            color="primary"
            hide-details
            density="compact"
            @update:model-value="onFormChanged"
          />
          <v-checkbox
            v-model="isVendor"
            label="Pemasok (Vendor)"
            color="primary"
            hide-details
            density="compact"
            @update:model-value="onFormChanged"
          />
        </div>
      </div>

      <!-- General Info -->
      <v-row class="mb-4">
        <v-col cols="12" md="6">
          <v-text-field
            v-model="name"
            label="Nama Kontak / Perusahaan *"
            placeholder="Contoh: PT Sumber Rezeki Bersama"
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
            label="Perusahaan Induk (Afiliasi)"
            placeholder="Pilih perusahaan terkait..."
            variant="outlined"
            density="comfortable"
            clearable
            @update:model-value="onFormChanged"
          />

          <v-text-field
            v-model="email"
            label="Email Bisnis"
            placeholder="kontak@perusahaan.co.id"
            type="email"
            variant="outlined"
            density="comfortable"
            prepend-inner-icon="mdi-email-outline"
            :error-messages="formErrors.email"
            @update:model-value="onFormChanged"
          />

          <v-row>
            <v-col cols="12" sm="6">
              <v-text-field
                v-model="phone"
                label="Nomor Telepon Kantor"
                placeholder="+62 21 555-0100"
                variant="outlined"
                density="comfortable"
                prepend-inner-icon="mdi-phone-outline"
                @update:model-value="onFormChanged"
              />
            </v-col>
            <v-col cols="12" sm="6">
              <v-text-field
                v-model="mobile"
                label="Nomor HP / WhatsApp"
                placeholder="+62 812-3456-7890"
                variant="outlined"
                density="comfortable"
                prepend-inner-icon="mdi-cellphone"
                @update:model-value="onFormChanged"
              />
            </v-col>
          </v-row>

          <v-text-field
            v-model="website"
            label="Situs Web"
            placeholder="https://www.perusahaan.co.id"
            variant="outlined"
            density="comfortable"
            prepend-inner-icon="mdi-web"
            @update:model-value="onFormChanged"
          />
        </v-col>

        <!-- Address Info -->
        <v-col cols="12" md="6">
          <div class="text-subtitle-2 font-weight-bold deep-sage--text mb-2">
            Alamat Kantor / Operasional
          </div>

          <v-text-field
            v-model="addressLabel"
            label="Label Alamat"
            placeholder="Kantor Pusat / Gudang Utama"
            variant="outlined"
            density="comfortable"
            class="mb-2"
            @update:model-value="onFormChanged"
          />

          <v-text-field
            v-model="street"
            label="Jalan / Alamat Baris 1"
            placeholder="Jl. Jenderal Sudirman Kav. 52-53"
            variant="outlined"
            density="comfortable"
            class="mb-2"
            @update:model-value="onFormChanged"
          />

          <v-text-field
            v-model="street2"
            label="Alamat Baris 2 (Gedung / Unit)"
            placeholder="Gedung Menara Nusa, Lantai 12"
            variant="outlined"
            density="comfortable"
            class="mb-2"
            @update:model-value="onFormChanged"
          />

          <v-row>
            <v-col cols="12" sm="6">
              <v-text-field
                v-model="city"
                label="Kota / Kabupaten"
                placeholder="Jakarta Selatan"
                variant="outlined"
                density="comfortable"
                @update:model-value="onFormChanged"
              />
            </v-col>
            <v-col cols="12" sm="6">
              <v-text-field
                v-model="province"
                label="Provinsi"
                placeholder="DKI Jakarta"
                variant="outlined"
                density="comfortable"
                @update:model-value="onFormChanged"
              />
            </v-col>
          </v-row>

          <v-row>
            <v-col cols="12" sm="6">
              <v-text-field
                v-model="postalCode"
                label="Kode Pos"
                placeholder="12190"
                variant="outlined"
                density="comfortable"
                @update:model-value="onFormChanged"
              />
            </v-col>
            <v-col cols="12" sm="6">
              <v-text-field
                v-model="countryCode"
                label="Negara"
                readonly
                disabled
                variant="outlined"
                density="comfortable"
              />
            </v-col>
          </v-row>
        </v-col>
      </v-row>

      <v-divider class="my-4" />

      <!-- Notes -->
      <v-textarea
        v-model="notes"
        label="Catatan Internal"
        placeholder="Informasi rekening bank rekanan, kontak PIC alternatif, atau preferensi pembayaran..."
        rows="3"
        variant="outlined"
        density="comfortable"
        @update:model-value="onFormChanged"
      />
    </v-card>

    <!-- Discard Unsaved Changes Confirmation Modal -->
    <ConfirmDialog
      v-model="isDiscardConfirmOpen"
      title="Buang Perubahan Kontak?"
      message="Ada perubahan yang belum disimpan. Jika Anda membatalkan sekarang, perubahan Anda akan hilang."
      confirm-text="Ya, Buang Perubahan"
      cancel-text="Lanjut Mengedit"
      color="error"
      icon="mdi-alert-circle-outline"
      @confirm="confirmDiscard"
    />
  </div>
</template>

<style scoped>
.contact-form-view {
  background-color: var(--color-background-primary, #fafaf6);
  min-height: 100%;
}

.contact-paper {
  background-color: #ffffff;
}

.deep-sage--text {
  color: #344c40;
}

.gap-2 {
  gap: 8px;
}

.gap-4 {
  gap: 16px;
}
</style>
