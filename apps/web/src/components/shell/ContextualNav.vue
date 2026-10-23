<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useModuleRegistryStore, type ContextualMenuItem } from '@/stores/moduleRegistry';
import { useWorkspaceStore } from '@/stores/workspace';

/**
 * The active module's menu, inline in the topbar. Items that do not fit move into a "Lainnya" menu;
 * when nothing fits (narrow screens) that menu is labelled with the current page.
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

/** Longest matching menu path wins; items with a query only match that exact query. */
const activeId = computed(() => {
  let best: ContextualMenuItem | null = null;
  for (const item of items.value) {
    const [path, query] = item.path.split('?');
    const exact = route.fullPath === item.path;
    const prefix = !query && (route.path === path || route.path.startsWith(`${path}/`));
    if (exact) return item.id;
    if (prefix && (!best || path!.length > best.path.split('?')[0]!.length)) best = item;
  }
  return best?.id ?? null;
});
const visible = computed(() => items.value.slice(0, visibleCount.value));
const overflow = computed(() => items.value.slice(visibleCount.value));
const overflowActive = computed(() => overflow.value.find((i) => i.id === activeId.value));
const moreLabel = computed(() => (visible.value.length === 0 ? (overflowActive.value?.label ?? 'Menu') : 'Lainnya'));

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
  workspace.openTab({
    moduleId: registry.activeModuleId,
    viewId: item.id.replace(`${registry.activeModuleId}-`, ''),
    title: item.label,
    icon: item.icon,
    path: item.path,
  });
  router.push(item.path);
}
</script>

<template>
  <nav ref="container" class="module-nav" :aria-label="`Menu ${registry.activeModule.name}`">
    <!-- Off-screen copy used only to measure item widths -->
    <div ref="measurer" class="measure" aria-hidden="true">
      <span v-for="item in items" :key="item.id" class="nav-item">{{ item.label }}</span>
    </div>

    <button
      v-for="item in visible"
      :key="item.id"
      type="button"
      class="nav-item"
      :class="{ active: activeId === item.id }"
      :aria-current="activeId === item.id ? 'page' : undefined"
      @click="go(item)"
    >
      {{ item.label }}
    </button>

    <v-menu v-if="overflow.length" location="bottom start">
      <template #activator="{ props }">
        <button v-bind="props" type="button" class="nav-item more" :class="{ active: Boolean(overflowActive) }" :aria-label="`Menu lainnya: ${overflow.length} item`">
          <span class="more-label">{{ moreLabel }}</span>
          <v-icon icon="mdi-chevron-down" size="16" />
        </button>
      </template>
      <v-list density="compact" class="py-1" min-width="220">
        <v-list-item
          v-for="item in overflow"
          :key="item.id"
          :active="activeId === item.id"
          :prepend-icon="item.icon"
          color="primary"
          @click="go(item)"
        >
          <v-list-item-title>{{ item.label }}</v-list-item-title>
        </v-list-item>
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

.nav-item:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: -2px;
}
</style>
