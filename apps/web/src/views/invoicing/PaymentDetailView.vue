<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import type { PaymentDetailDto } from '@nusa-erp/core-manifest';
import ConfirmDialog from '@/components/common/ConfirmDialog.vue';
import EmptyState from '@/components/common/EmptyState.vue';
import LoadingState from '@/components/common/LoadingState.vue';
import PageHeader from '@/components/common/PageHeader.vue';
import RecordSmartButtons, { type SmartButtonItem } from '@/components/common/RecordSmartButtons.vue';
import { useAuthStore } from '@/stores/auth';
import { useWorkspaceStore } from '@/stores/workspace';
import JournalEntriesPanel from '@/features/invoicing/components/JournalEntriesPanel.vue';
import { invoicingApi } from '@/features/invoicing/api/invoicing.service';
import { useInvoicingNavigation } from '@/features/invoicing/composables/useInvoicingNavigation';
import { METHOD_LABELS, formatDate, formatIdr } from '@/features/invoicing/invoicing.meta';

const route = useRoute();
const auth = useAuthStore();
const workspace = useWorkspaceStore();
const nav = useInvoicingNavigation();

const p = ref<PaymentDetailDto | null>(null);
const loading = ref(true);
const error = ref<string | null>(null);
const busy = ref(false);
const cancelOpen = ref(false);
const reason = ref('');

async function load() {
  loading.value = true;
  error.value = null;
  try {
    p.value = await invoicingApi.getPayment(route.params.id as string);
    workspace.updateTabTitle(`invoicing:payment:${p.value.id}`, p.value.paymentNumber);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Gagal memuat pembayaran';
  } finally {
    loading.value = false;
  }
}
watch(() => route.params.id, (id) => id && route.name === 'invoicing-payment-detail' && load(), { immediate: true });

const canCancel = computed(() => p.value?.status === 'POSTED' && auth.hasPermission('invoicing.cancel') && auth.hasPermission('invoicing.payments.register'));

async function cancel() {
  if (reason.value.trim().length < 3 || !p.value) return;
  busy.value = true;
  error.value = null;
  try {
    p.value = await invoicingApi.cancelPayment(p.value.id, { version: p.value.version, reason: reason.value.trim() });
    cancelOpen.value = false;
    reason.value = '';
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Gagal membatalkan pembayaran';
  } finally {
    busy.value = false;
  }
}

function openPdf() {
  if (p.value) window.open(invoicingApi.paymentPdfUrl(p.value.id), '_blank', 'noopener');
}

const smartButtons = computed<SmartButtonItem[]>(() => {
  if (!p.value) return [];
  const docs = p.value.allocations;
  const docType = p.value.partnerType === 'CUSTOMER' ? 'CUSTOMER_INVOICE' : 'VENDOR_BILL';
  return [
    {
      id: `pay-docs-${p.value.id}`,
      icon: 'mdi-receipt-text-outline',
      label: 'Dokumen Dilunasi',
      count: docs.length,
      onClick: () => docs.length === 1 && nav.openInvoice({ id: docs[0]!.invoiceId, documentNumber: docs[0]!.invoiceNumber, documentType: docType }),
      disabled: docs.length !== 1,
      disabledTooltip: 'Lihat tabel alokasi di bawah',
    },
  ];
});
</script>

<template>
  <div class="fin-page pa-4 pa-md-6">
    <LoadingState v-if="loading && !p" :rows="4" :columns="3" />
    <EmptyState v-else-if="error && !p" icon="mdi-alert-circle-outline" title="Pembayaran tidak dapat dimuat" :description="error" />
    <template v-else-if="p">
      <PageHeader :title="p.paymentNumber" :subtitle="p.direction === 'INBOUND' ? 'Pembayaran masuk' : 'Pembayaran keluar'">
        <template #actions>
          <v-btn variant="text" color="primary" class="text-none" prepend-icon="mdi-printer-outline" @click="openPdf">
            {{ p.direction === 'INBOUND' ? 'Tanda Terima' : 'Bukti Kas Keluar' }}
          </v-btn>
          <v-btn v-if="canCancel" variant="text" color="error" class="text-none" prepend-icon="mdi-cancel" @click="cancelOpen = true">Batalkan</v-btn>
        </template>
      </PageHeader>

      <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mb-4">{{ error }}</v-alert>
      <v-alert v-if="p.status === 'CANCELLED'" type="warning" variant="tonal" density="compact" class="mb-4">
        Dibatalkan {{ formatDate(p.cancelledAt) }} — {{ p.cancelReason }}. Jurnal pembalik telah diposting dan sisa tagihan dikembalikan.
      </v-alert>
      <v-alert v-else type="info" variant="tonal" density="compact" class="mb-4">
        Tercatat di sistem. Belum ada rekonsiliasi bank, jadi catatan ini tidak membuktikan dana sudah diterima atau dikirim.
      </v-alert>

      <section class="card mb-4">
        <RecordSmartButtons :items="smartButtons" />
        <dl class="facts">
          <div><dt>{{ p.partnerType === 'CUSTOMER' ? 'Pelanggan' : 'Vendor' }}</dt><dd>{{ p.partnerName }}</dd></div>
          <div><dt>Nominal</dt><dd class="amount">{{ formatIdr(p.amount) }}</dd></div>
          <div><dt>Tanggal</dt><dd>{{ formatDate(p.paymentDate) }}</dd></div>
          <div><dt>Jurnal</dt><dd>{{ p.journalCode }} — {{ p.journalName }}</dd></div>
          <div><dt>Metode</dt><dd>{{ METHOD_LABELS[p.method] }}</dd></div>
          <div><dt>Referensi</dt><dd>{{ p.reference || '—' }}</dd></div>
          <div><dt>Dicatat oleh</dt><dd>{{ p.createdByName || 'Sistem' }}</dd></div>
        </dl>
      </section>

      <section class="card mb-4">
        <h2 class="section-title">Alokasi</h2>
        <div class="table-scroll">
          <table class="lines">
            <thead><tr><th>Dokumen</th><th class="num">Nominal</th><th>Status</th></tr></thead>
            <tbody>
              <tr
                v-for="a in p.allocations"
                :key="a.id"
                class="clickable"
                tabindex="0"
                @click="nav.openInvoice({ id: a.invoiceId, documentNumber: a.invoiceNumber, documentType: p.partnerType === 'CUSTOMER' ? 'CUSTOMER_INVOICE' : 'VENDOR_BILL' })"
                @keydown.enter="nav.openInvoice({ id: a.invoiceId, documentNumber: a.invoiceNumber, documentType: p.partnerType === 'CUSTOMER' ? 'CUSTOMER_INVOICE' : 'VENDOR_BILL' })"
              >
                <td class="strong">{{ a.invoiceNumber }}</td>
                <td class="num">{{ formatIdr(a.amount) }}</td>
                <td>{{ a.status === 'ACTIVE' ? 'Aktif' : 'Dibatalkan' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <JournalEntriesPanel :entries="p.journalEntries" />

      <ConfirmDialog
        v-model="cancelOpen"
        title="Batalkan pembayaran?"
        message="Jurnal pembalik akan diposting dan sisa tagihan pada dokumen terkait dikembalikan."
        confirm-text="Batalkan pembayaran"
        cancel-text="Kembali"
        color="error"
        icon="mdi-cancel"
        :loading="busy"
        @confirm="cancel"
      >
        <v-textarea v-model="reason" label="Alasan pembatalan *" rows="2" auto-grow density="compact" variant="outlined" class="mt-3" :hint="reason.trim().length < 3 ? 'Minimal 3 karakter' : ''" persistent-hint />
      </ConfirmDialog>
    </template>
  </div>
</template>

<style scoped>
.fin-page {
  background-color: var(--erp-background);
  min-height: 100%;
}

.card {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
  padding: 20px;
}

.section-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--erp-text-primary);
  margin: 0 0 12px;
}

.facts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 16px 24px;
  margin: 0;
}

.facts dt {
  font-size: 12px;
  color: var(--erp-text-secondary);
}

.facts dd {
  margin: 2px 0 0;
  font-size: 14px;
  font-weight: 500;
  color: var(--erp-text-primary);
}

.amount {
  font-size: 18px !important;
  font-weight: 700 !important;
  font-variant-numeric: tabular-nums;
}

.table-scroll {
  overflow-x: auto;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
}

.lines {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}

.lines th {
  background-color: var(--erp-primary-soft);
  color: var(--erp-text-secondary);
  font-weight: 600;
  text-align: left;
  padding: 10px 12px;
}

.lines td {
  padding: 10px 12px;
  border-top: 1px solid var(--erp-divider);
}

.num {
  text-align: left;
  font-variant-numeric: tabular-nums;
}

.strong {
  font-weight: 600;
}

.clickable {
  cursor: pointer;
}

.clickable:hover {
  background-color: var(--erp-hover);
}

.clickable:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: -2px;
}
</style>
