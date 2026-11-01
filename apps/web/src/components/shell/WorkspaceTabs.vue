<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { isNavigationFailure, useRoute, useRouter } from 'vue-router';
import { useWorkspaceStore, type WorkspaceTab } from '@/stores/workspace';
import { useTruncation } from '@/composables/useTruncation';

/**
 * Workspace tab strip. Tabs keep a readable width and the strip scrolls; a truncated title shows its full text in a
 * tooltip (hover and keyboard focus), and the overflow menu lists every tab with its complete title (touch users).
 * Navigation happens before a tab is closed, so a form's unsaved-changes guard can cancel the close.
 */
const workspace = useWorkspaceStore();
const router = useRouter();
const route = useRoute();
const { truncated, track, refresh } = useTruncation();

const strip = ref<HTMLElement | null>(null);
const tabEls = ref<HTMLElement[]>([]);
const scroll = reactive({ left: false, right: false });
const closable = computed(() => workspace.tabs.filter((t) => t.closable));

function updateScroll() {
  const el = strip.value;
  if (!el) return;
  scroll.left = el.scrollLeft > 1;
  scroll.right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
}

function scrollBy(dx: number) {
  strip.value?.scrollBy({ left: dx, behavior: 'smooth' });
}

function revealActive() {
  const index = workspace.tabs.findIndex((t) => t.id === workspace.activeTabId);
  tabEls.value[index]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  updateScroll();
}

let observer: ResizeObserver | null = null;
onMounted(() => {
  observer = new ResizeObserver(() => updateScroll());
  if (strip.value) observer.observe(strip.value);
  nextTick(revealActive);
});
onBeforeUnmount(() => observer?.disconnect());

watch(() => workspace.activeTabId, () => nextTick(revealActive));

// Finish a close that waited for an unsaved-changes confirmation, once the route has left that tab
watch(
  () => route.fullPath,
  (path) => {
    const id = workspace.pendingCloseId;
    if (!id) return;
    const tab = workspace.tabs.find((t) => t.id === id);
    workspace.cancelPendingClose();
    if (tab && tab.path !== path) workspace.closeTab(tab.id);
  },
);
watch(
  () => workspace.tabs.map((t) => `${t.id}=${t.title}`).join('|'),
  () => {
    refresh();
    nextTick(updateScroll);
  },
);

async function activate(tab: WorkspaceTab) {
  if (route.fullPath === tab.path) {
    workspace.setActiveTab(tab.id);
    return;
  }
  workspace.expectTab(tab.id);
  const failure = await router.push(tab.path);
  workspace.expectTab(null);
  if (!isNavigationFailure(failure)) workspace.setActiveTab(tab.id);
}

async function close(tab: WorkspaceTab) {
  if (!tab.closable) return;
  if (tab.id === workspace.activeTabId) {
    const next = workspace.neighbourOf(tab.id);
    // If the form asks to confirm discarding, the close completes after the user confirms (see watch below)
    workspace.requestClose(tab.id);
    workspace.expectTab(next.id);
    const failure = await router.push(next.path);
    workspace.expectTab(null);
    if (isNavigationFailure(failure)) return;
    workspace.cancelPendingClose();
    workspace.closeTab(tab.id);
    workspace.setActiveTab(next.id);
  } else {
    workspace.closeTab(tab.id);
  }
}

async function closeOthers() {
  const keep = workspace.getActiveTab();
  workspace.closeOthers(keep.id);
}

async function closeAll() {
  const failure = await router.push('/');
  if (!isNavigationFailure(failure)) workspace.closeAll();
}

/** Roving focus: arrows move between tabs, Enter/Space opens, Delete closes. */
function onKey(e: KeyboardEvent, tab: WorkspaceTab, index: number) {
  const last = workspace.tabs.length - 1;
  const focus = (i: number) => {
    e.preventDefault();
    tabEls.value[Math.max(0, Math.min(last, i))]?.focus();
  };
  if (e.key === 'ArrowRight') focus(index + 1);
  else if (e.key === 'ArrowLeft') focus(index - 1);
  else if (e.key === 'Home') focus(0);
  else if (e.key === 'End') focus(last);
  else if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    activate(tab);
  } else if (e.key === 'Delete' && tab.closable) {
    e.preventDefault();
    close(tab).then(() => nextTick(() => tabEls.value[Math.min(index, workspace.tabs.length - 1)]?.focus()));
  }
}

function setTabEl(index: number, el: unknown) {
  if (el instanceof HTMLElement) tabEls.value[index] = el;
}

/** Horizontal wheel scrolling for mouse users without a trackpad. */
function onWheel(e: WheelEvent) {
  if (!strip.value || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
  strip.value.scrollLeft += e.deltaY;
}
</script>

<template>
  <div class="tabs-bar">
    <button v-if="scroll.left" type="button" class="edge-btn" aria-label="Scroll tabs left" @click="scrollBy(-260)">
      <v-icon icon="mdi-chevron-left" size="18" />
    </button>

    <div ref="strip" class="strip" role="tablist" aria-label="Workspace tabs" @scroll.passive="updateScroll" @wheel.passive="onWheel">
      <v-tooltip
        v-for="(tab, index) in workspace.tabs"
        :key="tab.id"
        :text="tab.title"
        :disabled="!truncated[tab.id]"
        location="bottom"
        :open-delay="300"
        open-on-focus
      >
        <template #activator="{ props }">
          <div
            v-bind="props"
            :ref="(el) => setTabEl(index, el)"
            role="tab"
            data-qa="workspace-tab"
            :data-title="tab.title"
            :data-truncated="truncated[tab.id] ? 'true' : 'false'"
            :aria-selected="workspace.activeTabId === tab.id"
            :aria-label="tab.title"
            :aria-keyshortcuts="tab.closable ? 'Delete' : undefined"
            :tabindex="workspace.activeTabId === tab.id ? 0 : -1"
            class="tab"
            :class="{ active: workspace.activeTabId === tab.id, pinned: !tab.closable }"
            @click="activate(tab)"
            @auxclick.middle.prevent="close(tab)"
            @keydown="onKey($event, tab, index)"
          >
            <v-icon :icon="tab.icon || 'mdi-file-outline'" size="15" class="tab-icon" />
            <span :ref="(el) => track(tab.id, el)" class="tab-title" data-qa="tab-title">{{ tab.title }}</span>
            <button
              v-if="tab.closable"
              type="button"
              class="tab-close"
              tabindex="-1"
              :aria-label="`Close tab ${tab.title}`"
              @click.stop="close(tab)"
            >
              <v-icon icon="mdi-close" size="14" />
            </button>
          </div>
        </template>
      </v-tooltip>
    </div>

    <button v-if="scroll.right" type="button" class="edge-btn" aria-label="Scroll tabs right" @click="scrollBy(260)">
      <v-icon icon="mdi-chevron-right" size="18" />
    </button>

    <v-menu location="bottom end" max-height="460">
      <template #activator="{ props }">
        <button v-bind="props" type="button" class="list-btn" :aria-label="`All tabs (${workspace.tabs.length})`" title="All tabs">
          <span class="count">{{ workspace.tabs.length }}</span>
          <v-icon icon="mdi-chevron-down" size="16" />
        </button>
      </template>
      <v-list density="compact" class="py-1 tab-list" min-width="280" max-width="420">
        <v-list-subheader>Open tabs</v-list-subheader>
        <v-list-item
          v-for="tab in workspace.tabs"
          :key="tab.id"
          :active="workspace.activeTabId === tab.id"
          :prepend-icon="tab.icon || 'mdi-file-outline'"
          color="primary"
          @click="activate(tab)"
        >
          <v-list-item-title class="full-title">{{ tab.title }}</v-list-item-title>
          <template v-if="tab.closable" #append>
            <v-btn icon="mdi-close" size="x-small" variant="text" :aria-label="`Close tab ${tab.title}`" @click.stop="close(tab)" />
          </template>
        </v-list-item>
        <v-divider class="my-1" />
        <v-list-item prepend-icon="mdi-tab-remove" :disabled="closable.length <= 1" @click="closeOthers">
          <v-list-item-title>Close other tabs</v-list-item-title>
        </v-list-item>
        <v-list-item prepend-icon="mdi-close-box-multiple-outline" :disabled="closable.length === 0" @click="closeAll">
          <v-list-item-title>Close all tabs</v-list-item-title>
        </v-list-item>
      </v-list>
    </v-menu>
  </div>
</template>

<style scoped>
.tabs-bar {
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: var(--erp-tabs-h);
  padding: 0 8px;
  background-color: var(--erp-background);
  border-bottom: 1px solid var(--erp-border);
  flex-shrink: 0;
  user-select: none;
}

.strip {
  display: flex;
  align-items: flex-end;
  gap: 2px;
  flex: 1 1 auto;
  min-width: 0;
  height: 100%;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
}

.strip::-webkit-scrollbar {
  display: none;
}

.tab {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 0 0 auto;
  min-width: 120px;
  max-width: 220px;
  height: 32px;
  padding: 0 6px 0 10px;
  margin-bottom: -1px;
  border: 1px solid transparent;
  border-bottom: none;
  border-radius: var(--erp-radius-md) var(--erp-radius-md) 0 0;
  color: var(--erp-text-secondary);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
}

.tab.pinned {
  min-width: 0;
}

.tab:hover {
  background-color: var(--erp-hover);
  color: var(--erp-text-primary);
}

.tab.active {
  background-color: var(--erp-surface);
  border-color: var(--erp-border);
  color: var(--erp-text-primary);
  font-weight: 600;
  box-shadow: inset 0 2px 0 var(--erp-primary);
}

.tab:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: -2px;
}

.tab-icon {
  color: var(--erp-text-muted);
  flex-shrink: 0;
}

.tab.active .tab-icon {
  color: var(--erp-link);
}

.tab-title {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tab-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  flex-shrink: 0;
  border: none;
  border-radius: var(--erp-radius-sm);
  background: transparent;
  color: var(--erp-text-muted);
  cursor: pointer;
}

.tab-close:hover {
  background-color: var(--erp-status-error-bg);
  color: var(--erp-status-error);
}

.edge-btn,
.list-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  align-self: center;
  height: 28px;
  min-width: 28px;
  padding: 0 4px;
  border: none;
  border-radius: var(--erp-radius-md);
  background: transparent;
  color: var(--erp-text-secondary);
  cursor: pointer;
  flex-shrink: 0;
}

.edge-btn:hover,
.list-btn:hover {
  background-color: var(--erp-hover);
  color: var(--erp-text-primary);
}

.count {
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.full-title {
  white-space: normal;
  overflow-wrap: anywhere;
}
</style>
