<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useModuleRegistryStore, type ContextualMenuItem } from '@/stores/moduleRegistry';
import { useWorkspaceStore } from '@/stores/workspace';

/**
 * The active module's menu, inline in the topbar. Items that do not fit move into a "More" menu;
 * when nothing fits (narrow screens) that menu is labelled with the current page.
 * Supports dropdown groups when items specify children.
 */
const registry = useModuleRegistryStore();
const workspace = useWorkspaceStore();
const route = useRoute();
const router = useRouter();

const items = computed(() => registry.contextualNavigation);
const container = ref<HTMLElement | null>(null);
const measurer = ref<HTMLElement | null>(null);
const visibleCount = ref(Number.POSITIVE_INFINITY);
const MORE_WIDTH = 104;

function flattenItems(list: ContextualMenuItem[]): ContextualMenuItem[] {
  const result: ContextualMenuItem[] = [];
  for (const item of list) {
    result.push(item);
    if (item.children?.length) {
      result.push(...flattenItems(item.children));
    }
  }
  return result;
}

interface MenuRow {
  item: ContextualMenuItem;
  /** Section title: not clickable, its children follow indented */
  heading: boolean;
  depth: number;
}

/** A dropdown's rows in display order; a child that only groups others (no path) becomes a section title. */
function menuRows(list: ContextualMenuItem[] | undefined, depth = 0): MenuRow[] {
  const rows: MenuRow[] = [];
  for (const item of list ?? []) {
    if (item.children?.length && !item.path) {
      rows.push({ item, heading: true, depth });
      rows.push(...menuRows(item.children, depth + 1));
    } else {
      rows.push({ item, heading: false, depth });
    }
  }
  return rows;
}

/**
 * Longest matching menu path wins; items with a query only match that exact query. A tab that drilled into other
 * records (breadcrumb) keeps the menu item it started from.
 */
const activeId = computed(() => {
  const fullPath = workspace.getActiveTab().trail[0]?.path ?? route.fullPath;
  const current = fullPath.split('?')[0]!;
  let best: ContextualMenuItem | null = null;
  const allItems = flattenItems(items.value);

  for (const item of allItems) {
    if (!item.path) continue;
    const [path, query] = item.path.split('?');
    const exact = fullPath === item.path;
    const prefix = !query && (current === path || current.startsWith(`${path}/`));
    if (exact) return item.id;
    if (prefix && (!best || path!.length > best.path.split('?')[0]!.length)) best = item;
  }
  return best?.id ?? null;
});

function isItemActive(item: ContextualMenuItem): boolean {
  if (item.id === activeId.value) return true;
  if (item.children?.some((c) => isItemActive(c))) return true;
  return false;
}

const visible = computed(() => items.value.slice(0, visibleCount.value));
const overflow = computed(() => items.value.slice(visibleCount.value));
const overflowActive = computed(() => overflow.value.find((i) => isItemActive(i)));
const moreLabel = computed(() => (visible.value.length === 0 ? (overflowActive.value?.label ?? 'Menu') : 'More'));

function layout() {
  const box = container.value;
  const rows = measurer.value?.children;
  if (!box || !rows) return;
  const widths = [...rows].map((el) => (el as HTMLElement).offsetWidth + 2);
  const available = box.clientWidth;
  const total = widths.reduce((a, w) => a + w, 0);
  if (total <= available) {
    visibleCount.value = widths.length;
    return;
  }
  let used = MORE_WIDTH;
  let count = 0;
  for (const w of widths) {
    if (used + w > available) break;
    used += w;
    count++;
  }
  visibleCount.value = count;
}

let observer: ResizeObserver | null = null;
onMounted(() => {
  observer = new ResizeObserver(() => layout());
  if (container.value) observer.observe(container.value);
  nextTick(layout);
});
onBeforeUnmount(() => observer?.disconnect());
watch(items, () => nextTick(layout));

function go(item: ContextualMenuItem) {
  if (!item.path) return;
  workspace.openTab({
    moduleId: registry.activeModuleId,
    viewId: item.id.replace(`${registry.activeModuleId}-`, ''),
    title: item.label,
    icon: item.icon,
    path: item.path,
  }, { root: true });
  router.push(item.path);
}
</script>

<template>
  <nav ref="container" class="module-nav" :aria-label="`${registry.activeModule.name} menu`">
    <!-- Off-screen copy used only to measure item widths -->
    <div ref="measurer" class="measure" aria-hidden="true">
      <span v-for="item in items" :key="item.id" class="nav-item">
        {{ item.label }}
        <v-icon v-if="item.children?.length" icon="mdi-chevron-down" size="14" class="ml-1" />
      </span>
    </div>

    <template v-for="item in visible" :key="item.id">
      <!-- Grouped Dropdown Menu -->
      <v-menu v-if="item.children?.length" location="bottom start">
        <template #activator="{ props }">
          <button
            v-bind="props"
            type="button"
            class="nav-item"
            :class="{ active: isItemActive(item) }"
            :aria-current="isItemActive(item) ? 'page' : undefined"
          >
            <span>{{ item.label }}</span>
            <v-icon icon="mdi-chevron-down" size="14" class="ml-1" />
          </button>
        </template>
        <v-list density="compact" class="py-1" min-width="190">
          <template v-for="row in menuRows(item.children)" :key="row.item.id">
            <v-list-subheader v-if="row.heading" class="menu-section">{{ row.item.label }}</v-list-subheader>
            <v-list-item
              v-else
              :active="activeId === row.item.id"
              :prepend-icon="row.item.icon"
              :class="{ 'menu-indented': row.depth > 0 }"
              color="primary"
              @click="go(row.item)"
            >
              <v-list-item-title>{{ row.item.label }}</v-list-item-title>
            </v-list-item>
          </template>
        </v-list>
      </v-menu>

      <!-- Single Action Button -->
      <button
        v-else
        type="button"
        class="nav-item"
        :class="{ active: activeId === item.id }"
        :aria-current="activeId === item.id ? 'page' : undefined"
        @click="go(item)"
      >
        {{ item.label }}
      </button>
    </template>

    <!-- Overflow More Menu -->
    <v-menu v-if="overflow.length" location="bottom start">
      <template #activator="{ props }">
        <button v-bind="props" type="button" class="nav-item more" :class="{ active: Boolean(overflowActive) }" :aria-label="`More menu items: ${overflow.length}`">
          <span class="more-label">{{ moreLabel }}</span>
          <v-icon icon="mdi-chevron-down" size="16" />
        </button>
      </template>
      <v-list density="compact" class="py-1" min-width="220">
        <template v-for="item in overflow" :key="item.id">
          <template v-if="item.children?.length">
            <v-list-subheader class="text-uppercase text-caption font-weight-bold px-3 pt-2">
              {{ item.label }}
            </v-list-subheader>
            <template v-for="row in menuRows(item.children)" :key="row.item.id">
              <v-list-subheader v-if="row.heading" class="menu-section">{{ row.item.label }}</v-list-subheader>
              <v-list-item
                v-else
                :active="activeId === row.item.id"
                :prepend-icon="row.item.icon"
                :class="{ 'menu-indented': row.depth > 0 }"
                color="primary"
                @click="go(row.item)"
              >
                <v-list-item-title>{{ row.item.label }}</v-list-item-title>
              </v-list-item>
            </template>
          </template>
          <v-list-item
            v-else
            :active="activeId === item.id"
            :prepend-icon="item.icon"
            color="primary"
            @click="go(item)"
          >
            <v-list-item-title>{{ item.label }}</v-list-item-title>
          </v-list-item>
        </template>
      </v-list>
    </v-menu>
  </nav>
</template>

<style scoped>
.module-nav {
  position: relative;
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
  flex: 1 1 auto;
  height: 100%;
  overflow: hidden;
}

.measure {
  position: absolute;
  visibility: hidden;
  pointer-events: none;
  display: flex;
  gap: 2px;
  white-space: nowrap;
  left: 0;
  top: 0;
}

.nav-item {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  height: 32px;
  padding: 0 10px;
  border: none;
  border-radius: var(--erp-radius-md);
  background: transparent;
  color: var(--erp-text-secondary);
  font-size: 14px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  flex-shrink: 0;
}

.nav-item:hover {
  background-color: var(--erp-hover);
  color: var(--erp-text-primary);
}

.nav-item.active {
  background-color: var(--erp-primary-soft);
  color: var(--erp-text-primary);
  font-weight: 600;
}

.nav-item.more {
  flex-shrink: 1;
  min-width: 0;
}

.more-label {
  min-width: 0;
  max-width: 180px;
  overflow: hidden;
  text-overflow: ellipsis;
}

.menu-section {
  min-height: 28px;
  padding-inline: 16px;
  font-size: 12px;
  font-weight: 600;
  color: var(--erp-text-secondary);
}

.menu-indented {
  padding-inline-start: 28px !important;
}

.nav-item:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: -2px;
}
</style>
