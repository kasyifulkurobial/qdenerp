// =============================================================
// UMKM BUSINESS APPLICATION CONTRACTS (Phase 14)
// Product variants (shared Products extension), Retail price lists, Restaurant, Garment, Service Projects.
// Amounts: decimal strings (2 dp). Quantities: decimal strings (4 dp).
// =============================================================
import type { PageResult } from './accounting.js';

// -------------------------------------------------------------
// PRODUCT VARIANTS
// -------------------------------------------------------------

export interface ProductAttributeValueDto {
  id: string;
  name: string;
  code: string;
  sequence: number;
  priceExtra?: string;
}

export interface ProductAttributeDto {
  id: string;
  name: string;
  sequence: number;
  values: ProductAttributeValueDto[];
}

export interface VariantDto {
  productId: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  isActive: boolean;
  salePrice: string;
  values: Array<{ attributeId: string; attributeName: string; valueId: string; valueName: string }>;
  /** Base-unit on-hand across internal locations; null when Inventory is not installed or for services. */
  onHand: string | null;
}

export interface ProductTemplateListItemDto {
  id: string;
  name: string;
  skuPrefix: string;
  productType: 'GOODS' | 'SERVICE';
  categoryName: string | null;
  salePrice: string;
  isActive: boolean;
  attributeNames: string[];
  variantCount: number;
}

export interface ProductTemplateDetailDto extends ProductTemplateListItemDto {
  categoryId: string | null;
  baseUomId: string;
  baseUomName: string;
  purchasePrice: string;
  purchasePolicy?: 'ORDERED' | 'RECEIVED';
  salesInvoicePolicy?: 'ORDERED' | 'DELIVERED';
  trackingMethod?: 'NONE' | 'LOT' | 'SERIAL';
  attributes: ProductAttributeDto[];
  variants: VariantDto[];
}

export interface CreateTemplatePayload {
  name: string;
  skuPrefix: string;
  productType: 'GOODS' | 'SERVICE';
  categoryId?: string | null;
  baseUomId: string;
  salePrice: number;
  purchasePrice: number;
  purchasePolicy?: 'ORDERED' | 'RECEIVED';
  salesInvoicePolicy?: 'ORDERED' | 'DELIVERED';
  trackingMethod?: 'NONE' | 'LOT' | 'SERIAL';
  attributeIds: string[];
}

export interface UpdateTemplatePayload {
  name?: string;
  skuPrefix?: string;
  categoryId?: string | null;
  salePrice?: number;
  purchasePrice?: number;
  purchasePolicy?: 'ORDERED' | 'RECEIVED';
  salesInvoicePolicy?: 'ORDERED' | 'DELIVERED';
  trackingMethod?: 'NONE' | 'LOT' | 'SERIAL';
  isActive?: boolean;
}

export interface UpdateAttributePayload {
  name?: string;
  sequence?: number;
}

export interface UpdateAttributeValuePayload {
  name?: string;
  code?: string;
  sequence?: number;
  priceExtra?: number;
}

export interface GenerateVariantsPayload {
  /** Values selected per attribute; the server builds their combinations (bounded). */
  selections: Array<{ attributeId: string; valueIds: string[] }>;
}

export interface GenerateVariantsResult {
  created: number;
  skipped: number;
  template: ProductTemplateDetailDto;
}

/** Variant membership of a product (Products detail Smart Button). */
export interface ProductVariantInfoDto {
  templateId: string | null;
  templateName: string | null;
  siblingCount: number;
  values: string[];
}

// -------------------------------------------------------------
// RETAIL
// -------------------------------------------------------------

export interface PriceListItemDto {
  id: string;
  productId: string | null;
  productName: string | null;
  templateId: string | null;
  templateName: string | null;
  minQuantity?: number | string | null;
  fixedPrice: string | null;
  discountPercent: string | null;
}

export interface PriceListDto {
  id: string;
  name: string;
  currencyCode: string;
  registerId: string | null;
  registerName: string | null;
  priority: number;
  startDate: string | null;
  endDate: string | null;
  isActive: boolean;
  version: number;
  itemCount: number;
  items?: PriceListItemDto[];
}

export interface PriceListPayload {
  name: string;
  registerId?: string | null;
  priority: number;
  startDate?: string | null;
  endDate?: string | null;
  isActive: boolean;
  version?: number;
  items: Array<{ productId?: string | null; templateId?: string | null; minQuantity?: number | null; fixedPrice?: number | null; discountPercent?: number | null }>;
}

export interface ResolvedPriceDto {
  productId: string;
  basePrice: string;
  price: string;
  priceListId: string | null;
  priceListName: string | null;
  rule: 'MASTER' | 'PRODUCT_FIXED' | 'PRODUCT_DISCOUNT' | 'TEMPLATE_FIXED' | 'TEMPLATE_DISCOUNT';
}

export interface RetailCatalogItemDto {
  productId: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  templateId: string | null;
  templateName: string | null;
  variantLabel: string | null;
  categoryName: string | null;
  basePrice: string;
  price: string;
  priceListName: string | null;
  onHand: string | null;
}

// -------------------------------------------------------------
// RESTAURANT
// -------------------------------------------------------------

export type RestaurantOrderType = 'DINE_IN' | 'TAKEAWAY';
export type RestaurantOrderStatus = 'OPEN' | 'PAID' | 'CANCELLED';
export type KitchenTicketStatus = 'QUEUED' | 'PREPARING' | 'READY' | 'SERVED' | 'CANCELLED';

export interface DiningAreaDto {
  id: string;
  name: string;
  sequence: number;
  isActive: boolean;
}

export interface RestaurantTableDto {
  id: string;
  areaId: string;
  areaName: string;
  name: string;
  capacity: number;
  isActive: boolean;
  version: number;
  activeOrder: { id: string; orderNumber: string; guestCount: number; openedAt: string } | null;
}

export interface RestaurantOrderLineDto {
  id: string;
  productId: string;
  productName: string;
  productType: 'GOODS' | 'SERVICE';
  unitPrice: string;
  quantity: string;
  sentQuantity: string;
  note: string | null;
}

export interface KitchenTicketDto {
  id: string;
  ticketNumber: string;
  orderId: string;
  orderNumber: string;
  tableName: string | null;
  orderType: RestaurantOrderType;
  status: KitchenTicketStatus;
  version: number;
  createdAt: string;
  updatedAt: string;
  lines: Array<{ productName: string; quantity: string; note: string | null }>;
}

export interface RestaurantOrderListItemDto {
  id: string;
  orderNumber: string;
  type: RestaurantOrderType;
  status: RestaurantOrderStatus;
  tableName: string | null;
  guestCount: number;
  customerName: string | null;
  registerName: string;
  estimatedTotal: string;
  createdAt: string;
}

export interface RestaurantOrderDetailDto extends RestaurantOrderListItemDto {
  tableId: string | null;
  registerId: string;
  version: number;
  posOrderId: string | null;
  posOrderNumber: string | null;
  posOrderStatus: string | null;
  cancelReason: string | null;
  paidAt: string | null;
  lines: RestaurantOrderLineDto[];
  tickets: KitchenTicketDto[];
}

export interface CreateRestaurantOrderPayload {
  type: RestaurantOrderType;
  registerId: string;
  tableId?: string | null;
  guestCount?: number;
  customerName?: string | null;
}

export interface RestaurantLinesPayload {
  version: number;
  lines: Array<{ id?: string; productId: string; quantity: number; note?: string | null }>;
}

export interface RestaurantPayPayload {
  version: number;
  sessionId: string;
  customerId?: string | null;
  couponCode?: string | null;
  loyaltyPointsSpent?: number;
  payments: Array<{ paymentMethodId: string; amount: number; reference?: string | null; verified?: boolean }>;
}

// -------------------------------------------------------------
// GARMENT
// -------------------------------------------------------------

export type GarmentWorkOrderStatus = 'DRAFT' | 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';

export interface GarmentModelListItemDto {
  id: string;
  code: string;
  name: string;
  templateId: string;
  templateName: string;
  sizeAttributeName: string;
  colorAttributeName: string | null;
  variantCount: number;
  isActive: boolean;
}

export interface GarmentMatrixDto {
  sizes: Array<{ valueId: string; name: string }>;
  /** One row per colour; a single row with valueId null when the model has no colour attribute. */
  colors: Array<{ valueId: string | null; name: string }>;
  /** Variant per (colour, size); null when that combination has not been generated. */
  cells: Array<{ colorValueId: string | null; sizeValueId: string; productId: string | null; sku: string | null; salePrice: string | null }>;
}

export interface GarmentModelDetailDto extends GarmentModelListItemDto {
  sizeAttributeId: string;
  colorAttributeId: string | null;
  notes: string | null;
  matrix: GarmentMatrixDto;
  salesOrders: Array<{ id: string; documentNumber: string | null; status: string; createdAt: string }>;
  workOrderCount: number;
}

export interface GarmentModelPayload {
  code: string;
  name: string;
  templateId: string;
  sizeAttributeId: string;
  colorAttributeId?: string | null;
  notes?: string | null;
}

export interface GarmentMatrixOrderPayload {
  requestKey: string;
  customerId: string;
  notes?: string | null;
  cells: Array<{ productId: string; quantity: number }>;
  /** Optional unit price per size value (overrides the variant's sale price for that size). */
  sizePrices?: Array<{ sizeValueId: string; unitPrice: number }>;
}

export interface GarmentMatrixOrderResult {
  salesOrderId: string;
  documentNumber: string | null;
  totalQuantity: string;
  totalAmount: string;
}

export interface GarmentWorkOrderListItemDto {
  id: string;
  number: string;
  modelName: string;
  status: GarmentWorkOrderStatus;
  salesOrderId: string | null;
  salesOrderNumber: string | null;
  responsibleName: string | null;
  dueDate: string | null;
  plannedQuantity: string;
  completedQuantity: string;
  version: number;
}

export interface GarmentWorkOrderDetailDto extends GarmentWorkOrderListItemDto {
  modelId: string;
  responsibleId: string | null;
  notes: string | null;
  completedAt: string | null;
  lines: Array<{ id: string; productId: string; productName: string; sku: string | null; plannedQuantity: string; completedQuantity: string }>;
  logs: Array<{ id: string; note: string; userName: string | null; createdAt: string; quantities: Record<string, string> | null }>;
}

export interface GarmentWorkOrderPayload {
  modelId: string;
  salesOrderId?: string | null;
  responsibleId?: string | null;
  dueDate?: string | null;
  notes?: string | null;
  lines: Array<{ productId: string; plannedQuantity: number }>;
}

// -------------------------------------------------------------
// SERVICE PROJECTS
// -------------------------------------------------------------

export type ProjectStatus = 'DRAFT' | 'ACTIVE' | 'ON_HOLD' | 'COMPLETED' | 'CANCELLED';
export type ProjectTaskStatus = 'TODO' | 'IN_PROGRESS' | 'REVIEW' | 'DONE';
export type ProjectTaskPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
export type TimeEntryStatus = 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED';

export interface ProjectListItemDto {
  id: string;
  number: string;
  title: string;
  customerId: string;
  customerName: string;
  status: ProjectStatus;
  ownerName: string | null;
  startDate: string | null;
  dueDate: string | null;
  taskCount: number;
  doneTaskCount: number;
  /** done tasks / all tasks, 0–100. */
  progress: number;
}

export interface ProjectDetailDto extends ProjectListItemDto {
  description: string | null;
  ownerId: string | null;
  salesOrderId: string | null;
  salesOrderNumber: string | null;
  invoiceCount: number | null;
  version: number;
  loggedMinutes: number;
  approvedMinutes: number;
  milestones: Array<{ id: string; name: string; dueDate: string | null; completedAt: string | null; taskCount: number; doneTaskCount: number }>;
}

export interface ProjectPayload {
  customerId: string;
  title: string;
  description?: string | null;
  status?: ProjectStatus;
  startDate?: string | null;
  dueDate?: string | null;
  ownerId?: string | null;
  salesOrderId?: string | null;
  version?: number;
}

export interface ProjectTaskDto {
  id: string;
  projectId: string;
  title: string;
  description: string | null;
  status: ProjectTaskStatus;
  priority: ProjectTaskPriority;
  assigneeId: string | null;
  assigneeName: string | null;
  milestoneId: string | null;
  milestoneName: string | null;
  dueDate: string | null;
  sortOrder: number;
  completedAt: string | null;
  version: number;
  loggedMinutes: number;
}

export interface ProjectTaskPayload {
  title: string;
  description?: string | null;
  status?: ProjectTaskStatus;
  priority?: ProjectTaskPriority;
  assigneeId?: string | null;
  milestoneId?: string | null;
  dueDate?: string | null;
  version?: number;
}

export interface TimeEntryDto {
  id: string;
  projectId: string;
  taskId: string | null;
  taskTitle: string | null;
  userId: string;
  userName: string;
  date: string;
  minutes: number;
  description: string;
  billable: boolean;
  status: TimeEntryStatus;
  approvedByName: string | null;
  version: number;
}

export interface TimeEntryPayload {
  idempotencyKey: string;
  taskId?: string | null;
  date: string;
  minutes: number;
  description: string;
  billable: boolean;
}

export interface CompanyUserDto {
  id: string;
  fullName: string;
}

export type ProjectPage = PageResult<ProjectListItemDto>;
export type GarmentWorkOrderPage = PageResult<GarmentWorkOrderListItemDto>;
export type RestaurantOrderPage = PageResult<RestaurantOrderListItemDto>;

/** A bill split in two or more orders; each one is charged on its own and prints its own receipt. */
export interface RestaurantSplitResultDto {
  order: RestaurantOrderDetailDto;
  created: Array<{ id: string; orderNumber: string }>;
}
