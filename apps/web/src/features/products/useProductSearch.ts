import { ref } from 'vue';
import type { ProductListItemDto } from '@nusa-erp/core-manifest';
import { productsApiService } from './products.service';

/**
 * Server-side product search for line editors: the store only holds the first page of products, so typing in a product
 * field looks the rest up (debounced) and keeps every product found for the options.
 */
export function useProductSearch(filter: { canBeSold?: boolean; canBePurchased?: boolean }) {
  const found = ref<ProductListItemDto[]>([]);
  let timer: ReturnType<typeof setTimeout> | null = null;

  function search(term: string | null) {
    if (timer) clearTimeout(timer);
    const q = term?.trim();
    if (!q) return;
    timer = setTimeout(async () => {
      try {
        const res = await productsApiService.getProducts({ search: q, isActive: true, limit: 50, ...filter });
        const known = new Map(found.value.map((p) => [p.id, p]));
        res.data.forEach((p) => known.set(p.id, p));
        found.value = [...known.values()];
      } catch {
        // Keep the options already loaded
      }
    }, 300);
  }

  /** Store products plus the ones found by searching, without duplicates. */
  function merged(base: ProductListItemDto[]): ProductListItemDto[] {
    const ids = new Set(base.map((p) => p.id));
    return [...base, ...found.value.filter((p) => !ids.has(p.id))];
  }

  return { search, merged };
}
