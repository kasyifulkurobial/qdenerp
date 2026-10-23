<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { ContactDetailDto } from '@nusa-erp/core-manifest';
import { useContactsStore } from '@/stores/contacts';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';
import ContactArchiveModal from './ContactArchiveModal.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import { useTabNavigation } from '@/composables/useTabNavigation';
import RecordSmartButtons, { type SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import { useContactInvoiceButtons } from '@/features/invoicing/composables/useInvoicingSmartButtons';
import { usePosOrdersButton } from '@/features/pos/composables/usePosSmartButtons';
import { useRelatedButtons } from '@/composables/useRelatedButtons';
import { projectsApi } from '@/features/projects/projects.service';

const route = useRoute();
const openTab = useTabNavigation('contacts');
const contactsStore = useContactsStore();
const authStore = useAuthStore();
const workspaceStore = useWorkspaceStore();

const contactId = computed(() => route.params.id as string);
const contact = ref<ContactDetailDto | null>(null);
const isLoading = ref(true);
const errorMessage = ref<string | null>(null);

// Modals
const isArchiveModalOpen = ref(false);
const archiveActionType = ref<'archive' | 'restore'>('archive');

// Permissions
const canUpdate = computed(() => authStore.hasPermission('contacts.update'));
const canArchive = computed(() => authStore.hasPermission('contacts.archive'));

// Customer Invoices / Vendor Bills / Payments (inert when Invoicing is not installed)
const invoicingButtons = useContactInvoiceButtons(
  computed(() => contact.value?.id),
  computed(() => (contact.value ? { isCustomer: contact.value.isCustomer, isVendor: contact.value.isVendor } : null)),
);
// POS orders of this customer (inert when POS is not installed)
const posButtons = usePosOrdersButton('contact', computed(() => contact.value?.id));
const projectButtons = useRelatedButtons('service-projects', 'projects.read', computed(() => contact.value?.id), (id) => projectsApi.forContact(id), (d, id) => [
  { id: `contact-projects-${id}`, icon: 'mdi-briefcase-outline', label: 'Proyek', count: d?.count ?? null, disabled: d?.count === 0, disabledTooltip: 'Belum ada proyek', to: { path: '/projects', query: { customerId: id } } },
]);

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
  items.push(...invoicingButtons.value);
  items.push(...posButtons.value);
  items.push(...projectButtons.value);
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
  openTab('/contacts', 'Semua Kontak', 'mdi-card-account-phone-outline', 'all');
}

function openEditModal() {
  openTab(`/contacts/${contactId.value}/edit`, `Ubah ${contact.value?.name || 'Kontak'}`, 'mdi-account-edit-outline', 'contact-edit', contactId.value);
}

function openArchiveModal(action: 'archive' | 'restore') {
  archiveActionType.value = action;
  isArchiveModalOpen.value = true;
}

function handleArchiveConfirmed() {
  loadDetail();
}

function navigateToSubContact(sub: { id: string; name: string }) {
  openTab(`/contacts/${sub.id}`, sub.name, 'mdi-account-outline', 'contact-detail', sub.id);
}

const subContactColumns: DataTableColumn[] = [
  { key: 'name', label: 'Nama' },
  { key: 'email', label: 'E-mail' },
  { key: 'phone', label: 'Ponsel', width: '170px' },
  { key: 'isActive', label: 'Status', width: '110px' },
];

const roleLabel = computed(() => {
  if (!contact.value) return '';
  const roles = [contact.value.isCustomer && 'Pelanggan', contact.value.isVendor && 'Vendor'].filter(Boolean);
  return roles.join(' dan ');
});

const websiteHref = computed(() => {
  const site = contact.value?.website;
  if (!site) return '';
  return site.startsWith('http') ? site : `https://${site}`;
});

const formatDate = (iso: string) => new Date(iso).toLocaleDateString('id-ID', { dateStyle: 'long' });
const formatDateTime = (iso: string) => new Date(iso).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <LoadingState v-if="isLoading && !contact" :rows="4" :columns="3" />
    <EmptyState
      v-else-if="errorMessage || !contact"
      icon="mdi-alert-circle-outline"
      title="Kontak tidak dapat ditampilkan"
      :description="errorMessage || 'Kontak tidak ditemukan.'"
      action-label="Kembali ke kontak"
      action-icon="mdi-arrow-left"
      @action="goBack"
    />

    <template v-else>
      <PageHeader :title="contact.name">
        <template #actions>
          <v-btn
            v-if="canUpdate && contact.isActive"
            variant="outlined"
            color="primary"
            class="text-none"
            prepend-icon="mdi-pencil-outline"
            @click="openEditModal"
          >
            Ubah
          </v-btn>
          <v-btn
            v-if="canArchive && contact.isActive"
            variant="text"
            color="error"
            class="text-none"
            prepend-icon="mdi-archive-outline"
            @click="openArchiveModal('archive')"
          >
            Arsipkan
          </v-btn>
          <v-btn
            v-if="canArchive && !contact.isActive"
            variant="outlined"
            color="primary"
            class="text-none"
            prepend-icon="mdi-restore"
            @click="openArchiveModal('restore')"
          >
            Pulihkan
          </v-btn>
        </template>
      </PageHeader>

      <div class="record-meta mb-4">
        <ErpStatusChip :status="contact.isActive ? 'active' : 'archived'" />
        <span>{{ contact.type === 'COMPANY' ? 'Perusahaan' : 'Individu' }}</span>
        <span v-if="roleLabel">{{ roleLabel }}</span>
        <span v-if="contact.parentContact">
          Bagian dari
          <router-link :to="`/contacts/${contact.parentContact.id}`" class="link">{{ contact.parentContact.name }}</router-link>
        </span>
      </div>

      <RecordSmartButtons :items="smartButtons" class="mb-4" />

      <div class="wp-card mb-6">
        <section class="wp-doc-section">
          <h2 class="wp-doc-section-title">Komunikasi</h2>
          <dl class="wp-facts">
            <div>
              <dt>E-mail</dt>
              <dd>
                <a v-if="contact.email" :href="`mailto:${contact.email}`" class="link">{{ contact.email }}</a>
                <span v-else class="empty">—</span>
              </dd>
            </div>
            <div>
              <dt>Telepon kantor</dt>
              <dd>
                <a v-if="contact.phone" :href="`tel:${contact.phone}`" class="link">{{ contact.phone }}</a>
                <span v-else class="empty">—</span>
              </dd>
            </div>
            <div>
              <dt>Ponsel</dt>
              <dd>
                <a v-if="contact.mobile" :href="`tel:${contact.mobile}`" class="link">{{ contact.mobile }}</a>
                <span v-else class="empty">—</span>
              </dd>
            </div>
            <div>
              <dt>Situs web</dt>
              <dd>
                <a v-if="contact.website" :href="websiteHref" target="_blank" rel="noopener noreferrer" class="link">
                  {{ contact.website }}<v-icon icon="mdi-open-in-new" size="13" class="ml-1" aria-hidden="true" />
                </a>
                <span v-else class="empty">—</span>
              </dd>
            </div>
          </dl>
        </section>

        <section class="wp-doc-section">
          <h2 class="wp-doc-section-title">Alamat</h2>
          <p v-if="!contact.addresses || contact.addresses.length === 0" class="wp-hint">Belum ada alamat untuk kontak ini.</p>
          <dl v-else class="wp-facts">
            <div v-for="addr in contact.addresses" :key="addr.id">
              <dt>{{ addr.label }}<span v-if="addr.isPrimary"> · utama</span></dt>
              <dd class="address">
                <span>{{ addr.street }}</span>
                <span v-if="addr.street2">{{ addr.street2 }}</span>
                <span>
                  {{ addr.city }}<template v-if="addr.province">, {{ addr.province }}</template><template v-if="addr.postalCode"> {{ addr.postalCode }}</template>
                  <template v-if="addr.countryCode"> ({{ addr.countryCode }})</template>
                </span>
              </dd>
            </div>
          </dl>
        </section>

        <section class="wp-doc-section">
          <h2 class="wp-doc-section-title">Catatan internal</h2>
          <p v-if="contact.notes" class="notes">{{ contact.notes }}</p>
          <p v-else class="wp-hint">Tidak ada catatan.</p>
        </section>
      </div>

      <template v-if="contact.type === 'COMPANY'">
        <h2 class="wp-section-title">Narahubung</h2>
        <DataTable
          :columns="subContactColumns"
          :rows="contact.subContacts ?? []"
          hide-pagination
          class="mb-6"
          empty-icon="mdi-account-multiple-outline"
          empty-title="Belum ada narahubung"
          empty-description="Kontak individu yang memilih perusahaan ini sebagai perusahaan induk muncul di sini."
          @row-click="navigateToSubContact"
        >
          <template #cell:name="{ item }"><span class="wp-strong">{{ item.name }}</span></template>
          <template #cell:email="{ item }">{{ item.email || '—' }}</template>
          <template #cell:phone="{ item }"><span class="wp-num">{{ item.mobile || item.phone || '—' }}</span></template>
          <template #cell:isActive="{ item }">
            <ErpStatusChip :status="item.isActive ? 'active' : 'archived'" />
          </template>
        </DataTable>
      </template>

      <dl class="audit">
        <div><dt>Terdaftar sejak</dt><dd>{{ formatDate(contact.createdAt) }}</dd></div>
        <div><dt>Terakhir diperbarui</dt><dd>{{ formatDateTime(contact.updatedAt) }}</dd></div>
        <div><dt>ID kontak</dt><dd class="id">{{ contact.id }}</dd></div>
      </dl>
    </template>

    <ContactArchiveModal v-model="isArchiveModalOpen" :contact="contact" :action="archiveActionType" @confirmed="handleArchiveConfirmed" />
  </div>
</template>

<style scoped>
.record-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 16px;
  margin-top: -8px;
  font-size: var(--erp-fs-label);
  color: var(--erp-text-secondary);
}

.empty {
  color: var(--erp-text-muted);
}

.link:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
  border-radius: 2px;
}

.address {
  display: flex;
  flex-direction: column;
  font-weight: 400;
}

.notes {
  margin: 0;
  font-size: var(--erp-fs-body);
  line-height: 1.6;
  color: var(--erp-text-primary);
  white-space: pre-line;
}

.audit {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 32px;
  margin: 0;
  font-size: var(--erp-fs-meta);
  color: var(--erp-text-secondary);
}

.audit dd {
  margin: 2px 0 0;
  color: var(--erp-text-primary);
}

.audit .id {
  word-break: break-all;
}
</style>
