<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import type { ContactType, ContactDetailDto } from '@nusa-erp/core-manifest';
import { useContactsStore, type CreateContactPayload, type UpdateContactPayload } from '@/stores/contacts';

const props = defineProps<{
  modelValue: boolean;
  contact?: ContactDetailDto | null;
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void;
  (e: 'saved', contact: ContactDetailDto): void;
}>();

const contactsStore = useContactsStore();

const isEditing = computed(() => Boolean(props.contact?.id));
const dialogTitle = computed(() => (isEditing.value ? 'Ubah Kontak Bisnis' : 'Tambah Kontak Baru'));

// Form states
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

// Address states
const addressLabel = ref('Kantor Pusat');
const street = ref('');
const street2 = ref('');
const city = ref('');
const province = ref('');
const postalCode = ref('');
const countryCode = ref('ID');

// Validation & Error
const formErrors = ref<Record<string, string>>({});
const submitError = ref<string | null>(null);

// Filter parent company options to exclude self when editing
const availableParentCompanies = computed(() => {
  if (!props.contact?.id) return contactsStore.companyOptions;
  return contactsStore.companyOptions.filter((c) => c.id !== props.contact?.id);
});

function resetForm() {
  formErrors.value = {};
  submitError.value = null;

  if (props.contact) {
    type.value = props.contact.type;
    name.value = props.contact.name;
    isCustomer.value = props.contact.isCustomer;
    isVendor.value = props.contact.isVendor;
    email.value = props.contact.email || '';
    phone.value = props.contact.phone || '';
    mobile.value = props.contact.mobile || '';
    website.value = props.contact.website || '';
    parentContactId.value = props.contact.parentContactId || null;
    notes.value = props.contact.notes || '';

    // Populate primary address if present
    const primaryAddr = props.contact.addresses?.find((a) => a.isPrimary) || props.contact.addresses?.[0];
    if (primaryAddr) {
      addressLabel.value = primaryAddr.label || 'Kantor Pusat';
      street.value = primaryAddr.street || '';
      street2.value = primaryAddr.street2 || '';
      city.value = primaryAddr.city || '';
      province.value = primaryAddr.province || '';
      postalCode.value = primaryAddr.postalCode || '';
      countryCode.value = primaryAddr.countryCode || 'ID';
    } else {
      addressLabel.value = type.value === 'PERSON' ? 'Rumah' : 'Kantor Pusat';
      street.value = '';
      street2.value = '';
      city.value = '';
      province.value = '';
      postalCode.value = '';
      countryCode.value = 'ID';
    }
  } else {
    type.value = 'COMPANY';
    name.value = '';
    isCustomer.value = true;
    isVendor.value = false;
    email.value = '';
    phone.value = '';
    mobile.value = '';
    website.value = '';
    parentContactId.value = null;
    notes.value = '';

    addressLabel.value = 'Kantor Pusat';
    street.value = '';
    street2.value = '';
    city.value = '';
    province.value = '';
    postalCode.value = '';
    countryCode.value = 'ID';
  }
}

watch(
  () => props.modelValue,
  (val) => {
    if (val) {
      resetForm();
      contactsStore.fetchCompanyOptions();
    }
  },
  { immediate: true },
);

function validateForm(): boolean {
  formErrors.value = {};
  let valid = true;

  if (!name.value.trim()) {
    formErrors.value.name = 'Nama kontak wajib diisi.';
    valid = false;
  }

  if (email.value.trim()) {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email.value.trim())) {
      formErrors.value.email = 'Format alamat email tidak valid.';
      valid = false;
    }
  }

  if (!isCustomer.value && !isVendor.value) {
    formErrors.value.classification = 'Pilih minimal salah satu: Pelanggan atau Vendor.';
    valid = false;
  }

  return valid;
}

function onPhoneKeydown(e: KeyboardEvent) {
  if (['Backspace', 'Delete', 'ArrowLeft', 'ArrowRight', 'Tab', 'Home', 'End'].includes(e.key)) return;
  if (e.ctrlKey || e.metaKey) return;
  if (!/^[0-9+ \-()]$/.test(e.key)) {
    e.preventDefault();
  }
}

function onDigitsKeydown(e: KeyboardEvent) {
  if (['Backspace', 'Delete', 'ArrowLeft', 'ArrowRight', 'Tab', 'Home', 'End'].includes(e.key)) return;
  if (e.ctrlKey || e.metaKey) return;
  if (!/^[0-9]$/.test(e.key)) {
    e.preventDefault();
  }
}

async function handleSubmit() {
  if (!validateForm()) return;

  submitError.value = null;

  const addressData = street.value.trim() || city.value.trim()
    ? {
        label: addressLabel.value.trim() || 'Alamat',
        street: street.value.trim(),
        street2: street2.value.trim() || undefined,
        city: city.value.trim() || 'Jakarta',
        province: province.value.trim() || undefined,
        postalCode: postalCode.value.trim() || undefined,
        countryCode: countryCode.value.trim() || 'ID',
        isPrimary: true,
      }
    : undefined;

  if (isEditing.value && props.contact) {
    const payload: UpdateContactPayload = {
      type: type.value,
      name: name.value.trim(),
      email: email.value.trim() || undefined,
      phone: phone.value.trim() || undefined,
      mobile: mobile.value.trim() || undefined,
      website: website.value.trim() || undefined,
      parentContactId: parentContactId.value || null,
      isCustomer: isCustomer.value,
      isVendor: isVendor.value,
      notes: notes.value.trim() || undefined,
      address: addressData,
    };

    const result = await contactsStore.updateContact(props.contact.id, payload);
    if (result.success && result.contact) {
      emit('saved', result.contact);
      emit('update:modelValue', false);
    } else {
      submitError.value = result.message || 'Gagal memperbarui kontak.';
    }
  } else {
    const payload: CreateContactPayload = {
      type: type.value,
      name: name.value.trim(),
      email: email.value.trim() || undefined,
      phone: phone.value.trim() || undefined,
      mobile: mobile.value.trim() || undefined,
      website: website.value.trim() || undefined,
      parentContactId: parentContactId.value || undefined,
      isCustomer: isCustomer.value,
      isVendor: isVendor.value,
      notes: notes.value.trim() || undefined,
      address: addressData,
    };

    const result = await contactsStore.createContact(payload);
    if (result.success && result.contact) {
      emit('saved', result.contact);
      emit('update:modelValue', false);
    } else {
      submitError.value = result.message || 'Gagal menyimpan kontak baru.';
    }
  }
}
</script>

<template>
  <v-dialog
    :model-value="modelValue"
    max-width="720"
    persistent
    scrollable
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div class="contact-modal-card">
      <!-- Modal Header -->
      <div class="modal-header d-flex align-center justify-space-between px-6 py-4">
        <div class="d-flex align-center ga-3">
          <div class="header-icon-box">
            <v-icon
              :icon="type === 'COMPANY' ? 'mdi-domain' : 'mdi-account-outline'"
              size="20"
              color="#344C40"
            />
          </div>
          <div>
            <h2 class="modal-title">{{ dialogTitle }}</h2>
            <span class="modal-subtitle">Master data mitra bisnis dan buku kontak perusahaan</span>
          </div>
        </div>
        <button
          type="button"
          class="modal-close-btn"
          aria-label="Tutup dialog"
          @click="emit('update:modelValue', false)"
        >
          <v-icon icon="mdi-close" size="18" />
        </button>
      </div>

      <!-- Modal Body -->
      <div class="modal-body px-6 py-4">
        <!-- Error alert -->
        <div v-if="submitError" class="alert-box alert-error mb-4">
          <v-icon icon="mdi-alert-circle-outline" size="18" class="mr-2" />
          <span>{{ submitError }}</span>
        </div>

        <form @submit.prevent="handleSubmit">
          <!-- Contact Type & Classification -->
          <div class="form-section mb-5">
            <label class="section-label">Klasifikasi Entitas</label>
            <div class="d-flex flex-wrap align-center justify-space-between ga-3 pt-2">
              <!-- Type selector pills -->
              <div class="type-pill-group d-flex align-center ga-1">
                <button
                  type="button"
                  class="type-pill-btn"
                  :class="{ 'is-selected': type === 'COMPANY' }"
                  @click="type = 'COMPANY'"
                >
                  <v-icon icon="mdi-domain" size="16" class="mr-1" />
                  Perusahaan
                </button>
                <button
                  type="button"
                  class="type-pill-btn"
                  :class="{ 'is-selected': type === 'PERSON' }"
                  @click="type = 'PERSON'"
                >
                  <v-icon icon="mdi-account-outline" size="16" class="mr-1" />
                  Individu
                </button>
              </div>

              <!-- Customer / Vendor Checkboxes -->
              <div class="d-flex align-center ga-4">
                <label class="custom-checkbox">
                  <input v-model="isCustomer" type="checkbox" />
                  <span class="checkbox-text">Pelanggan</span>
                </label>
                <label class="custom-checkbox">
                  <input v-model="isVendor" type="checkbox" />
                  <span class="checkbox-text">Vendor</span>
                </label>
              </div>
            </div>
            <span v-if="formErrors.classification" class="field-error">
              {{ formErrors.classification }}
            </span>
          </div>

          <!-- General Details -->
          <div class="form-section mb-5">
            <label class="section-label">Informasi Utama</label>
            <div class="grid-row pt-2">
              <div class="grid-col col-12">
                <label class="field-label" for="contact-name">
                  Nama Kontak / Perusahaan <span class="required">*</span>
                </label>
                <input
                  id="contact-name"
                  v-model="name"
                  type="text"
                  class="form-input"
                  :class="{ 'has-error': formErrors.name }"
                  placeholder="e.g. PT Maju Bersama atau Rina Putri"
                  required
                />
                <span v-if="formErrors.name" class="field-error">{{ formErrors.name }}</span>
              </div>

              <div class="grid-col col-6">
                <label class="field-label" for="contact-email">Alamat Email</label>
                <input
                  id="contact-email"
                  v-model="email"
                  type="email"
                  class="form-input"
                  :class="{ 'has-error': formErrors.email }"
                  placeholder="kontak@perusahaan.id"
                />
                <span v-if="formErrors.email" class="field-error">{{ formErrors.email }}</span>
              </div>

              <div class="grid-col col-6">
                <label class="field-label" for="contact-phone">Nomor Telepon Kantor</label>
                <input
                  id="contact-phone"
                  v-model="phone"
                  type="tel"
                  class="form-input"
                  placeholder="+62 21 555-0101"
                  @keydown="onPhoneKeydown"
                  @input="phone = phone.replace(/[^0-9+\s\-()]/g, '')"
                />
              </div>

              <div class="grid-col col-6">
                <label class="field-label" for="contact-mobile">Nomor Ponsel (WhatsApp/Seluler)</label>
                <input
                  id="contact-mobile"
                  v-model="mobile"
                  type="tel"
                  class="form-input"
                  placeholder="+62 812-3456-7890"
                  @keydown="onPhoneKeydown"
                  @input="mobile = mobile.replace(/[^0-9+\s\-()]/g, '')"
                />
              </div>

              <div class="grid-col col-6">
                <label class="field-label" for="contact-website">Website Perusahaan</label>
                <input
                  id="contact-website"
                  v-model="website"
                  type="url"
                  class="form-input"
                  placeholder="https://perusahaan.id"
                />
              </div>

              <div class="grid-col col-12">
                <label class="field-label" for="contact-parent">
                  Perusahaan Induk / Afiliasi (Opsional)
                </label>
                <select id="contact-parent" v-model="parentContactId" class="form-select">
                  <option :value="null">-- Tidak ada perusahaan induk --</option>
                  <option
                    v-for="company in availableParentCompanies"
                    :key="company.id"
                    :value="company.id"
                  >
                    {{ company.name }}
                  </option>
                </select>
                <span class="field-hint">
                  Hubungkan kontak person dengan badan usaha induknya
                </span>
              </div>
            </div>
          </div>

          <!-- Primary Address Section -->
          <div class="form-section mb-5">
            <label class="section-label">Alamat Utama</label>
            <div class="grid-row pt-2">
              <div class="grid-col col-4">
                <label class="field-label" for="address-label">Label Alamat</label>
                <input
                  id="address-label"
                  v-model="addressLabel"
                  type="text"
                  class="form-input"
                  placeholder="Kantor Pusat / Gudang"
                />
              </div>

              <div class="grid-col col-8">
                <label class="field-label" for="address-street">Jalan / Gedung</label>
                <input
                  id="address-street"
                  v-model="street"
                  type="text"
                  class="form-input"
                  placeholder="Jl. Sudirman Kav. 52-53"
                />
              </div>

              <div class="grid-col col-12">
                <label class="field-label" for="address-street2">Detail Tambahan (Gedung/Lantai)</label>
                <input
                  id="address-street2"
                  v-model="street2"
                  type="text"
                  class="form-input"
                  placeholder="Gedung Menara Mandiri Lantai 12"
                />
              </div>

              <div class="grid-col col-4">
                <label class="field-label" for="address-city">Kota / Kabupaten</label>
                <input
                  id="address-city"
                  v-model="city"
                  type="text"
                  class="form-input"
                  placeholder="Jakarta Selatan"
                />
              </div>

              <div class="grid-col col-4">
                <label class="field-label" for="address-province">Provinsi</label>
                <input
                  id="address-province"
                  v-model="province"
                  type="text"
                  class="form-input"
                  placeholder="DKI Jakarta"
                />
              </div>

              <div class="grid-col col-4">
                <label class="field-label" for="address-postal">Kode Pos</label>
                <input
                  id="address-postal"
                  v-model="postalCode"
                  type="text"
                  class="form-input font-mono"
                  placeholder="12190"
                  maxlength="10"
                  @keydown="onDigitsKeydown"
                  @input="postalCode = postalCode.replace(/\D/g, '')"
                />
              </div>
            </div>
          </div>

          <!-- Notes Section -->
          <div class="form-section">
            <label class="section-label" for="contact-notes">Catatan Internal</label>
            <div class="pt-2">
              <textarea
                id="contact-notes"
                v-model="notes"
                rows="2"
                class="form-textarea"
                placeholder="Catatan khusus, termin pembayaran, atau preferensi komunikasi..."
              ></textarea>
            </div>
          </div>
        </form>
      </div>

      <!-- Modal Footer -->
      <div class="modal-footer d-flex align-center justify-end ga-3 px-6 py-4">
        <button
          type="button"
          class="btn-secondary"
          :disabled="contactsStore.isSaving"
          @click="emit('update:modelValue', false)"
        >
          Batal
        </button>
        <button
          type="button"
          class="btn-primary"
          :disabled="contactsStore.isSaving"
          @click="handleSubmit"
        >
          <v-progress-circular
            v-if="contactsStore.isSaving"
            indeterminate
            size="16"
            width="2"
            class="mr-2"
          />
          <span>{{ isEditing ? 'Simpan Perubahan' : 'Simpan Kontak' }}</span>
        </button>
      </div>
    </div>
  </v-dialog>
</template>

<style scoped>
.contact-modal-card {
  background-color: #FFFFFF;
  border-radius: 8px;
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.08);
  border: 1px solid #D9E2DC;
  display: flex;
  flex-direction: column;
  max-height: 90vh;
}

.modal-header {
  border-bottom: 1px solid #E2E8F0;
  background-color: #FAFAF6;
}

.header-icon-box {
  width: 36px;
  height: 36px;
  border-radius: 6px;
  background-color: #EAF3EB;
  display: flex;
  align-items: center;
  justify-content: center;
}

.modal-title {
  font-size: 16px;
  font-weight: 700;
  color: #344C40;
  margin: 0;
  line-height: 1.2;
}

.modal-subtitle {
  font-size: 12px;
  color: #5E7A6C;
}

.modal-close-btn {
  background: transparent;
  border: none;
  width: 32px;
  height: 32px;
  border-radius: 6px;
  color: #64748B;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all 0.15s ease-in-out;
}

.modal-close-btn:hover {
  background-color: #E2E8F0;
  color: #1E293B;
}

.modal-close-btn:focus-visible {
  outline: 2px solid #79A88B;
  outline-offset: 2px;
}

.modal-body {
  overflow-y: auto;
  flex: 1;
}

.section-label {
  font-size: 13px;
  font-weight: 700;
  color: #344C40;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  display: block;
}

.type-pill-group {
  background-color: #FAFAF6;
  border: 1px solid #D9E2DC;
  border-radius: 6px;
  padding: 2px;
}

.type-pill-btn {
  background: transparent;
  border: none;
  border-radius: 4px;
  padding: 5px 12px;
  font-size: 13px;
  font-weight: 500;
  color: #5E7A6C;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  transition: all 0.15s ease-in-out;
}

.type-pill-btn.is-selected {
  background-color: #79A88B;
  color: #FFFFFF;
  font-weight: 600;
}

.type-pill-btn:focus-visible {
  outline: 2px solid #79A88B;
  outline-offset: 1px;
}

.custom-checkbox {
  display: inline-flex;
  align-items: center;
  cursor: pointer;
  user-select: none;
}

.custom-checkbox input {
  accent-color: #79A88B;
  width: 16px;
  height: 16px;
  margin-right: 6px;
}

.checkbox-text {
  font-size: 13px;
  font-weight: 500;
  color: #344C40;
}

.grid-row {
  display: flex;
  flex-wrap: wrap;
  margin: -6px;
}

.grid-col {
  padding: 6px;
  box-sizing: border-box;
}

.col-12 {
  width: 100%;
}

.col-8 {
  width: 66.666%;
}

.col-6 {
  width: 50%;
}

.col-4 {
  width: 33.333%;
}

@media (max-width: 600px) {
  .col-8,
  .col-6,
  .col-4 {
    width: 100%;
  }
}

.field-label {
  display: block;
  font-size: 12px;
  font-weight: 600;
  color: #344C40;
  margin-bottom: 4px;
}

.required {
  color: #DC2626;
}

.form-input,
.form-select,
.form-textarea {
  width: 100%;
  padding: 7px 10px;
  font-size: 13px;
  color: #344C40;
  background-color: #FFFFFF;
  border: 1px solid #D9E2DC;
  border-radius: 6px;
  box-sizing: border-box;
  transition: border-color 0.15s ease-in-out, box-shadow 0.15s ease-in-out;
}

.form-input:focus,
.form-select:focus,
.form-textarea:focus {
  outline: none;
  border-color: #79A88B;
  box-shadow: 0 0 0 2px rgba(121, 168, 139, 0.2);
}

.form-input.has-error {
  border-color: #DC2626;
}

.field-error {
  display: block;
  font-size: 11px;
  color: #DC2626;
  margin-top: 3px;
}

.field-hint {
  display: block;
  font-size: 11px;
  color: #64748B;
  margin-top: 3px;
}

.modal-footer {
  border-top: 1px solid #E2E8F0;
  background-color: #FAFAF6;
}

.btn-secondary {
  background-color: #FFFFFF;
  border: 1px solid #D9E2DC;
  border-radius: 6px;
  padding: 7px 16px;
  font-size: 13px;
  font-weight: 500;
  color: #344C40;
  cursor: pointer;
  transition: all 0.15s ease-in-out;
}

.btn-secondary:hover {
  background-color: #F1F5F9;
}

.btn-secondary:focus-visible {
  outline: 2px solid #79A88B;
  outline-offset: 2px;
}

.btn-primary {
  background-color: #79A88B;
  border: 1px solid #79A88B;
  border-radius: 6px;
  padding: 7px 18px;
  font-size: 13px;
  font-weight: 600;
  color: #FFFFFF;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  transition: background-color 0.15s ease-in-out;
}

.btn-primary:hover {
  background-color: #689278;
}

.btn-primary:disabled,
.btn-secondary:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.btn-primary:focus-visible {
  outline: 2px solid #344C40;
  outline-offset: 2px;
}

.alert-box {
  padding: 10px 14px;
  border-radius: 6px;
  font-size: 13px;
  display: flex;
  align-items: center;
}

.alert-error {
  background-color: #FEF2F2;
  border: 1px solid #FCA5A5;
  color: #991B1B;
}
</style>
