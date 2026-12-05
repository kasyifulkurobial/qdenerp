import { defineStore } from 'pinia';
import { ref } from 'vue';
import type {
  ProductType,
  ProductListItemDto,
  ProductDetailDto,
  ProductCategoryDto,
  CostingMethod,
  ValuationMode,
  PurchaseBillingPolicy,
  SalesInvoicePolicy,
  TrackingMethod,
  UomCategoryDto,
  UomDto,
  UomConversionResultDto,
  PaginatedProductsResponse,
} from '@nusa-erp/core-manifest';
import { productsApiService } from '@/features/products/products.service';

export interface ProductsQueryParams {
  search?: string;
  categoryId?: string;
  productType?: ProductType;
  isActive?: boolean;
  canBeSold?: boolean;
  canBePurchased?: boolean;
  landedCostOk?: boolean;
  sortBy?: 'name' | 'createdAt' | 'salePrice' | 'internalReference';
  sortOrder?: 'asc' | 'desc';
  page?: number;
  limit?: number;
}

export interface CreateProductPayload {
  /** Default PPN codes for new document lines (Phase 17.2); null clears */
  saleTaxCodeId?: string | null;
  purchaseTaxCodeId?: string | null;
  name: string;
  internalReference?: string;
  barcode?: string;
  description?: string;
  productType: ProductType;
  purchasePolicy?: PurchaseBillingPolicy;
  salesInvoicePolicy?: SalesInvoicePolicy;
  categoryId?: string;
  baseUomId: string;
  purchaseUomId?: string;
  salePrice?: number;
  purchasePrice?: number;
  currencyCode?: string;
  canBeSold?: boolean;
  canBePurchased?: boolean;
  landedCostOk?: boolean;
  landedCostSplitMethod?: 'EQUAL' | 'BY_QUANTITY' | 'BY_CURRENT_COST' | 'BY_WEIGHT' | 'BY_VOLUME';
  weight?: number;
  volume?: number;
  trackingMethod?: TrackingMethod;
  useExpirationDate?: boolean;
  expirationTimeDays?: number | null;
  useTimeDays?: number | null;
  removalTimeDays?: number | null;
  alertTimeDays?: number | null;
}

export interface UpdateProductPayload {
  /** Default PPN codes for new document lines (Phase 17.2); null clears */
  saleTaxCodeId?: string | null;
  purchaseTaxCodeId?: string | null;
  name?: string;
  internalReference?: string | null;
  barcode?: string | null;
  description?: string | null;
  productType?: ProductType;
  purchasePolicy?: PurchaseBillingPolicy;
  salesInvoicePolicy?: SalesInvoicePolicy;
  categoryId?: string | null;
  baseUomId?: string;
  purchaseUomId?: string | null;
  salePrice?: number;
  purchasePrice?: number;
  currencyCode?: string;
  canBeSold?: boolean;
  canBePurchased?: boolean;
  landedCostOk?: boolean;
  landedCostSplitMethod?: 'EQUAL' | 'BY_QUANTITY' | 'BY_CURRENT_COST' | 'BY_WEIGHT' | 'BY_VOLUME';
  weight?: number;
  volume?: number;
  isActive?: boolean;
  trackingMethod?: TrackingMethod;
  useExpirationDate?: boolean;
  expirationTimeDays?: number | null;
  useTimeDays?: number | null;
  removalTimeDays?: number | null;
  alertTimeDays?: number | null;
}

export const useProductsStore = defineStore('products', () => {
  const products = ref<ProductListItemDto[]>([]);
  const currentProduct = ref<ProductDetailDto | null>(null);
  const categories = ref<ProductCategoryDto[]>([]);
  const uomCategories = ref<UomCategoryDto[]>([]);
  const uoms = ref<UomDto[]>([]);

  const total = ref<number>(0);
  const page = ref<number>(1);
  const limit = ref<number>(20);
  const totalPages = ref<number>(1);
  const isLoading = ref<boolean>(false);
  const isSaving = ref<boolean>(false);
  const error = ref<string | null>(null);

  /**
   * Format numeric or decimal string to standard Indonesian Rupiah (IDR) format
   */
  function formatIDR(value: string | number | null | undefined): string {
    if (value === null || value === undefined || value === '') return 'Rp 0';
    const num = typeof value === 'string' ? parseFloat(value) : value;
    if (isNaN(num)) return 'Rp 0';
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(num);
  }

  /**
   * Fetch products list with server-side filters and pagination
   */
  async function fetchProducts(params: ProductsQueryParams = {}): Promise<void> {
    isLoading.value = true;
    error.value = null;

    try {
      const result: PaginatedProductsResponse = await productsApiService.getProducts(params);
      products.value = result.data;
      total.value = result.meta.total;
      page.value = result.meta.page;
      limit.value = result.meta.limit;
      totalPages.value = result.meta.totalPages;
    } catch (err: any) {
      error.value = err.message || 'Could not load products';
    } finally {
      isLoading.value = false;
    }
  }

  /**
   * Fetch product detail by ID
   */
  async function fetchProductById(id: string): Promise<ProductDetailDto | null> {
    isLoading.value = true;
    error.value = null;

    try {
      const data = await productsApiService.getProductById(id);
      currentProduct.value = data;
      return data;
    } catch (err: any) {
      error.value = err.message || 'Could not load the product';
      return null;
    } finally {
      isLoading.value = false;
    }
  }

  /**
   * Create product
   */
  async function createProduct(payload: CreateProductPayload): Promise<ProductDetailDto | null> {
    isSaving.value = true;
    error.value = null;

    try {
      const created = await productsApiService.createProduct(payload);
      return created;
    } catch (err: any) {
      error.value = err.message || 'Could not create the product';
      return null;
    } finally {
      isSaving.value = false;
    }
  }

  /**
   * Update product
   */
  async function updateProduct(id: string, payload: UpdateProductPayload): Promise<ProductDetailDto | null> {
    isSaving.value = true;
    error.value = null;

    try {
      const updated = await productsApiService.updateProduct(id, payload);
      if (currentProduct.value?.id === id) {
        currentProduct.value = updated;
      }
      return updated;
    } catch (err: any) {
      error.value = err.message || 'Could not update the product';
      return null;
    } finally {
      isSaving.value = false;
    }
  }

  /**
   * Archive product
   */
  async function archiveProduct(id: string): Promise<boolean> {
    isSaving.value = true;
    try {
      await productsApiService.archiveProduct(id);
      return true;
    } catch (err: any) {
      error.value = err.message || 'Could not archive the product';
      return false;
    } finally {
      isSaving.value = false;
    }
  }

  /**
   * Restore product
   */
  async function restoreProduct(id: string): Promise<boolean> {
    isSaving.value = true;
    try {
      await productsApiService.restoreProduct(id);
      return true;
    } catch (err: any) {
      error.value = err.message || 'Could not restore the product';
      return false;
    } finally {
      isSaving.value = false;
    }
  }

  async function duplicateProduct(id: string): Promise<ProductDetailDto | null> {
    isSaving.value = true;
    error.value = null;
    try {
      return await productsApiService.duplicateProduct(id);
    } catch (err: any) {
      error.value = err.message || 'Could not duplicate the product';
      return null;
    } finally {
      isSaving.value = false;
    }
  }

  async function deleteProduct(id: string): Promise<boolean> {
    isSaving.value = true;
    error.value = null;
    try {
      await productsApiService.deleteProduct(id);
      return true;
    } catch (err: any) {
      error.value = err.message || 'Could not delete the product';
      return false;
    } finally {
      isSaving.value = false;
    }
  }

  /**
   * Fetch all categories
   */
  async function fetchCategories(): Promise<void> {
    try {
      categories.value = await productsApiService.getCategories();
    } catch {
      categories.value = [];
    }
  }

  /**
   * Create category
   */
  async function createCategory(payload: { name: string; code?: string; parentId?: string; costingMethod?: CostingMethod; valuationMode?: ValuationMode }): Promise<ProductCategoryDto | null> {
    isSaving.value = true;
    try {
      const cat = await productsApiService.createCategory(payload);
      await fetchCategories();
      return cat;
    } catch (err: any) {
      error.value = err.message || 'Could not create the category';
      return null;
    } finally {
      isSaving.value = false;
    }
  }

  /**
   * Update category
   */
  async function updateCategory(id: string, payload: { name?: string; code?: string | null; parentId?: string | null; costingMethod?: CostingMethod; valuationMode?: ValuationMode }): Promise<ProductCategoryDto | null> {
    isSaving.value = true;
    try {
      const cat = await productsApiService.updateCategory(id, payload);
      await fetchCategories();
      return cat;
    } catch (err: any) {
      error.value = err.message || 'Could not update the category';
      return null;
    } finally {
      isSaving.value = false;
    }
  }

  /**
   * Delete category
   */
  async function deleteCategory(id: string): Promise<boolean> {
    isSaving.value = true;
    try {
      await productsApiService.deleteCategory(id);
      await fetchCategories();
      return true;
    } catch (err: any) {
      error.value = err.message || 'Could not delete the category';
      return false;
    } finally {
      isSaving.value = false;
    }
  }

  /**
   * Fetch UoM Categories
   */
  async function fetchUomCategories(): Promise<void> {
    try {
      uomCategories.value = await productsApiService.getUomCategories();
    } catch {
      uomCategories.value = [];
    }
  }

  async function createUomCategory(name: string): Promise<UomCategoryDto | null> {
    isSaving.value = true;
    error.value = null;
    try {
      const cat = await productsApiService.createUomCategory({ name });
      await fetchUomCategories();
      return cat;
    } catch (err: any) {
      error.value = err.message || 'Could not create the unit category';
      return null;
    } finally {
      isSaving.value = false;
    }
  }

  async function deleteUom(id: string): Promise<boolean> {
    isSaving.value = true;
    error.value = null;
    try {
      await productsApiService.deleteUom(id);
      await fetchUoms();
      return true;
    } catch (err: any) {
      error.value = err.message || 'Could not delete the unit';
      return false;
    } finally {
      isSaving.value = false;
    }
  }

  /**
   * Fetch UoMs
   */
  async function fetchUoms(categoryId?: string, activeOnly = false): Promise<void> {
    try {
      uoms.value = await productsApiService.getUoms(categoryId, activeOnly);
    } catch {
      uoms.value = [];
    }
  }

  /**
   * Create UoM
   */
  async function createUom(payload: any): Promise<UomDto | null> {
    isSaving.value = true;
    try {
      const uom = await productsApiService.createUom(payload);
      await fetchUoms();
      return uom;
    } catch (err: any) {
      error.value = err.message || 'Could not create the unit';
      return null;
    } finally {
      isSaving.value = false;
    }
  }

  /**
   * Update UoM
   */
  async function updateUom(id: string, payload: any): Promise<UomDto | null> {
    isSaving.value = true;
    try {
      const uom = await productsApiService.updateUom(id, payload);
      await fetchUoms();
      return uom;
    } catch (err: any) {
      error.value = err.message || 'Could not update the unit';
      return null;
    } finally {
      isSaving.value = false;
    }
  }

  /**
   * Convert UoM
   */
  async function convertUom(
    fromOrPayload: string | { fromUomId: string; toUomId: string; quantity: number | string },
    toUomIdArg?: string,
    quantityArg?: number | string,
  ): Promise<UomConversionResultDto | null> {
    const payload =
      typeof fromOrPayload === 'string'
        ? { fromUomId: fromOrPayload, toUomId: toUomIdArg!, quantity: quantityArg! }
        : fromOrPayload;
    try {
      return await productsApiService.convertUom(payload);
    } catch (err: any) {
      error.value = err.message || 'The unit conversion failed';
      return null;
    }
  }

  return {
    products,
    currentProduct,
    categories,
    uomCategories,
    uoms,
    total,
    page,
    limit,
    totalPages,
    isLoading,
    isSaving,
    error,
    formatIDR,
    fetchProducts,
    fetchProductById,
    createProduct,
    updateProduct,
    archiveProduct,
    restoreProduct,
    duplicateProduct,
    deleteProduct,
    fetchCategories,
    createCategory,
    updateCategory,
    deleteCategory,
    fetchUomCategories,
    createUomCategory,
    fetchUoms,
    createUom,
    updateUom,
    deleteUom,
    convertUom,
  };
});
