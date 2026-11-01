<script setup lang="ts">
import { computed } from 'vue';
import { useRouter } from 'vue-router';
import { useWorkspaceStore } from '@/stores/workspace';
import { useTruncation } from '@/composables/useTruncation';

defineProps<{ title: string; subtitle?: string }>();

const router = useRouter();
const workspace = useWorkspaceStore();
const { truncated, track } = useTruncation();

/** Where the active tab came from (records and smart buttons opened inside it); the page title is the last step. */
const trail = computed(() => workspace.getActiveTab().trail);

function goBack(index: number) {
  const tab = workspace.backTo(index);
  router.push(tab.path);
}
</script>

<template>
  <header class="page-header">
    <div class="page-heading">
      <nav v-if="trail.length" class="crumbs" aria-label="Breadcrumb">
        <ol>
          <li v-for="(c, i) in trail" :key="`${i}-${c.path}`">
            <v-tooltip :text="c.title" location="bottom" :disabled="!truncated[`c${i}`]">
              <template #activator="{ props: tip }">
                <a v-bind="tip" :ref="(el) => track(`c${i}`, el)" :href="c.path" class="crumb" @click.prevent="goBack(i)">{{ c.title }}</a>
              </template>
            </v-tooltip>
            <v-icon icon="mdi-chevron-right" size="14" class="sep" aria-hidden="true" />
          </li>
        </ol>
      </nav>
      <div class="title-row">
        <h1 class="page-title">{{ title }}</h1>
        <slot name="title-extra" />
      </div>
      <p v-if="subtitle" class="page-subtitle">{{ subtitle }}</p>
    </div>
    <div v-if="$slots.actions" class="page-actions">
      <slot name="actions" />
    </div>
  </header>
</template>

<style scoped>
.page-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px 24px;
  margin-bottom: 16px;
}

.page-heading {
  min-width: 0;
}

.crumbs ol {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px 0;
  margin: 0 0 4px;
  padding: 0;
  list-style: none;
}

.crumbs li {
  display: inline-flex;
  align-items: center;
  min-width: 0;
}

.crumb {
  display: inline-block;
  max-width: 240px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--erp-fs-meta);
  font-weight: 500;
  color: var(--erp-link);
  text-decoration: none;
  border-radius: 2px;
}

.crumb:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.crumb:focus-visible {
  outline: 2px solid var(--erp-focus-ring);
  outline-offset: 2px;
}

.sep {
  margin: 0 2px;
  color: var(--erp-text-muted);
}

.title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
}

.page-title {
  font-size: var(--erp-fs-title);
  font-weight: 700;
  letter-spacing: -0.01em;
  color: var(--erp-text-primary);
  margin: 0;
  overflow-wrap: anywhere;
}

.page-subtitle {
  max-width: 80ch;
  font-size: 13px;
  color: var(--erp-text-secondary);
  margin: 4px 0 0;
}

.page-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

@media (max-width: 600px) {
  .page-header {
    flex-direction: column;
    align-items: stretch;
    gap: 12px;
  }

  .page-actions {
    width: 100%;
    justify-content: flex-start;
  }
}
</style>
