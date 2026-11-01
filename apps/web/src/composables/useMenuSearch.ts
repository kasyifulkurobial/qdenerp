import { computed } from 'vue';
import { useRouter } from 'vue-router';
import { useModuleRegistryStore, type ContextualMenuItem, type LegacyModuleMetadata } from '@/stores/moduleRegistry';
import { useWorkspaceStore } from '@/stores/workspace';

export interface MenuEntry {
  key: string;
  module: LegacyModuleMetadata;
  item: ContextualMenuItem;
  /** Full breadcrumb label, e.g. "Sales / Configuration / Sales Teams" */
  label: string;
  /** Hierarchical breadcrumb string, e.g. "Sales / Configuration / Sales Teams" */
  breadcrumb: string;
  /** The app's first menu (its overview): what "sales" or "crm" or "inventory" should open */
  isHome: boolean;
}

/**
 * Recursively flatten contextual navigation items into searchable menu entries with full breadcrumb paths.
 */
function flattenMenuItems(
  mod: LegacyModuleMetadata,
  items: ContextualMenuItem[],
  parentBreadcrumb: string,
  isRootLevel = true,
): MenuEntry[] {
  const result: MenuEntry[] = [];
  const sorted = [...items].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

  sorted.forEach((item, index) => {
    const isHome = isRootLevel && index === 0 && !parentBreadcrumb.includes('/');
    const breadcrumb = parentBreadcrumb ? `${parentBreadcrumb} / ${item.label}` : `${mod.name} / ${item.label}`;

    // If item has a path, it is a valid navigable route
    if (item.path) {
      result.push({
        key: `${mod.id}:${item.id}`,
        module: mod,
        item,
        label: breadcrumb,
        breadcrumb,
        isHome,
      });
    }

    // Recursively process children submenus
    if (item.children && item.children.length > 0) {
      result.push(...flattenMenuItems(mod, item.children, breadcrumb, false));
    }
  });

  return result;
}

/**
 * Every menu and submenu of every installed app the user can open, searchable by app and menu name
 * ("sales order" finds Sales / Orders / Sales Orders, "warehouse" finds Inventory / Configuration / Warehouses).
 */
export function useMenuSearch() {
  const registry = useModuleRegistryStore();
  const workspace = useWorkspaceStore();
  const router = useRouter();

  const entries = computed<MenuEntry[]>(() => {
    const list: MenuEntry[] = [];
    const activeMods = registry.modules.filter((m) => m.isInstalled && m.id !== 'workspace');

    for (const mod of activeMods) {
      const flattened = flattenMenuItems(mod, mod.navigation, mod.name, true);
      list.push(...flattened);
    }

    // Deduplicate by route path + label to ensure clean results
    const seen = new Set<string>();
    return list.filter((e) => {
      const key = `${e.module.id}:${e.item.path}:${e.label}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  });

  /**
   * Search menu entries.
   * Special Rule (Odoo Parity):
   * If user types an exact app name (e.g. "sales", "crm", "inventory", "purchase"),
   * that app's overview / home is unconditionally given top ranking so pressing Enter opens the app's overview.
   * Otherwise, specific submenu matches rank before general matches.
   */
  function search(query: string, limit = 10): MenuEntry[] {
    const cleanQuery = query.trim().toLowerCase().replace(/^\//, '').trim();
    if (!cleanQuery) return [];

    const words = cleanQuery.split(/\s+/).filter(Boolean);
    if (!words.length) return [];

    const score = (e: MenuEntry) => {
      const appName = e.module.name.toLowerCase();
      const appId = e.module.id.toLowerCase();
      const itemLabel = e.item.label.toLowerCase();
      const allText = `${appName} ${itemLabel} ${e.breadcrumb.toLowerCase()}`;

      // All words in query must appear somewhere in the entry breadcrumb
      if (!words.every((w) => allText.includes(w))) return -1;

      let s = 0;

      // 1. Exact app name match (e.g. "sales" -> Sales Overview is #1)
      const isExactAppQuery = cleanQuery === appName || cleanQuery === appId;
      if (isExactAppQuery) {
        if (e.isHome) return 10000; // Unconditional #1
        s += 50;
      }

      // 2. Exact match on item label (e.g. query "sales orders" matches item "sales orders")
      if (itemLabel === cleanQuery) {
        s += 500;
      } else if (itemLabel.startsWith(cleanQuery)) {
        s += 200;
      }

      // 3. Word matches on item label
      for (const w of words) {
        if (itemLabel === w) s += 40;
        else if (itemLabel.startsWith(w)) s += 25;
        else if (itemLabel.includes(w)) s += 15;
      }

      // 4. Word matches on app name
      for (const w of words) {
        if (appName === w) s += 20;
        else if (appName.startsWith(w)) s += 10;
      }

      // 5. Prefer shorter breadcrumbs for cleaner navigation
      s -= Math.min(e.breadcrumb.length * 0.1, 5);

      return s;
    };

    return entries.value
      .map((e) => ({ e, s: score(e) }))
      .filter((x) => x.s >= 0)
      .sort((a, b) => b.s - a.s || a.e.label.localeCompare(b.e.label))
      .slice(0, limit)
      .map((x) => x.e);
  }

  function open(entry: MenuEntry) {
    if (!entry.item.path) return;
    registry.setActiveModule(entry.module.id);
    const viewId = entry.item.id.replace(`${entry.module.id}-`, '');
    workspace.openTab(
      {
        moduleId: entry.module.id,
        viewId,
        title: entry.item.label,
        icon: entry.item.icon || entry.module.icon,
        path: entry.item.path,
      },
      { root: true },
    );
    router.push(entry.item.path);
  }

  return { entries, search, open };
}
