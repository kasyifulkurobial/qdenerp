<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute } from 'vue-router';
import { TAX_ID_TYPE_LABELS, type ContactDetailDto } from '@nusa-erp/core-manifest';
import { useContactsStore } from '@/stores/contacts';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';
import ContactArchiveModal from './ContactArchiveModal.vue';
import ContactMergeModal from './ContactMergeModal.vue';
import RecordHeader, { type RecordAction } from '@/components/common/RecordHeader.vue';
import DataTable, { type DataTableColumn } from '@/components/common/DataTable.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';
import { useTabNavigation } from '@/composables/useTabNavigation';
import type { SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import { useContactInvoiceButtons } from '@/features/invoicing/composables/useInvoicingSmartButtons';
import { usePosOrdersButton } from '@/features/pos/composables/usePosSmartButtons';
import { useRelatedButtons } from '@/composables/useRelatedButtons';
import { projectsApi } from '@/features/projects/projects.service';
import { salesApiService } from '@/features/sales/api/sales.service';
import { purchaseApiService } from '@/features/purchase/api/purchase.service';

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
const isMergeModalOpen = ref(false);
const mergeNotice = ref<string | null>(null);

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
const openProjects = useTabNavigation('service-projects');
const projectButtons = useRelatedButtons('service-projects', 'projects.read', computed(() => contact.value?.id), (id) => projectsApi.forContact(id), (d, id) => [
  {
    id: `contact-projects-${id}`,
    icon: 'mdi-briefcase-outline',
    label: 'Projects',
    count: d?.count ?? null,
    onClick: () => openProjects(`/projects?customerId=${id}`, 'Projects', 'mdi-briefcase-outline', 'projects', `customerId=${id}`),
  },
]);

// Quotations and sales orders of a customer: one document opens its form, several the list filtered to this contact
const openSales = useTabNavigation('sales');
const salesButtons = useRelatedButtons(
  'sales',
  'sales.read',
  computed(() => (contact.value?.isCustomer ? contact.value.id : undefined)),
  async (id) => {
    const [quotations, orders] = await Promise.all([
      salesApiService.getQuotations({ customerId: id, limit: 1 }),
      salesApiService.getOrders({ customerId: id, status: 'CONFIRMED', limit: 1 }),
    ]);
    return { quotations, orders };
  },
  (d, id) =>
    (['quotations', 'orders'] as const).map((kind) => {
      const res = d?.[kind];
      const title = kind === 'quotations' ? 'Quotations' : 'Sales Orders';
      return {
        id: `contact-${kind}-${id}`,
        icon: kind === 'quotations' ? 'mdi-file-document-edit-outline' : 'mdi-clipboard-list-outline',
        label: title,
        count: res ? res.meta.total : null,
        onClick: () => {
          const one = res?.meta.total === 1 ? res.data[0] : undefined;
          if (one) return openSales(`/sales/orders/${one.id}`, one.documentNumber, 'mdi-file-document-outline', 'order-detail', one.id);
          openSales(`/sales/${kind}?customerId=${id}`, title, 'mdi-file-document-outline', kind, `customerId=${id}`);
        },
      };
    }),
);

// Requests for quotation and purchase orders of a vendor
const openPurchase = useTabNavigation('purchase');
const purchaseButtons = useRelatedButtons(
  'purchase',
  'purchase.read',
  computed(() => (contact.value?.isVendor ? contact.value.id : undefined)),
  async (id) => {
    const [rfqs, orders] = await Promise.all([
      purchaseApiService.getOrders({ vendorId: id, isRfq: true, limit: 1 }),
      purchaseApiService.getOrders({ vendorId: id, status: 'CONFIRMED', limit: 1 }),
    ]);
    return { rfqs, orders };
  },
  (d, id) =>
    (['rfqs', 'orders'] as const).map((kind) => {
      const res = d?.[kind];
      const title = kind === 'rfqs' ? 'Requests for Quotation' : 'Purchase Orders';
      return {
        id: `contact-po-${kind}-${id}`,
        icon: kind === 'rfqs' ? 'mdi-file-document-edit-outline' : 'mdi-truck-outline',
        label: kind === 'rfqs' ? 'RFQs' : 'Purchase Orders',
        count: res ? res.total : null,
        onClick: () => {
          const one = res?.total === 1 ? res.items[0] : undefined;
          if (one) return openPurchase(`/purchase/orders/${one.id}`, one.documentNumber, 'mdi-truck-outline', 'order-detail', one.id);
          openPurchase(`/purchase/${kind}?vendorId=${id}`, title, 'mdi-clipboard-check-outline', kind, `vendorId=${id}`);
        },
      };
    }),
);

const smartButtons = computed<SmartButtonItem[]>(() => {
  if (!contact.value) return [];
  return [...salesButtons.value, ...purchaseButtons.value, ...invoicingButtons.value, ...posButtons.value, ...projectButtons.value];
});

const ACTIVE_TONE = { label: 'Active', color: 'var(--erp-status-success)', bg: 'var(--erp-status-success-bg)' };
const ARCHIVED_TONE = { label: 'Archived', color: 'var(--erp-text-secondary)', bg: 'var(--erp-disabled-bg)' };

const actions = computed<RecordAction[]>(() => {
  const c = contact.value;
  if (!c) return [];
  const list: RecordAction[] = [];
  if (canUpdate.value && c.isActive) list.push({ id: 'edit', label: 'Edit', icon: 'mdi-pencil-outline', onClick: openEditModal });
  if (canUpdate.value && canArchive.value && c.isActive) list.push({ id: 'merge', label: 'Merge duplicates', icon: 'mdi-call-merge', onClick: () => (isMergeModalOpen.value = true) });
  if (canArchive.value && c.isActive) list.push({ id: 'archive', label: 'Archive', icon: 'mdi-archive-outline', danger: true, onClick: () => openArchiveModal('archive') });
  if (canArchive.value && !c.isActive) list.push({ id: 'restore', label: 'Restore', icon: 'mdi-restore', onClick: () => openArchiveModal('restore') });
  return list;
});

async function loadDetail() {
  if (!contactId.value) return;
  isLoading.value = true;
  errorMessage.value = null;

  const data = await contactsStore.fetchContactDetail(contactId.value);
  if (data) {
    contact.value = data;
    // The loaded record names its tab (also when this page was reached inside another tab)
    workspaceStore.updateTabTitle(`contacts:contact-detail:${data.id}`, data.name);
  } else {
    errorMessage.value = contactsStore.error || 'The contact was not found or you do not have access to it.';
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
  openTab('/contacts', 'Contacts', 'mdi-card-account-phone-outline', 'all');
}

function openEditModal() {
  openTab(`/contacts/${contactId.value}/edit`, `Edit ${contact.value?.name || 'contact'}`, 'mdi-account-edit-outline', 'contact-edit', contactId.value);
}

function openArchiveModal(action: 'archive' | 'restore') {
  archiveActionType.value = action;
  isArchiveModalOpen.value = true;
}

function handleArchiveConfirmed() {
  loadDetail();
}

function handleMerged(result: { mergedContacts: number; moved: Record<string, number> }) {
  const moved = Object.entries(result.moved).map(([what, n]) => `${n} ${what}`);
  mergeNotice.value = `${result.mergedContacts} contact(s) merged and archived${moved.length ? `; moved here: ${moved.join(', ')}` : ''}.`;
  loadDetail();
}

function navigateToSubContact(sub: { id: string; name: string }) {
  openTab(`/contacts/${sub.id}`, sub.name, 'mdi-account-outline', 'contact-detail', sub.id);
}

const subContactColumns: DataTableColumn[] = [
  { key: 'name', label: 'Name' },
  { key: 'email', label: 'Email' },
  { key: 'phone', label: 'Mobile', width: '170px' },
  { key: 'isActive', label: 'Status', width: '110px' },
];

const roleLabel = computed(() => {
  if (!contact.value) return '';
  const roles = [contact.value.isCustomer && 'Customer', contact.value.isVendor && 'Vendor'].filter(Boolean);
  return roles.join(' and ');
});

const websiteHref = computed(() => {
  const site = contact.value?.website;
  if (!site) return '';
  return site.startsWith('http') ? site : `https://${site}`;
});

const formatDate = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { dateStyle: 'long' });
const formatDateTime = (iso: string) => new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
const formatIdr = (v: string | number | undefined) => {
  const n = Number(v ?? 0);
  if (!Number.isFinite(n) || n <= 0) return 'No credit limit';
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(n);
};
</script>

<template>
  <div class="wp-page pa-4 pa-md-6">
    <LoadingState v-if="isLoading && !contact" :rows="4" :columns="3" />
    <EmptyState
      v-else-if="errorMessage || !contact"
      icon="mdi-alert-circle-outline"
      title="The contact could not be displayed"
      :description="errorMessage || 'The contact was not found.'"
      action-label="Back to contacts"
      action-icon="mdi-arrow-left"
      @action="goBack"
    />

    <template v-else>
      <RecordHeader
        :title="contact.name"
        :subtitle="[contact.type === 'COMPANY' ? 'Company' : 'Individual', roleLabel].filter(Boolean).join(' · ')"
        :status="contact.isActive ? ACTIVE_TONE : ARCHIVED_TONE"
        :actions="actions"
        :smart-buttons="smartButtons"
      />

      <v-alert v-if="mergeNotice" type="success" variant="tonal" density="compact" class="mb-4" closable @click:close="mergeNotice = null">{{ mergeNotice }}</v-alert>

      <p v-if="contact.parentContact" class="record-meta mb-4">
        Part of
        <button type="button" class="link link-btn" @click="navigateToSubContact(contact.parentContact)">{{ contact.parentContact.name }}</button>
      </p>

      <div class="wp-card mb-6">
        <section class="wp-doc-section">
          <h2 class="wp-doc-section-title">Communication</h2>
          <dl class="wp-facts">
            <div>
              <dt>Email</dt>
              <dd>
                <a v-if="contact.email" :href="`mailto:${contact.email}`" class="link">{{ contact.email }}</a>
                <span v-else class="empty">—</span>
              </dd>
            </div>
            <div>
              <dt>Office phone</dt>
              <dd>
                <a v-if="contact.phone" :href="`tel:${contact.phone}`" class="link">{{ contact.phone }}</a>
                <span v-else class="empty">—</span>
              </dd>
            </div>
            <div>
              <dt>Mobile</dt>
              <dd>
                <a v-if="contact.mobile" :href="`tel:${contact.mobile}`" class="link">{{ contact.mobile }}</a>
                <span v-else class="empty">—</span>
              </dd>
            </div>
            <div>
              <dt>Website</dt>
              <dd>
                <a v-if="contact.website" :href="websiteHref" target="_blank" rel="noopener noreferrer" class="link">
                  {{ contact.website }}<v-icon icon="mdi-open-in-new" size="13" class="ml-1" aria-hidden="true" />
                </a>
                <span v-else class="empty">—</span>
              </dd>
            </div>
          </dl>
        </section>

        <section v-if="contact.tags?.length" class="wp-doc-section">
          <h2 class="wp-doc-section-title">Tags</h2>
          <div>
            <v-chip v-for="t in contact.tags" :key="t.id" size="small" variant="tonal" class="mr-1" :style="t.colorHex ? { color: t.colorHex } : undefined">{{ t.name }}</v-chip>
          </div>
        </section>

        <section class="wp-doc-section">
          <h2 class="wp-doc-section-title">Tax identity</h2>
          <p v-if="!contact.taxIdNumber" class="wp-hint">No tax identity yet. It is required for Faktur Pajak to PKP customers.</p>
          <dl v-else class="wp-facts">
            <div><dt>{{ TAX_ID_TYPE_LABELS[contact.taxIdType!] }}</dt><dd class="wp-num">{{ contact.taxIdNumber }}</dd></div>
            <div><dt>NITKU</dt><dd class="wp-num">{{ contact.nitku || '—' }}</dd></div>
            <div><dt>PKP status</dt><dd>{{ contact.isPkp ? 'Taxable entrepreneur (PKP)' : 'Not PKP' }}</dd></div>
          </dl>
        </section>

        <section class="wp-doc-section">
          <h2 class="wp-doc-section-title">Addresses</h2>
          <p v-if="!contact.addresses || contact.addresses.length === 0" class="wp-hint">This contact has no addresses yet.</p>
          <dl v-else class="wp-facts">
            <div v-for="addr in contact.addresses" :key="addr.id">
              <dt>{{ addr.label }}<span v-if="addr.isPrimary"> · primary</span><span v-else-if="addr.type === 'INVOICE'"> · invoice address</span><span v-else-if="addr.type === 'DELIVERY'"> · delivery address</span></dt>
              <dd class="address">
                <span>{{ addr.street }}</span>
                <span v-if="addr.street2">{{ addr.street2 }}</span>
                <span>
                  {{ [addr.city, [addr.province, addr.postalCode].filter(Boolean).join(' ')].filter(Boolean).join(', ') }}<template v-if="addr.countryCode"> ({{ addr.countryCode }})</template>
                </span>
              </dd>
            </div>
          </dl>
        </section>

        <section class="wp-doc-section">
          <h2 class="wp-doc-section-title">Credit limit &amp; bank accounts</h2>
          <dl class="wp-facts">
            <div v-if="contact.isCustomer">
              <dt>Customer credit limit</dt>
              <dd class="wp-num">{{ formatIdr(contact.creditLimit) }}</dd>
            </div>
            <div v-for="bank in contact.bankAccounts ?? []" :key="bank.id || bank.accountNumber">
              <dt>{{ bank.bankName }}<span v-if="bank.isPrimary"> · primary</span></dt>
              <dd>
                <span class="wp-num font-weight-medium">{{ bank.accountNumber }}</span>
                <span class="text-medium-emphasis"> — {{ bank.accountHolder }}</span>
                <span v-if="bank.branch" class="text-medium-emphasis"> ({{ bank.branch }})</span>
              </dd>
            </div>
          </dl>
          <p v-if="!contact.isCustomer && (!contact.bankAccounts || contact.bankAccounts.length === 0)" class="wp-hint">
            No bank accounts recorded for this partner.
          </p>
        </section>

        <section class="wp-doc-section">
          <h2 class="wp-doc-section-title">Internal notes</h2>
          <p v-if="contact.notes" class="notes">{{ contact.notes }}</p>
          <p v-else class="wp-hint">No notes.</p>
        </section>
      </div>

      <template v-if="contact.type === 'COMPANY'">
        <h2 class="wp-section-title">Contact persons</h2>
        <DataTable
          :columns="subContactColumns"
          :rows="contact.subContacts ?? []"
          hide-pagination
          class="mb-6"
          empty-icon="mdi-account-multiple-outline"
          empty-title="No contact persons yet"
          empty-description="Individual contacts that have this company as their parent company appear here."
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
        <div><dt>Created</dt><dd>{{ formatDate(contact.createdAt) }}</dd></div>
        <div><dt>Last updated</dt><dd>{{ formatDateTime(contact.updatedAt) }}</dd></div>
        <div><dt>Contact ID</dt><dd class="id">{{ contact.id }}</dd></div>
      </dl>
    </template>

    <ContactArchiveModal v-model="isArchiveModalOpen" :contact="contact" :action="archiveActionType" @confirmed="handleArchiveConfirmed" />
    <ContactMergeModal v-model="isMergeModalOpen" :contact="contact" @merged="handleMerged" />
  </div>
</template>

<style scoped>
.record-meta {
  margin-top: -8px;
  font-size: var(--erp-fs-label);
  color: var(--erp-text-secondary);
}

.empty {
  color: var(--erp-text-muted);
}

.link-btn {
  padding: 0;
  border: none;
  background: none;
  font: inherit;
  cursor: pointer;
  text-decoration: underline;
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
