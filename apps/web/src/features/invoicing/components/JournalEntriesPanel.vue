<script setup lang="ts">
import type { JournalEntryDto } from '@nusa-erp/core-manifest';
import { formatDate, formatIdr } from '../invoicing.meta';

defineProps<{ entries: JournalEntryDto[] }>();
</script>

<template>
  <section class="panel" aria-label="Journal entries">
    <h2 class="section-title">Journal entries</h2>
    <p v-if="entries.length === 0" class="empty">No journal entries yet. Draft documents do not affect the general ledger.</p>
    <div v-for="e in entries" :key="e.id" class="entry">
      <div class="entry-head">
        <span class="entry-number">{{ e.entryNumber }}</span>
        <span class="muted">{{ e.journalCode }}, {{ formatDate(e.date) }}</span>
        <span v-if="e.reversalOfId" class="badge reversal">Reversing entry</span>
        <span v-else-if="e.isReversed" class="badge reversed">Reversed</span>
      </div>
      <div class="table-scroll">
        <table class="entry-table">
          <thead>
            <tr>
              <th>Account</th>
              <th>Label</th>
              <th class="num">Debit</th>
              <th class="num">Credit</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(l, i) in e.lines" :key="i">
              <td><span class="code">{{ l.accountCode }}</span> {{ l.accountName }}</td>
              <td class="muted">{{ l.label }}</td>
              <td class="num">{{ Number(l.debit) ? formatIdr(l.debit) : '' }}</td>
              <td class="num">{{ Number(l.credit) ? formatIdr(l.credit) : '' }}</td>
            </tr>
          </tbody>
          <tfoot>
            <tr>
              <td colspan="2" class="total-label">Total (balanced)</td>
              <td class="num">{{ formatIdr(e.totalDebit) }}</td>
              <td class="num">{{ formatIdr(e.totalCredit) }}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  </section>
</template>

<style scoped>
.panel {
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

.empty {
  font-size: 13px;
  color: var(--erp-text-secondary);
  margin: 0;
}

.entry + .entry {
  margin-top: 16px;
}

.entry-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}

.entry-number {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.badge {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: var(--erp-radius-sm);
}

.reversal {
  color: var(--erp-status-warning);
  background-color: var(--erp-status-warning-bg);
}

.reversed {
  color: var(--erp-text-secondary);
  background-color: var(--erp-disabled-bg);
}

.table-scroll {
  overflow-x: auto;
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
}

.entry-table {
  width: 100%;
  min-width: 560px;
  border-collapse: collapse;
  font-size: 13px;
}

.entry-table th {
  background-color: var(--erp-hover);
  color: var(--erp-text-secondary);
  font-weight: 600;
  text-align: left;
  padding: 8px 12px;
}

.entry-table td {
  padding: 8px 12px;
  border-top: 1px solid var(--erp-divider);
}

.num {
  text-align: left;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  width: 150px;
}

.code {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.muted {
  color: var(--erp-text-secondary);
  font-size: 12px;
}

.total-label {
  text-align: left;
  font-weight: 600;
  color: var(--erp-text-secondary);
}
</style>
