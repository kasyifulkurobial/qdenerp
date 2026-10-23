<script setup lang="ts" generic="T extends { id: string }">
import { ref } from 'vue';

/**
 * Status board shared by feature pages (garment production, project tasks). Drag-and-drop emits `move`;
 * the parent persists it and must also offer a non-drag control (e.g. a status menu in the card slot).
 */
const props = defineProps<{
  columns: Array<{ key: string; label: string; tone?: string }>;
  items: T[];
  columnOf: (item: T) => string;
  /** Columns a card may be dropped into; all when omitted. */
  canDrop?: (item: T, column: string) => boolean;
  disabled?: boolean;
}>();
const emit = defineEmits<{ (e: 'move', item: T, column: string, index: number): void; (e: 'open', item: T): void }>();

const draggedId = ref<string | null>(null);
const dragged = () => props.items.find((i) => i.id === draggedId.value) ?? null;
const over = ref<string | null>(null);

function cardsOf(column: string) {
  return props.items.filter((i) => props.columnOf(i) === column);
}

function onDragStart(e: DragEvent, item: T) {
  if (props.disabled) return;
  draggedId.value = item.id;
  e.dataTransfer?.setData('text/plain', item.id);
  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
}

function allowed(column: string) {
  const item = dragged();
  return item !== null && props.columnOf(item) !== column && (!props.canDrop || props.canDrop(item, column));
}

function onDrop(column: string) {
  const item = dragged();
  const ok = allowed(column);
  over.value = null;
  draggedId.value = null;
  if (item && ok) emit('move', item, column, cardsOf(column).length);
}
</script>

<template>
  <div class="kanban" role="list">
    <section
      v-for="col in columns"
      :key="col.key"
      class="column"
      :class="{ over: over === col.key && allowed(col.key) }"
      :aria-label="col.label"
      @dragover.prevent="over = col.key"
      @dragleave="over = over === col.key ? null : over"
      @drop.prevent="onDrop(col.key)"
    >
      <header class="column-head">
        <span class="column-title" :style="col.tone ? { color: col.tone } : undefined">{{ col.label }}</span>
        <span class="column-count">{{ cardsOf(col.key).length }}</span>
      </header>
      <div class="cards">
        <article
          v-for="item in cardsOf(col.key)"
          :key="item.id"
          class="card"
          role="listitem"
          tabindex="0"
          :draggable="!disabled"
          @dragstart="onDragStart($event, item)"
          @dragend="draggedId = null; over = null"
          @keydown.enter.self="emit('open', item)"
        >
          <slot name="card" :item="item" />
        </article>
        <p v-if="cardsOf(col.key).length === 0" class="empty">Kosong</p>
      </div>
    </section>
  </div>
</template>

<style scoped>
.kanban {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(240px, 1fr);
  gap: 12px;
  overflow-x: auto;
  padding-bottom: 8px;
}

.column {
  display: flex;
  flex-direction: column;
  min-height: 200px;
  background-color: var(--erp-background);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-lg);
  transition: border-color 0.15s ease, background-color 0.15s ease;
}

.column.over {
  border-color: var(--erp-primary);
  background-color: var(--erp-primary-soft);
}

.column-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 10px 12px;
  border-bottom: 1px solid var(--erp-divider);
}

.column-title {
  font-size: 13px;
  font-weight: 700;
  color: var(--erp-text-primary);
}

.column-count {
  font-size: 12px;
  font-weight: 600;
  color: var(--erp-text-secondary);
  font-variant-numeric: tabular-nums;
}

.cards {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
}

.card {
  background-color: var(--erp-surface);
  border: 1px solid var(--erp-border);
  border-radius: var(--erp-radius-md);
  padding: 10px 12px;
  cursor: grab;
}

.card:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 1px;
}

.card[draggable='false'] {
  cursor: default;
}

.empty {
  font-size: 12px;
  color: var(--erp-text-muted);
  margin: 12px 0;
}
</style>
