<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import type { ContactDetailDto } from '@nusa-erp/core-manifest';
import { useContactsStore } from '@/stores/contacts';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';
import ContactFormModal from './ContactFormModal.vue';
import ContactArchiveModal from './ContactArchiveModal.vue';
import RecordSmartButtons, { type SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';

const route = useRoute();
const router = useRouter();
const contactsStore = useContactsStore();
const authStore = useAuthStore();
const workspaceStore = useWorkspaceStore();

const contactId = computed(() => route.params.id as string);
const contact = ref<ContactDetailDto | null>(null);
const isLoading = ref(true);
const errorMessage = ref<string | null>(null);

// Modals
const isEditModalOpen = ref(false);
const isArchiveModalOpen = ref(false);
const archiveActionType = ref<'archive' | 'restore'>('archive');

// Permissions
const canUpdate = computed(() => authStore.hasPermission('contacts.update'));
const canArchive = computed(() => authStore.hasPermission('contacts.archive'));

const smartButtons = computed<SmartButtonItem[]>(() => {
  if (!contact.value) return [];
  const items: SmartButtonItem[] = [];
  if (contact.value.isCustomer) {
    items.push({
      id: 'sales-orders',
      label: 'Sales Orders',
      icon: 'mdi-clipboard-list-outline',
      targetPath: `/sales/orders?customerId=${contact.value.id}`,
    });
  }
  if (contact.value.isVendor) {
    items.push({
      id: 'purchase-orders',
      label: 'Purchase Orders',
      icon: 'mdi-truck-outline',
      targetPath: `/purchase/orders?vendorId=${contact.value.id}`,
    });
  }
  items.push({
    id: 'opportunities',
    label: 'CRM Peluang',
    icon: 'mdi-handshake-outline',
    targetPath: `/crm/opportunities`,
  });
  return items;
});

async function loadDetail() {
  if (!contactId.value) return;
  isLoading.value = true;
  errorMessage.value = null;

  const data = await contactsStore.fetchContactDetail(contactId.value);
  if (data) {
    contact.value = data;
    // Update workspace tab title with real contact name
    workspaceStore.openTab({
      moduleId: 'contacts',
      viewId: 'contact-detail',
      recordId: data.id,
      title: data.name,
      icon: data.type === 'PERSON' ? 'mdi-account-outline' : 'mdi-domain',
      path: `/contacts/${data.id}`,
      closable: true,
    });
  } else {
    errorMessage.value = contactsStore.error || 'Kontak tidak ditemukan atau Anda tidak memiliki akses.';
  }
  isLoading.value = false;
}

watch(contactId, () => {
  loadDetail();
});

onMounted(() => {
  loadDetail();
});

function goBack() {
  router.push('/contacts');
}

function openEditModal() {
  workspaceStore.openTab({
    moduleId: 'contacts',
    viewId: 'contact-edit',
    recordId: contactId.value,
    title: `Edit: ${contact.value?.name || 'Kontak'}`,
    icon: 'mdi-account-edit-outline',
    path: `/contacts/${contactId.value}/edit`,
    closable: true,
  });
  router.push(`/contacts/${contactId.value}/edit`);
}

function openArchiveModal(action: 'archive' | 'restore') {
  archiveActionType.value = action;
  isArchiveModalOpen.value = true;
}

function handleSaved(updated: ContactDetailDto) {
  contact.value = updated;
}

function handleArchiveConfirmed() {
  loadDetail();
}

function navigateToSubContact(subId: string) {
  router.push(`/contacts/${subId}`);
}
</script>

<template>
  <div class="contact-detail-container w-100">
    <!-- Header Navigation & Action Bar -->
    <header class="detail-header px-4 px-md-6 py-4">
      <div class="d-flex align-center justify-space-between flex-wrap ga-3">
        <!-- Back & Title -->
        <div class="d-flex align-center ga-3">
          <button
            type="button"
            class="back-btn"
            aria-label="Kembali ke Buku Kontak"
            @click="goBack"
          >
            <v-icon icon="mdi-arrow-left" size="18" />
          </button>

          <div v-if="contact">
            <div class="d-flex align-center flex-wrap ga-2">
              <h1 class="contact-title">{{ contact.name }}</h1>
              <!-- Type Badge -->
              <span
                class="type-badge"
                :class="contact.type === 'COMPANY' ? 'badge-company' : 'badge-person'"
              >
                {{ contact.type === 'COMPANY' ? 'Perusahaan' : 'Individu' }}
              </span>
              <!-- Status Pill -->
              <span
                class="status-pill"
                :class="contact.isActive ? 'status-active' : 'status-archived'"
              >
                {{ contact.isActive ? 'Aktif' : 'Arsip' }}
              </span>
            </div>

            <!-- Classification Tags -->
            <div class="d-flex align-center ga-2 mt-1">
              <span v-if="contact.isCustomer" class="class-chip chip-customer">
                Pelanggan
              </span>
              <span v-if="contact.isVendor" class="class-chip chip-vendor">
                Vendor
              </span>
              <span v-if="contact.parentContact" class="parent-reference">
                Induk:
                <router-link :to="`/contacts/${contact.parentContact.id}`" class="link-parent">
                  {{ contact.parentContact.name }}
                </router-link>
              </span>
            </div>
          </div>
        </div>

        <!-- Action Buttons -->
        <div v-if="contact" class="d-flex align-center ga-2">
          <button
            v-if="canUpdate && contact.isActive"
            type="button"
            class="btn-secondary d-flex align-center ga-1"
            @click="openEditModal"
          >
            <v-icon icon="mdi-pencil-outline" size="16" />
            <span>Ubah</span>
          </button>
          <button
            v-if="canArchive"
            type="button"
            :class="contact.isActive ? 'btn-danger-outline' : 'btn-success-outline'"
            class="d-flex align-center ga-1"
            @click="openArchiveModal(contact.isActive ? 'archive' : 'restore')"
          >
            <v-icon
              :icon="contact.isActive ? 'mdi-archive-outline' : 'mdi-restore'"
              size="16"
            />
            <span>{{ contact.isActive ? 'Arsipkan' : 'Pulihkan' }}</span>
          </button>
        </div>
      </div>
    </header>

    <!-- Main Content Area -->
    <main class="detail-body px-4 px-md-6 pb-6">
      <!-- Loading State -->
      <div v-if="isLoading" class="loading-state py-16 text-center">
        <v-progress-circular indeterminate color="#79A88B" size="32" width="3" />
        <p class="loading-text mt-3">Memuat detail kontak...</p>
      </div>

      <!-- Error State -->
      <div v-else-if="errorMessage || !contact" class="error-state py-12 text-center">
        <v-icon icon="mdi-alert-circle-outline" size="40" color="#DC2626" class="mb-2" />
        <h3 class="error-title">Tidak dapat menampilkan kontak</h3>
        <p class="error-desc">{{ errorMessage }}</p>
        <button type="button" class="btn-primary mt-2" @click="goBack">
          Kembali ke Buku Kontak
        </button>
      </div>

      <!-- Detail Content -->
      <div v-else>
        <!-- Smart Buttons Row -->
        <RecordSmartButtons :items="smartButtons" class="mb-4" />

        <div class="detail-grid">
        <!-- Left Column: Primary Details & Addresses & Sub-contacts -->
        <div class="main-column">
          <!-- Contact Communication Methods Card -->
          <section class="info-card mb-4">
            <h2 class="card-title mb-3">Informasi Komunikasi</h2>
            <div class="info-grid">
              <div class="info-item">
                <span class="info-label">Email</span>
                <span v-if="contact.email" class="info-value">
                  <a :href="`mailto:${contact.email}`" class="link-action font-mono">
                    {{ contact.email }}
                  </a>
                </span>
                <span v-else class="text-muted">—</span>
              </div>

              <div class="info-item">
                <span class="info-label">Telepon Kantor</span>
                <span v-if="contact.phone" class="info-value font-mono">
                  <a :href="`tel:${contact.phone}`" class="link-action">
                    {{ contact.phone }}
                  </a>
                </span>
                <span v-else class="text-muted">—</span>
              </div>

              <div class="info-item">
                <span class="info-label">Nomor Ponsel (WhatsApp/Seluler)</span>
                <span v-if="contact.mobile" class="info-value font-mono">
                  <a :href="`tel:${contact.mobile}`" class="link-action">
                    {{ contact.mobile }}
                  </a>
                </span>
                <span v-else class="text-muted">—</span>
              </div>

              <div class="info-item">
                <span class="info-label">Website Perusahaan</span>
                <span v-if="contact.website" class="info-value">
                  <a
                    :href="contact.website.startsWith('http') ? contact.website : `https://${contact.website}`"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="link-action d-inline-flex align-center ga-1"
                  >
                    <span>{{ contact.website }}</span>
                    <v-icon icon="mdi-open-in-new" size="13" />
                  </a>
                </span>
                <span v-else class="text-muted">—</span>
              </div>
            </div>
          </section>

          <!-- Addresses Card -->
          <section class="info-card mb-4">
            <div class="d-flex align-center justify-space-between mb-3">
              <h2 class="card-title mb-0">Buku Alamat</h2>
              <span class="address-count">
                {{ contact.addresses?.length || 0 }} Alamat
              </span>
            </div>

            <div v-if="!contact.addresses || contact.addresses.length === 0" class="empty-address text-muted py-3">
              Belum ada alamat yang didaftarkan untuk kontak ini.
            </div>

            <div v-else class="address-list">
              <div
                v-for="addr in contact.addresses"
                :key="addr.id"
                class="address-item p-3"
              >
                <div class="d-flex align-center ga-2 mb-1">
                  <span class="address-label">{{ addr.label }}</span>
                  <span v-if="addr.isPrimary" class="primary-pill">Utama</span>
                </div>
                <div class="address-street">{{ addr.street }}</div>
                <div v-if="addr.street2" class="address-street2">{{ addr.street2 }}</div>
                <div class="address-location">
                  {{ addr.city }}<span v-if="addr.province">, {{ addr.province }}</span>
                  <span v-if="addr.postalCode"> {{ addr.postalCode }}</span>
                  <span class="country-code font-mono"> ({{ addr.countryCode }})</span>
                </div>
              </div>
            </div>
          </section>

          <!-- Sub-contacts / Contact Persons (If Company) -->
          <section v-if="contact.type === 'COMPANY'" class="info-card mb-4">
            <div class="d-flex align-center justify-space-between mb-3">
              <h2 class="card-title mb-0">Narahubung / Kontak Terkait</h2>
              <span class="address-count">
                {{ contact.subContacts?.length || 0 }} Kontak Person
              </span>
            </div>

            <div
              v-if="!contact.subContacts || contact.subContacts.length === 0"
              class="empty-address text-muted py-3"
            >
              Belum ada personil atau perwakilan yang ditautkan ke perusahaan ini.
            </div>

            <div v-else class="subcontact-table-wrapper">
              <table class="subcontact-table">
                <thead>
                  <tr>
                    <th>Nama Narahubung</th>
                    <th>Email</th>
                    <th>Ponsel</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="sub in contact.subContacts"
                    :key="sub.id"
                    class="subcontact-row"
                    @click="navigateToSubContact(sub.id)"
                  >
                    <td>
                      <div class="d-flex align-center ga-2">
                        <v-icon icon="mdi-account-outline" size="16" color="#5E7A6C" />
                        <span class="subcontact-name font-weight-bold">{{ sub.name }}</span>
                      </div>
                    </td>
                    <td>
                      <span v-if="sub.email" class="font-mono text-secondary">{{ sub.email }}</span>
                      <span v-else class="text-muted">—</span>
                    </td>
                    <td>
                      <span v-if="sub.mobile || sub.phone" class="font-mono text-secondary">
                        {{ sub.mobile || sub.phone }}
                      </span>
                      <span v-else class="text-muted">—</span>
                    </td>
                    <td>
                      <span
                        class="status-pill"
                        :class="sub.isActive ? 'status-active' : 'status-archived'"
                      >
                        {{ sub.isActive ? 'Aktif' : 'Arsip' }}
                      </span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <!-- Internal Notes Card -->
          <section class="info-card">
            <h2 class="card-title mb-2">Catatan Internal</h2>
            <div v-if="contact.notes" class="notes-content">
              {{ contact.notes }}
            </div>
            <div v-else class="text-muted py-2">
              Tidak ada catatan internal tambahan untuk kontak ini.
            </div>
          </section>
        </div>

        <!-- Right Column: Meta & Audit Sidebar -->
        <aside class="sidebar-column">
          <section class="info-card mb-4">
            <h2 class="card-title mb-3">Informasi Sistem</h2>
            <div class="meta-list">
              <div class="meta-item">
                <span class="meta-label">ID Kontak</span>
                <span class="meta-value font-mono">{{ contact.id }}</span>
              </div>

              <div class="meta-item">
                <span class="meta-label">ID Perusahaan ERP</span>
                <span class="meta-value font-mono">{{ contact.companyId }}</span>
              </div>

              <div class="meta-item">
                <span class="meta-label">Terdaftar Sejak</span>
                <span class="meta-value">
                  {{ new Date(contact.createdAt).toLocaleDateString('id-ID', { dateStyle: 'long' }) }}
                </span>
              </div>

              <div class="meta-item">
                <span class="meta-label">Terakhir Diperbarui</span>
                <span class="meta-value">
                  {{ new Date(contact.updatedAt).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) }}
                </span>
              </div>
            </div>
          </section>

          <section class="info-card">
            <h2 class="card-title mb-2">Pedoman Relasi Bisnis</h2>
            <p class="guide-text">
              Data kontak ini berfungsi sebagai master partner tunggal di seluruh platform ERP Nusa. Seluruh modul mendatang (Penjualan, Pembelian, CRM, dan Akuntansi) merujuk ke record identitas yang sama.
            </p>
          </section>
        </aside>
      </div>
    </div>
  </main>

    <!-- Modals -->
    <ContactFormModal
      v-model="isEditModalOpen"
      :contact="contact"
      @saved="handleSaved"
    />

    <ContactArchiveModal
      v-model="isArchiveModalOpen"
      :contact="contact"
      :action="archiveActionType"
      @confirmed="handleArchiveConfirmed"
    />
  </div>
</template>

<style scoped>
.contact-detail-container {
  background-color: #FAFAF6;
  min-height: 100%;
}

.detail-header {
  background-color: #FAFAF6;
  border-bottom: 1px solid #E2E8F0;
}

.back-btn {
  background-color: #FFFFFF;
  border: 1px solid #D9E2DC;
  border-radius: 6px;
  width: 32px;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #344C40;
  cursor: pointer;
  transition: all 0.15s ease-in-out;
}

.back-btn:hover {
  background-color: #F1F5F9;
}

.back-btn:focus-visible {
  outline: 2px solid #79A88B;
  outline-offset: 2px;
}

.contact-title {
  font-size: 20px;
  font-weight: 700;
  color: #344C40;
  margin: 0;
  line-height: 1.2;
}

.type-badge {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 7px;
  border-radius: 4px;
}

.badge-company {
  background-color: #EAF3EB;
  color: #344C40;
  border: 1px solid #D9E2DC;
}

.badge-person {
  background-color: #F8FAFC;
  color: #475569;
  border: 1px solid #E2E8F0;
}

.status-pill {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 10px;
}

.status-active {
  background-color: #DCFCE7;
  color: #15803D;
}

.status-archived {
  background-color: #F1F5F9;
  color: #64748B;
}

.class-chip {
  font-size: 11px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 4px;
}

.chip-customer {
  background-color: #E0F2FE;
  color: #0369A1;
}

.chip-vendor {
  background-color: #FEF3C7;
  color: #B45309;
}

.parent-reference {
  font-size: 12px;
  color: #64748B;
}

.link-parent {
  color: #79A88B;
  font-weight: 600;
  text-decoration: none;
}

.link-parent:hover {
  text-decoration: underline;
}

.btn-secondary {
  background-color: #FFFFFF;
  border: 1px solid #D9E2DC;
  border-radius: 6px;
  padding: 7px 14px;
  font-size: 13px;
  font-weight: 600;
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

.btn-danger-outline {
  background-color: #FFFFFF;
  border: 1px solid #FCA5A5;
  border-radius: 6px;
  padding: 7px 14px;
  font-size: 13px;
  font-weight: 600;
  color: #DC2626;
  cursor: pointer;
  transition: all 0.15s ease-in-out;
}

.btn-danger-outline:hover {
  background-color: #FEF2F2;
}

.btn-danger-outline:focus-visible {
  outline: 2px solid #DC2626;
  outline-offset: 2px;
}

.btn-success-outline {
  background-color: #FFFFFF;
  border: 1px solid #86EFAC;
  border-radius: 6px;
  padding: 7px 14px;
  font-size: 13px;
  font-weight: 600;
  color: #15803D;
  cursor: pointer;
  transition: all 0.15s ease-in-out;
}

.btn-success-outline:hover {
  background-color: #F0FDF4;
}

.btn-primary {
  background-color: #79A88B;
  border: 1px solid #79A88B;
  border-radius: 6px;
  padding: 8px 16px;
  font-size: 13px;
  font-weight: 600;
  color: #FFFFFF;
  cursor: pointer;
}

.detail-body {
  padding-top: 20px;
}

.detail-grid {
  display: flex;
  gap: 20px;
}

.main-column {
  flex: 1;
  min-width: 0;
}

.sidebar-column {
  width: 320px;
  flex-shrink: 0;
}

@media (max-width: 900px) {
  .detail-grid {
    flex-direction: column;
  }
  .sidebar-column {
    width: 100%;
  }
}

.info-card {
  background-color: #FFFFFF;
  border: 1px solid #D9E2DC;
  border-radius: 8px;
  padding: 18px 20px;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.04);
}

.card-title {
  font-size: 14px;
  font-weight: 700;
  color: #344C40;
  letter-spacing: -0.01em;
}

.info-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 16px;
}

.info-item {
  display: flex;
  flex-direction: column;
}

.info-label {
  font-size: 12px;
  font-weight: 600;
  color: #64748B;
  margin-bottom: 2px;
}

.info-value {
  font-size: 13px;
  color: #344C40;
  font-weight: 500;
}

.link-action {
  color: #79A88B;
  text-decoration: none;
  font-weight: 500;
}

.link-action:hover {
  text-decoration: underline;
}

.font-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}

.text-muted {
  color: #94A3B8;
  font-size: 13px;
}

.text-secondary {
  color: #475569;
}

.address-count {
  font-size: 12px;
  font-weight: 600;
  background-color: #FAFAF6;
  color: #5E7A6C;
  padding: 2px 8px;
  border-radius: 10px;
  border: 1px solid #E2E8F0;
}

.address-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.address-item {
  border: 1px solid #E2E8F0;
  border-radius: 6px;
  background-color: #FAFAF6;
}

.address-label {
  font-size: 13px;
  font-weight: 700;
  color: #344C40;
}

.primary-pill {
  font-size: 10px;
  font-weight: 700;
  background-color: #EAF3EB;
  color: #344C40;
  padding: 1px 6px;
  border-radius: 4px;
  border: 1px solid #D9E2DC;
}

.address-street {
  font-size: 13px;
  color: #344C40;
}

.address-street2 {
  font-size: 12px;
  color: #64748B;
}

.address-location {
  font-size: 12px;
  color: #475569;
  margin-top: 2px;
}

.subcontact-table-wrapper {
  overflow-x: auto;
  border: 1px solid #E2E8F0;
  border-radius: 6px;
}

.subcontact-table {
  width: 100%;
  border-collapse: collapse;
}

.subcontact-table th {
  background-color: #FAFAF6;
  font-size: 11px;
  font-weight: 700;
  color: #64748B;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  padding: 8px 12px;
  border-bottom: 1px solid #E2E8F0;
  text-align: left;
}

.subcontact-table td {
  padding: 8px 12px;
  font-size: 12px;
  border-bottom: 1px solid #F1F5F9;
  vertical-align: middle;
}

.subcontact-row {
  cursor: pointer;
  transition: background-color 0.1s ease-in-out;
}

.subcontact-row:hover {
  background-color: #F8FAF9;
}

.notes-content {
  font-size: 13px;
  line-height: 1.6;
  color: #344C40;
  background-color: #FAFAF6;
  border: 1px solid #E2E8F0;
  border-radius: 6px;
  padding: 10px 14px;
  white-space: pre-line;
}

.meta-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.meta-item {
  display: flex;
  flex-direction: column;
}

.meta-label {
  font-size: 11px;
  font-weight: 600;
  color: #64748B;
}

.meta-value {
  font-size: 12px;
  color: #344C40;
  word-break: break-all;
}

.guide-text {
  font-size: 12px;
  line-height: 1.5;
  color: #5E7A6C;
  margin: 0;
}

.loading-text {
  font-size: 13px;
  color: #5E7A6C;
}

.error-title {
  font-size: 16px;
  font-weight: 700;
  color: #344C40;
  margin: 0;
}

.error-desc {
  font-size: 13px;
  color: #64748B;
  margin: 4px 0 12px;
}
</style>
