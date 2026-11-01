<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { cashRoundingOf, type PosCheckoutPaymentPayload, type PosPaymentMethodDto } from '@nusa-erp/core-manifest';
import { METHOD_ICONS, METHOD_TYPE_LABELS, formatIdr } from '../pos.meta';

const props = defineProps<{
  modelValue: boolean;
  /** Preview total in cents (untaxed + PPN); the server recomputes the authoritative amount. */
  totalCents: number;
  /** Register cash rounding step in Rupiah; applies only when everything is paid in cash */
  cashRoundingStep?: number;
  methods: PosPaymentMethodDto[];
  canVerify: boolean;
  busy: boolean;
  disabled: boolean;
  disabledReason?: string | null;
}>();
const emit = defineEmits<{ (e: 'update:modelValue', v: boolean): void; (e: 'submit', payments: PosCheckoutPaymentPayload[]): void }>();

interface Row {
  key: number;
  methodId: string;
  amount: number | null;
  reference: string;
  verified: boolean;
}

let nextKey = 1;
const rows = ref<Row[]>([]);
const active = computed(() => props.methods.filter((m) => m.isActive));
const cashMethod = computed(() => active.value.find((m) => m.type === 'CASH') ?? null);
const methodOf = (id: string) => props.methods.find((m) => m.id === id);

/** Cash rounding applies only while every row is cash (as the server decides). */
const cashRounding = () => {
  const step = props.cashRoundingStep ?? 0;
  return step ? Math.round(Number(cashRoundingOf(props.totalCents / 100, step)) * 100) : 0;
};
const roundingCents = computed(() => (rows.value.some((r) => methodOf(r.methodId)?.type !== 'CASH') ? 0 : cashRounding()));
const payableCents = computed(() => props.totalCents + roundingCents.value);
const isCash = (r: Row) => methodOf(r.methodId)?.type === 'CASH';

watch(
  () => props.modelValue,
  (open) => {
    if (!open) return;
    // Default: one cash line for the exact amount
    const first = cashMethod.value ?? active.value[0];
    // Cash gets the rounded amount; any other method pays the exact total
    const amount = first?.type === 'CASH' ? props.totalCents + cashRounding() : props.totalCents;
    rows.value = first ? [{ key: nextKey++, methodId: first.id, amount: amount / 100, reference: '', verified: false }] : [];
  },
);

const cents = (v: number | null) => Math.round((v ?? 0) * 100);
const nonCashCents = computed(() => rows.value.filter((r) => !isCash(r)).reduce((s, r) => s + cents(r.amount), 0));
const cashDueCents = computed(() => Math.max(0, payableCents.value - nonCashCents.value));
const cashRow = computed(() => rows.value.find(isCash) ?? null);
const changeCents = computed(() => (cashRow.value ? cents(cashRow.value.amount) - cashDueCents.value : 0));
const unconfirmed = computed(() => rows.value.some((r) => !isCash(r) && !r.verified));

const problem = computed(() => {
  if (rows.value.length === 0) return 'There is no active payment method. Set one up in POS Configuration.';
  if (rows.value.filter(isCash).length > 1) return 'Use only one cash line';
  if (nonCashCents.value > payableCents.value) return 'Non-cash payments exceed the total';
  if (!cashRow.value && nonCashCents.value !== payableCents.value) return 'The payments do not add up to the total';
  if (cashRow.value && cashDueCents.value === 0) return 'Non-cash payments already cover the total; remove the cash line';
  if (cashRow.value && changeCents.value < 0) return `Cash is short by ${formatIdr(-changeCents.value / 100)}`;
  for (const r of rows.value) {
    if (!isCash(r) && r.verified && r.reference.trim().length < 3) return `Enter the ${methodOf(r.methodId)?.name ?? ''} reference before confirming`;
    if (!cents(r.amount)) return 'Enter an amount for every payment';
  }
  return null;
});

/** Common notes for quick cash entry: exact, then the next round amounts. */
const quickCash = computed(() => {
  const due = cashDueCents.value / 100;
  const set = new Set<number>([due]);
  for (const step of [5000, 10000, 50000, 100000]) set.add(Math.ceil(due / step) * step);
  return Array.from(set).filter((v) => v >= due).sort((a, b) => a - b).slice(0, 5);
});

function addNonCash() {
  const m = active.value.find((x) => x.type !== 'CASH');
  if (!m) return;
  // A mixed payment is not rounded: the new line takes the exact remainder of the total
  rows.value.unshift({ key: nextKey++, methodId: m.id, amount: (props.totalCents - nonCashCents.value) / 100, reference: '', verified: false });
  // The cash line becomes the remainder
  if (cashRow.value) cashRow.value.amount = cashDueCents.value / 100;
}

function submit() {
  if (problem.value || props.busy || props.disabled) return;
  emit(
    'submit',
    rows.value.map((r) => ({
      paymentMethodId: r.methodId,
      amount: r.amount ?? 0,
      ...(isCash(r) ? {} : { reference: r.reference.trim() || null, verified: r.verified }),
    })),
  );
}

const methodItems = computed(() => active.value.map((m) => ({ value: m.id, title: m.name })));
</script>

<template>
  <v-dialog :model-value="modelValue" max-width="560" persistent @update:model-value="emit('update:modelValue', $event)">
    <v-card class="pay-card" rounded="lg">
      <v-card-title class="pay-title">
        <span>Payment</span>
        <span class="pay-total">{{ formatIdr(payableCents / 100) }}</span>
        <span v-if="roundingCents" class="pay-rounding">Total {{ formatIdr(totalCents / 100) }}, rounding {{ formatIdr(roundingCents / 100) }}</span>
      </v-card-title>
      <v-card-text>
        <div v-for="r in rows" :key="r.key" class="pay-row">
          <div class="pay-row-head">
            <v-icon :icon="METHOD_ICONS[methodOf(r.methodId)?.type ?? 'CASH']" size="20" />
            <v-select v-model="r.methodId" :items="methodItems" density="compact" variant="outlined" hide-details aria-label="Payment method" class="pay-method" />
            <v-text-field
              v-model.number="r.amount"
              type="number"
              min="0"
              step="0.01"
              :label="isCash(r) ? 'Cash received' : 'Amount'"
              density="compact"
              variant="outlined"
              hide-details
              class="pay-amount"
              :autofocus="isCash(r)"
              @keydown.enter="submit"
            />
            <v-btn v-if="rows.length > 1" icon="mdi-close" size="small" variant="text" aria-label="Remove payment" @click="rows = rows.filter((x) => x.key !== r.key)" />
          </div>
          <div v-if="isCash(r)" class="quick">
            <button v-for="q in quickCash" :key="q" type="button" class="quick-btn" @click="r.amount = q">{{ q === cashDueCents / 100 ? 'Exact amount' : formatIdr(q) }}</button>
          </div>
          <div v-else class="manual">
            <p class="manual-note">{{ METHOD_TYPE_LABELS[methodOf(r.methodId)!.type] }}: check the incoming money in the bank app or the QRIS merchant dashboard. Scanning the QR code alone is not proof of payment.</p>
            <v-text-field v-model="r.reference" label="Reference number / transaction ID" density="compact" variant="outlined" hide-details maxlength="120" class="mb-1" />
            <v-checkbox
              v-model="r.verified"
              :disabled="!canVerify"
              :label="canVerify ? 'I checked that this money was received' : 'Confirming payments needs the pos.payments.verify permission'"
              density="compact"
              hide-details
              color="primary"
            />
          </div>
        </div>
        <v-btn v-if="active.some((m) => m.type !== 'CASH')" variant="text" size="small" color="primary" class="text-none" prepend-icon="mdi-plus" @click="addNonCash">Add bank transfer / QRIS</v-btn>

        <dl class="pay-summary">
          <div v-if="cashRow"><dt>Cash due</dt><dd>{{ formatIdr(cashDueCents / 100) }}</dd></div>
          <div v-if="cashRow" class="change"><dt>Change</dt><dd>{{ formatIdr(Math.max(0, changeCents) / 100) }}</dd></div>
        </dl>
        <v-alert v-if="unconfirmed && !problem" type="info" variant="tonal" density="compact" class="mt-3">
          An unconfirmed non-cash payment is saved as an order <strong>awaiting confirmation</strong>. Stock and journal entries are recorded only after it is confirmed.
        </v-alert>
        <v-alert v-if="problem" type="warning" variant="tonal" density="compact" class="mt-3">{{ problem }}</v-alert>
        <v-alert v-if="disabledReason" type="error" variant="tonal" density="compact" class="mt-3">{{ disabledReason }}</v-alert>
      </v-card-text>
      <v-card-actions class="px-6 pb-5">
        <v-btn variant="text" class="text-none" :disabled="busy" @click="emit('update:modelValue', false)">Back</v-btn>
        <v-spacer />
        <v-btn color="primary" variant="flat" size="large" class="text-none" :loading="busy" :disabled="Boolean(problem) || disabled" @click="submit">
          {{ unconfirmed ? 'Save, await confirmation' : 'Complete order' }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.pay-title {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  padding: 20px 24px 8px;
  font-weight: 700;
  color: var(--erp-text-primary);
}

.pay-rounding {
  display: block;
  font-size: var(--erp-fs-meta);
  color: var(--erp-text-secondary);
}

.pay-total {
  font-size: 24px;
  font-variant-numeric: tabular-nums;
}

.pay-row {
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  padding: 12px;
  margin-bottom: 10px;
}

.pay-row-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.pay-method {
  flex: 1 1 160px;
}

.pay-amount {
  flex: 1 1 150px;
}

.pay-amount :deep(input) {
  text-align: right;
  font-variant-numeric: tabular-nums;
  font-size: 16px;
}

.quick {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
}

.quick-btn {
  border: 1px solid var(--erp-border);
  background-color: var(--erp-surface);
  border-radius: var(--erp-radius-sm);
  padding: 6px 10px;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  color: var(--erp-text-primary);
  cursor: pointer;
}

.quick-btn:hover {
  background-color: var(--erp-hover);
}

.quick-btn:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 1px;
}

.manual {
  margin-top: 8px;
}

.manual-note {
  font-size: 12px;
  color: var(--erp-text-secondary);
  margin: 0 0 8px;
}

.pay-summary {
  margin: 12px 0 0;
}

.pay-summary div {
  display: flex;
  justify-content: space-between;
  font-size: 14px;
  padding: 2px 0;
  color: var(--erp-text-secondary);
}

.pay-summary dd {
  margin: 0;
  font-variant-numeric: tabular-nums;
  color: var(--erp-text-primary);
}

.pay-summary .change {
  font-size: 18px;
  font-weight: 700;
}

.pay-summary .change dd {
  color: var(--erp-primary-active);
}
</style>
