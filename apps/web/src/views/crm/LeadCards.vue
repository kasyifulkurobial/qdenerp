<script setup lang="ts">
import type { CrmRecordListItemDto } from '@nusa-erp/core-manifest';
import ErpStatusChip from '@/components/erp/ErpStatusChip.vue';

/** Cards mode of the lead lists (Leads and Lead Analysis): same data and row actions as the table, one card per lead. */
withDefaults(
  defineProps<{
    leads: CrmRecordListItemDto[];
    loading?: boolean;
    /** Row actions are shown only when the matching predicate is passed */
    canConvert?: (lead: CrmRecordListItemDto) => boolean;
    canEdit?: boolean;
    canArchive?: (lead: CrmRecordListItemDto) => boolean;
  }>(),
  { loading: false, canConvert: undefined, canEdit: false, canArchive: undefined },
);

const emit = defineEmits<{
  (e: 'open', lead: CrmRecordListItemDto): void;
  (e: 'convert', lead: CrmRecordListItemDto): void;
  (e: 'edit', lead: CrmRecordListItemDto): void;
  (e: 'archive', lead: CrmRecordListItemDto): void;
}>();

function formatIdr(amount: string | number): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : Number(amount || 0);
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(num || 0);
}
</script>

<template>
  <div v-if="loading && leads.length === 0" class="lead-grid" aria-busy="true">
    <v-skeleton-loader v-for="n in 8" :key="n" type="article" />
  </div>
  <div v-else class="lead-grid" :class="{ 'is-loading': loading }">
    <article
      v-for="lead in leads"
      :key="lead.id"
      class="lead-card"
      tabindex="0"
      :aria-label="`Open lead ${lead.title}`"
      @click="emit('open', lead)"
      @keydown.enter.self="emit('open', lead)"
    >
      <div class="lead-head">
        <span class="lead-avatar" aria-hidden="true"><v-icon icon="mdi-account-filter-outline" size="22" /></span>
        <div class="lead-heading">
          <div class="lead-title wp-strong" :title="lead.title">{{ lead.title }}</div>
          <div class="lead-sub wp-muted" :title="lead.contactName || undefined">{{ lead.contactName || 'No contact' }}</div>
        </div>
        <div v-if="(canConvert && canConvert(lead)) || canEdit || (canArchive && canArchive(lead))" class="lead-actions">
          <v-tooltip v-if="canConvert && canConvert(lead)" text="Convert to opportunity" location="top">
            <template #activator="{ props: tip }">
              <v-btn v-bind="tip" icon="mdi-transit-connection-variant" size="small" variant="text" :aria-label="`Convert ${lead.title} to opportunity`" @click.stop="emit('convert', lead)" />
            </template>
          </v-tooltip>
          <v-menu v-if="canEdit || (canArchive && canArchive(lead))" location="bottom end">
            <template #activator="{ props: menu }">
              <v-btn v-bind="menu" icon="mdi-dots-vertical" size="small" variant="text" :aria-label="`More actions for ${lead.title}`" title="More actions" @click.stop />
            </template>
            <v-list density="compact">
              <v-list-item v-if="canEdit" prepend-icon="mdi-pencil-outline" title="Edit" @click="emit('edit', lead)" />
              <v-list-item v-if="canArchive && canArchive(lead)" prepend-icon="mdi-archive-outline" title="Archive" @click="emit('archive', lead)" />
            </v-list>
          </v-menu>
        </div>
      </div>

      <div class="lead-details">
        <div class="lead-line" :title="lead.email || undefined">
          <v-icon icon="mdi-email-outline" size="16" aria-label="Email" />
          <span class="ellipsis">{{ lead.email || '—' }}</span>
        </div>
        <div class="lead-line">
          <v-icon icon="mdi-phone-outline" size="16" aria-label="Phone" />
          <span class="ellipsis wp-num">{{ lead.phone || '—' }}</span>
        </div>
        <div class="lead-line" :title="lead.source || undefined">
          <v-icon icon="mdi-bullhorn-outline" size="16" aria-label="Source" />
          <span class="ellipsis">{{ lead.source || '—' }}</span>
        </div>
        <div class="lead-line" :title="lead.ownerName || undefined">
          <v-icon icon="mdi-account-tie-outline" size="16" aria-label="Salesperson" />
          <span class="ellipsis">{{ lead.ownerName || 'Unassigned' }}</span>
        </div>
      </div>

      <div class="lead-tags">
        <v-chip v-for="t in lead.tags?.slice(0, 3)" :key="t.id" size="x-small" variant="tonal">{{ t.name }}</v-chip>
        <span v-if="(lead.tags?.length ?? 0) > 3" class="wp-muted text-caption" :title="lead.tags?.slice(3).map((t) => t.name).join(', ')">+{{ (lead.tags?.length ?? 0) - 3 }}</span>
      </div>

      <div class="lead-foot">
        <span class="wp-num wp-strong" :title="'Expected revenue'">{{ formatIdr(lead.expectedRevenue) }}</span>
        <span class="lead-chips">
          <ErpStatusChip :status="lead.priority" />
          <ErpStatusChip :status="lead.status" />
        </span>
      </div>
    </article>
  </div>
</template>

<style scoped>
.lead-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 14px;
}
.lead-grid.is-loading {
  opacity: 0.6;
}
.lead-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
  padding: 14px;
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  cursor: pointer;
}
.lead-card:hover {
  border-color: var(--erp-action);
}
.lead-card:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 1px;
}
.lead-head {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}
.lead-avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 40px;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background-color: var(--erp-primary-soft);
  color: var(--erp-link);
}
.lead-heading {
  flex: 1 1 auto;
  min-width: 0;
}
.lead-sub,
.ellipsis {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.lead-title {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  overflow: hidden;
  overflow-wrap: anywhere;
}
.lead-sub {
  font-size: var(--erp-fs-meta);
}
.lead-actions {
  display: flex;
  flex: 0 0 auto;
  margin: -4px -6px 0 0;
}
.lead-details {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: var(--erp-fs-table);
  color: var(--erp-text-primary);
}
.lead-line {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.lead-line .v-icon {
  flex: 0 0 auto;
  color: var(--erp-text-secondary);
}
.lead-tags {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  min-height: 20px;
}
.lead-foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: auto;
}
.lead-chips {
  display: inline-flex;
  gap: 4px;
}
</style>
