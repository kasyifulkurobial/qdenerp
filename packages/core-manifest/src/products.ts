/**
 * Products Module Types & DTO Contracts
 * Shared between backend API core and frontend applications.
 */

export type ProductType = 'GOODS' | 'SERVICE';

export interface ProductCategoryDto {
  id: string;
  companyId: string;
  name: string;
  code: string | null;
  parentId: string | null;
  parentName?: string | null;
  isActive: boolean;
  productCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface UomCategoryDto {
  id: string;
  tenantId: string;
  name: string;
  isActive: boolean;
  uoms?: UomDto[];
  createdAt: string;
  updatedAt: string;
}

export interface UomDto {
  id: string;
  tenantId: string;
  categoryId: string;
  categoryName?: string;
  name: string;
  symbol: string;
  conversionFactor: string; // Serialized Decimal string e.g. "1.000000" or "0.001000"
  roundingPrecision: string; // Serialized Decimal string e.g. "0.0010"
  isBaseUnit: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UomConversionRequestDto {
  fromUomId: string;
  toUomId: string;
  quantity: number | string;
}

export interface UomConversionResultDto {
  fromUomId: string;
  fromName: string;
  fromSymbol: string;
  toUomId: string;
  toName: string;
  toSymbol: string;
  originalQuantity: string;
  convertedQuantity: string;
  conversionFactor: string;
  categoryName: string;
}

export interface ProductListItemDto {
  id: string;
  companyId: string;
  name: string;
  internalReference: string | null; // SKU
  barcode: string | null;
  description: string | null;
  productType: ProductType;
  categoryId: string | null;
  categoryName: string | null;
  baseUomId: string;
  baseUomName: string;
  baseUomSymbol: string;
  purchaseUomId: string | null;
  purchaseUomSymbol: string | null;
  salePrice: string; // Serialized Decimal string e.g. "1250000.00"
  purchasePrice: string; // Serialized Decimal string e.g. "950000.00"
  currencyCode: string;
  canBeSold: boolean;
  canBePurchased: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProductDetailDto extends ProductListItemDto {
  category?: ProductCategoryDto | null;
  categoryBreadcrumb?: string | null;
  baseUom?: UomDto | null;
  purchaseUom?: UomDto | null;
  createdById: string | null;
  updatedById: string | null;
}

export interface PaginatedProductsResponse {
  data: ProductListItemDto[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}
