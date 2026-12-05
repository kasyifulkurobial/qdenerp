import { apiClient } from '@/lib/api-client';
import type {
  ProductListItemDto,
  ProductDetailDto,
  ProductCategoryDto,
  CostingMethod,
  ValuationMode,
  UomCategoryDto,
  UomDto,
  UomConversionResultDto,
  PaginatedProductsResponse,
  ProductPackagingDto,
  CreateProductPackagingPayload,
  UpdateProductPackagingPayload,
  BarcodeLookupResultDto,
} from '@nusa-erp/core-manifest';
import type {
  ProductsQueryParams,
  CreateProductPayload,
  UpdateProductPayload,
} from '@/stores/products';

export const productsApiService = {
  async getProducts(params?: ProductsQueryParams): Promise<PaginatedProductsResponse> {
    const query = new URLSearchParams();
    if (params) {
      if (params.search) query.append('search', params.search);
      if (params.categoryId) query.append('categoryId', params.categoryId);
      if (params.productType) query.append('productType', params.productType);
      if (params.isActive !== undefined) query.append('isActive', String(params.isActive));
      if (params.canBeSold !== undefined) query.append('canBeSold', String(params.canBeSold));
      if (params.canBePurchased !== undefined) query.append('canBePurchased', String(params.canBePurchased));
      if (params.landedCostOk !== undefined) query.append('landedCostOk', String(params.landedCostOk));
      if (params.sortBy) query.append('sortBy', params.sortBy);
      if (params.sortOrder) query.append('sortOrder', params.sortOrder);
      if (params.page) query.append('page', String(params.page));
      if (params.limit) query.append('limit', String(params.limit));
    }

    const qs = query.toString();
    const endpoint = `/products${qs ? `?${qs}` : ''}`;
    return apiClient.get<PaginatedProductsResponse>(endpoint);
  },

  async getProductById(id: string): Promise<ProductDetailDto> {
    return apiClient.get<ProductDetailDto>(`/products/${id}`);
  },

  async createProduct(payload: CreateProductPayload): Promise<ProductDetailDto> {
    return apiClient.post<ProductDetailDto>('/products', payload);
  },

  async updateProduct(id: string, payload: UpdateProductPayload): Promise<ProductDetailDto> {
    return apiClient.patch<ProductDetailDto>(`/products/${id}`, payload);
  },

  async archiveProduct(id: string): Promise<{ success: boolean; message: string }> {
    return apiClient.post(`/products/${id}/archive`);
  },

  async restoreProduct(id: string): Promise<{ success: boolean; message: string }> {
    return apiClient.post(`/products/${id}/restore`);
  },

  async duplicateProduct(id: string): Promise<ProductDetailDto> {
    return apiClient.post<ProductDetailDto>(`/products/${id}/duplicate`);
  },

  async deleteProduct(id: string): Promise<{ success: boolean; message: string }> {
    return apiClient.delete(`/products/${id}`);
  },

  // Categories
  async getCategories(): Promise<ProductCategoryDto[]> {
    return apiClient.get<ProductCategoryDto[]>('/product-categories');
  },

  async createCategory(payload: { name: string; code?: string; parentId?: string; costingMethod?: CostingMethod; valuationMode?: ValuationMode }): Promise<ProductCategoryDto> {
    return apiClient.post<ProductCategoryDto>('/product-categories', payload);
  },

  async updateCategory(id: string, payload: { name?: string; code?: string | null; parentId?: string | null; costingMethod?: CostingMethod; valuationMode?: ValuationMode }): Promise<ProductCategoryDto> {
    return apiClient.patch<ProductCategoryDto>(`/product-categories/${id}`, payload);
  },

  async deleteCategory(id: string): Promise<{ success: boolean; message: string }> {
    return apiClient.delete(`/product-categories/${id}`);
  },

  // UoM
  async getUomCategories(): Promise<UomCategoryDto[]> {
    return apiClient.get<UomCategoryDto[]>('/uom/categories');
  },

  async createUomCategory(payload: { name: string }): Promise<UomCategoryDto> {
    return apiClient.post<UomCategoryDto>('/uom/categories', payload);
  },

  async getUoms(categoryId?: string, activeOnly = false): Promise<UomDto[]> {
    const query = new URLSearchParams();
    if (categoryId) query.append('categoryId', categoryId);
    if (activeOnly) query.append('activeOnly', 'true');
    const qs = query.toString();
    return apiClient.get<UomDto[]>(`/uom${qs ? `?${qs}` : ''}`);
  },

  async createUom(payload: any): Promise<UomDto> {
    return apiClient.post<UomDto>('/uom', payload);
  },

  async updateUom(id: string, payload: any): Promise<UomDto> {
    return apiClient.patch<UomDto>(`/uom/${id}`, payload);
  },

  async deleteUom(id: string): Promise<{ success: boolean; message: string }> {
    return apiClient.delete(`/uom/${id}`);
  },

  async convertUom(payload: { fromUomId: string; toUomId: string; quantity: number | string }): Promise<UomConversionResultDto> {
    return apiClient.post<UomConversionResultDto>('/uom/convert', payload);
  },

  // Product Packaging (Phase 18.5d)
  async getProductPackagings(productId: string): Promise<ProductPackagingDto[]> {
    return apiClient.get<ProductPackagingDto[]>(`/products/${productId}/packagings`);
  },

  async createProductPackaging(productId: string, payload: CreateProductPackagingPayload): Promise<ProductPackagingDto> {
    return apiClient.post<ProductPackagingDto>(`/products/${productId}/packagings`, payload);
  },

  async updateProductPackaging(id: string, payload: UpdateProductPackagingPayload): Promise<ProductPackagingDto> {
    return apiClient.patch<ProductPackagingDto>(`/products/packagings/${id}`, payload);
  },

  async deleteProductPackaging(id: string): Promise<{ success: boolean; message: string }> {
    return apiClient.delete(`/products/packagings/${id}`);
  },

  async lookupBarcode(barcode: string): Promise<BarcodeLookupResultDto> {
    return apiClient.get<BarcodeLookupResultDto>(`/products/lookup-barcode/${encodeURIComponent(barcode)}`);
  },
};
