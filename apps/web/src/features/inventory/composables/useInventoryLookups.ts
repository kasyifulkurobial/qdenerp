import { computed, ref } from 'vue';
import type { ProductListItemDto, StockLocationDto, UomDto, WarehouseDto } from '@nusa-erp/core-manifest';
import { productsApiService } from '@/features/products/products.service';
import { inventoryApi } from '../api/inventory.service';

/** Reference data for inventory forms and filters: owned locations, warehouses, stockable products, UoMs. */
export function useInventoryLookups() {
  const warehouses = ref<WarehouseDto[]>([]);
  const locations = ref<StockLocationDto[]>([]);
  const products = ref<ProductListItemDto[]>([]);
  const uoms = ref<UomDto[]>([]);
  const loading = ref(false);
  const error = ref<string | null>(null);

  async function load(options: { products?: boolean } = {}) {
    loading.value = true;
    error.value = null;
    try {
      const [w, l, u, p] = await Promise.all([
        inventoryApi.getWarehouses(),
        inventoryApi.getLocations(),
        options.products === false ? Promise.resolve(uoms.value) : productsApiService.getUoms(),
        options.products === false ? Promise.resolve(null) : productsApiService.getProducts({ productType: 'GOODS', isActive: true, limit: 100 }),
      ]);
      warehouses.value = w;
      locations.value = l;
      uoms.value = u;
      if (p) products.value = p.data;
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Could not load the inventory reference data';
    } finally {
      loading.value = false;
    }
  }

  async function searchProducts(search: string) {
    const res = await productsApiService.getProducts({ productType: 'GOODS', isActive: true, limit: 100, search: search || undefined });
    // Keep already-selected products available to their selectors
    const known = new Map(products.value.map((p) => [p.id, p]));
    for (const p of res.data) known.set(p.id, p);
    products.value = Array.from(known.values());
  }

  const ownedLocations = computed(() => locations.value.filter((l) => l.type === 'INTERNAL' || l.type === 'TRANSIT'));

  const locationOptions = computed(() =>
    ownedLocations.value.map((l) => ({ value: l.id, title: `${l.code} — ${l.name}` })),
  );

  const productOptions = computed(() =>
    products.value.map((p) => ({ value: p.id, title: p.internalReference ? `[${p.internalReference}] ${p.name}` : p.name })),
  );

  /** UoMs in the same category as the product's base unit. */
  function uomOptionsFor(productId: string | null | undefined) {
    const product = products.value.find((p) => p.id === productId);
    const base = uoms.value.find((u) => u.id === product?.baseUomId);
    return uoms.value
      .filter((u) => u.isActive && (!base || u.categoryId === base.categoryId))
      .map((u) => ({ value: u.id, title: `${u.name} (${u.symbol})` }));
  }

  return { warehouses, locations, products, uoms, loading, error, load, searchProducts, ownedLocations, locationOptions, productOptions, uomOptionsFor };
}
