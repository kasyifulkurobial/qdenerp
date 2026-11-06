<script setup lang="ts">
import { nextTick, ref } from 'vue';
import type { PosOrderDetailDto } from '@nusa-erp/core-manifest';
import { formatDateTime, formatIdr, formatQty } from '../pos.meta';

defineProps<{ order: PosOrderDetailDto }>();

const width = ref<58 | 80>(80);

/**
 * Browser printing for 58/80 mm thermal printers. Only this receipt is printed: the body class limits
 * the print stylesheet to the moment of printing. Printer compatibility is not certified.
 */
async function print(size: 58 | 80) {
  width.value = size;
  await nextTick();
  document.body.classList.add('pos-printing');
  const done = () => {
    document.body.classList.remove('pos-printing');
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  window.print();
}

defineExpose({ print });
</script>

<template>
  <div class="pos-receipt" :class="`w${width}`" aria-label="Struk">
    <header class="center">
      <div class="store">{{ order.receiptProfile.name }}</div>
      <div v-if="order.receiptProfile.address" class="small">{{ order.receiptProfile.address }}</div>
      <div v-if="order.receiptProfile.phone" class="small">Telp {{ order.receiptProfile.phone }}</div>
      <div v-if="order.receiptProfile.npwp" class="small">NPWP {{ order.receiptProfile.npwp }}</div>
      <div v-if="order.receiptProfile.header" class="note">{{ order.receiptProfile.header }}</div>
      <div>{{ order.registerName }}</div>
      <div>{{ formatDateTime(order.completedAt ?? order.createdAt) }}</div>
      <div>No. {{ order.orderNumber ?? 'BELUM SELESAI' }}</div>
      <div>Kasir: {{ order.cashierName ?? '—' }}</div>
      <div v-if="order.customerName">Pelanggan: {{ order.customerName }}</div>
    </header>
    <div class="rule" />
    <div v-for="l in order.lines" :key="l.id" class="item">
      <div>{{ l.productName }}</div>
      <div class="row">
        <span>{{ formatQty(l.quantity) }} {{ l.uomName }} × {{ formatIdr(l.unitPrice) }}</span>
        <span>{{ formatIdr(l.subtotal) }}</span>
      </div>
      <div v-if="Number(l.discountAmount)" class="row">
        <span>{{ Number(l.discountPercent) ? `Diskon ${Number(l.discountPercent)}%` : 'Potongan promo' }}</span>
        <span>−{{ formatIdr(l.discountAmount) }}</span>
      </div>
    </div>
    <div class="rule" />
    <div class="row"><span>Subtotal</span><span>{{ formatIdr(order.subtotal) }}</span></div>
    <div v-if="Number(order.discountTotal)" class="row"><span>Diskon</span><span>−{{ formatIdr(order.discountTotal) }}</span></div>
    <template v-if="Number(order.taxTotal)">
      <div class="row"><span>DPP (tanpa PPN)</span><span>{{ formatIdr(order.untaxedTotal) }}</span></div>
      <div class="row"><span>PPN</span><span>{{ formatIdr(order.taxTotal) }}</span></div>
    </template>
    <div class="row total"><span>TOTAL</span><span>{{ formatIdr(order.totalAmount) }}</span></div>
    <template v-if="Number(order.roundingAmount)">
      <div class="row"><span>Pembulatan</span><span>{{ formatIdr(order.roundingAmount) }}</span></div>
      <div class="row total"><span>DIBAYAR</span><span>{{ formatIdr(order.paidAmount) }}</span></div>
    </template>
    <div class="rule" />
    <div v-for="p in order.payments" :key="p.id" class="row">
      <span>{{ p.methodName }}{{ p.verificationStatus === 'PENDING' ? ' (belum dikonfirmasi)' : '' }}</span>
      <span>{{ formatIdr(p.tenderedAmount ?? p.amount) }}</span>
    </div>
    <div v-if="Number(order.changeAmount)" class="row"><span>Kembalian</span><span>{{ formatIdr(order.changeAmount) }}</span></div>
    <div v-if="Number(order.refundedAmount)" class="row"><span>Diretur</span><span>−{{ formatIdr(order.refundedAmount) }}</span></div>
    <template v-if="order.customerName && (order.loyaltyPointsEarned || order.loyaltyPointsSpent || Number(order.loyaltyDiscountAmount) || order.couponCode)">
      <div class="rule" />
      <div v-if="order.loyaltyProgramName" class="row"><span>Program</span><span>{{ order.loyaltyProgramName }}</span></div>
      <div v-if="order.couponCode" class="row"><span>Voucher</span><span>{{ order.couponCode }}</span></div>
      <div v-if="Number(order.loyaltyDiscountAmount)" class="row"><span>Potongan promo/poin</span><span>−{{ formatIdr(order.loyaltyDiscountAmount) }}</span></div>
      <div class="row"><span>Poin didapat</span><span>+{{ order.loyaltyPointsEarned ?? 0 }}</span></div>
      <div v-if="order.loyaltyPointsSpent" class="row"><span>Poin ditukar</span><span>−{{ order.loyaltyPointsSpent }}</span></div>
      <div v-if="order.customerLoyaltyPoints !== null && order.customerLoyaltyPoints !== undefined && order.status === 'COMPLETED'" class="row total"><span>Sisa poin</span><span>{{ order.customerLoyaltyPoints }}</span></div>
    </template>
    <div class="rule" />
    <footer class="center">
      <div class="note">{{ order.receiptProfile.footer || 'Terima kasih' }}</div>
      <div class="small">Struk ini bukan faktur pajak.</div>
    </footer>
  </div>
</template>

<style scoped>
.pos-receipt {
  font-family: ui-monospace, 'Cascadia Mono', Consolas, monospace; /* fixed-pitch columns, as thermal receipts print */
  font-size: 12px;
  line-height: 1.35;
  color: #000;
  background: var(--erp-surface);
  padding: 8px 10px;
  margin: 0 auto;
  font-variant-numeric: tabular-nums;
}

.w80 {
  width: 72mm;
}

.w58 {
  width: 48mm;
  font-size: 11px;
}

.center {
  text-align: center;
}

.store {
  font-weight: 700;
  font-size: 14px;
}

.row {
  display: flex;
  justify-content: space-between;
  gap: 8px;
}

.item {
  margin-bottom: 4px;
}

.total {
  font-weight: 700;
  font-size: 14px;
}

.rule {
  border-top: 1px dashed #000;
  margin: 6px 0;
}

/* Header and footer texts from the company profile keep the owner's line breaks */
.note {
  white-space: pre-line;
}

.small {
  font-size: 10px;
}
</style>

<style>
/* Applied only while a receipt is being printed (body.pos-printing) */
@media print {
  body.pos-printing * {
    visibility: hidden !important;
  }

  body.pos-printing .pos-receipt,
  body.pos-printing .pos-receipt * {
    visibility: visible !important;
  }

  body.pos-printing .pos-receipt {
    position: fixed;
    left: 0;
    top: 0;
    padding: 0 2mm;
  }

  @page {
    margin: 0;
  }
}
</style>
