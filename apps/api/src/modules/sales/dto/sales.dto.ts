import {
  IsObject,
  IsString,
  IsOptional,
  IsNotEmpty,
  IsNumber,
  IsInt,
  IsDateString,
  IsEnum,
  IsArray,
  ValidateNested,
  Min,
  Max,
  IsIn,
  IsUUID,
  IsBoolean,
  ArrayMaxSize,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { SalesOrderStatus } from '@prisma/client';
import { SALES_SORT } from '../sales-sort';

export class CreateSalesOrderLineDto {
  /** The line of the order this one edits (a confirmed order is edited line by line, so its documents keep pointing at the lines) */
  @IsOptional()
  @IsUUID('all', { message: 'Invalid order line ID' })
  id?: string;

  @IsOptional()
  @IsInt()
  sequence?: number;

  @IsOptional()
  @IsIn(['PRODUCT', 'SECTION', 'NOTE'])
  lineType?: 'PRODUCT' | 'SECTION' | 'NOTE';

  @IsOptional()
  @IsBoolean()
  isOptional?: boolean;

  @IsOptional()
  @IsUUID()
  productId?: string | null;

  @IsOptional()
  @IsString()
  productNameSnapshot?: string;

  @IsOptional()
  @IsString()
  description?: string | null;

  @IsOptional()
  @IsNumber({}, { message: 'Quantity must be a number' })
  @Type(() => Number)
  quantity?: number;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid unit of measure ID' })
  uomId?: string | null;

  @IsOptional()
  @IsNumber({}, { message: 'Unit price must be a number' })
  @Min(0, { message: 'Unit price cannot be negative' })
  @Type(() => Number)
  unitPrice?: number;

  @IsOptional()
  @IsNumber({}, { message: 'Cost price must be a number' })
  @Min(0, { message: 'Cost price cannot be negative' })
  @Type(() => Number)
  costPrice?: number;

  @IsOptional()
  @IsNumber({}, { message: 'Discount must be a percentage' })
  @Min(0, { message: 'Discount must be at least 0%' })
  @Max(100, { message: 'Discount must be at most 100%' })
  @Type(() => Number)
  discountPercent?: number = 0;

  /** PPN code of the line (Phase 17.2); null or absent = no tax */
  @IsOptional()
  @IsUUID('all', { message: 'Invalid tax code' })
  taxCodeId?: string | null;

  /** Analytic distribution { analyticAccountId: percent } (Phase 18.8) */
  @IsOptional()
  @IsObject({ message: 'Invalid analytic distribution' })
  analyticDistribution?: Record<string, number> | null;
}

export class CreateSalesOrderDto {
  @IsNotEmpty({ message: 'Customer is required' })
  @IsUUID('all', { message: 'Invalid customer ID' })
  customerId: string;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid CRM opportunity ID' })
  opportunityId?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid quotation template ID' })
  templateId?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid salesperson ID' })
  salespersonId?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid sales team ID' })
  teamId?: string | null;

  @IsOptional()
  @IsString()
  customerReference?: string | null;

  @IsOptional()
  @IsString()
  invoiceAddressSnapshot?: string | null;

  @IsOptional()
  @IsString()
  deliveryAddressSnapshot?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid payment term ID' })
  paymentTermId?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid pricelist ID' })
  priceListId?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid warehouse ID' })
  warehouseId?: string | null;

  @IsOptional()
  @IsDateString({}, { message: 'Invalid delivery date format' })
  deliveryDate?: string | null;

  @IsOptional()
  @IsString()
  sourceDocument?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid campaign ID' })
  utmCampaignId?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid medium ID' })
  utmMediumId?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid source ID' })
  utmSourceId?: string | null;

  @IsOptional()
  @IsArray()
  @IsUUID('all', { each: true })
  @ArrayMaxSize(50)
  tagIds?: string[];

  @IsOptional()
  @IsDateString({}, { message: 'Invalid quotation date format' })
  quotationDate?: string;

  @IsOptional()
  @IsDateString({}, { message: 'Invalid expiration date format' })
  expirationDate?: string | null;

  @IsOptional()
  @IsString()
  currencyCode?: string = 'IDR';

  @IsOptional()
  @IsString()
  notes?: string | null;

  @IsOptional()
  @IsString()
  termsAndConditions?: string | null;

  @IsOptional()
  @IsBoolean()
  isSubscription?: boolean;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid subscription plan ID' })
  subscriptionPlanId?: string | null;

  @IsArray({ message: 'Order lines must be an array' })
  @ValidateNested({ each: true })
  @Type(() => CreateSalesOrderLineDto)
  @ArrayMaxSize(500)
  lines: CreateSalesOrderLineDto[];
}

export class UpdateSalesOrderDto {
  /** The version the editor loaded; when given, an edit made on an older copy is refused (409) */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Version must be a whole number' })
  @Min(1)
  version?: number;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid customer ID' })
  customerId?: string;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid CRM opportunity ID' })
  opportunityId?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid quotation template ID' })
  templateId?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid salesperson ID' })
  salespersonId?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid sales team ID' })
  teamId?: string | null;

  @IsOptional()
  @IsString()
  customerReference?: string | null;

  @IsOptional()
  @IsString()
  invoiceAddressSnapshot?: string | null;

  @IsOptional()
  @IsString()
  deliveryAddressSnapshot?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid payment term ID' })
  paymentTermId?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid pricelist ID' })
  priceListId?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid warehouse ID' })
  warehouseId?: string | null;

  @IsOptional()
  @IsDateString({}, { message: 'Invalid delivery date format' })
  deliveryDate?: string | null;

  @IsOptional()
  @IsString()
  sourceDocument?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid campaign ID' })
  utmCampaignId?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid medium ID' })
  utmMediumId?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid source ID' })
  utmSourceId?: string | null;

  @IsOptional()
  @IsArray()
  @IsUUID('all', { each: true })
  @ArrayMaxSize(50)
  tagIds?: string[];

  @IsOptional()
  @IsDateString({}, { message: 'Invalid quotation date format' })
  quotationDate?: string;

  @IsOptional()
  @IsDateString({}, { message: 'Invalid expiration date format' })
  expirationDate?: string | null;

  @IsOptional()
  @IsString()
  currencyCode?: string;

  @IsOptional()
  @IsString()
  notes?: string | null;

  @IsOptional()
  @IsString()
  termsAndConditions?: string | null;

  @IsOptional()
  @IsBoolean()
  isSubscription?: boolean;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid subscription plan ID' })
  subscriptionPlanId?: string | null;

  @IsOptional()
  @IsArray({ message: 'Order lines must be an array' })
  @ValidateNested({ each: true })
  @Type(() => CreateSalesOrderLineDto)
  @ArrayMaxSize(500)
  lines?: CreateSalesOrderLineDto[];
}

export class CancelSalesOrderDto {
  @IsNotEmpty({ message: 'Cancellation reason is required' })
  @IsString({ message: 'Cancellation reason must be text' })
  reason: string;
}

export class QuerySalesOrderDto {
  @IsOptional()
  @IsEnum(SalesOrderStatus, { message: 'Invalid sales document status' })
  status?: SalesOrderStatus;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid customer ID' })
  customerId?: string;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid CRM opportunity ID' })
  opportunityId?: string;

  /** Only documents that came from a CRM opportunity ('true'/'false' in the query string; anything else is rejected) */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean({ message: 'fromOpportunity must be true or false' })
  fromOpportunity?: boolean;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid salesperson ID' })
  salespersonId?: string;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid sales team ID' })
  teamId?: string;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @IsOptional()
  @IsIn(Object.keys(SALES_SORT), { message: 'Cannot sort by this column' })
  sortBy?: string = 'createdAt';

  @IsOptional()
  @IsIn(['asc', 'desc'])
  sortOrder?: 'asc' | 'desc' = 'desc';

  @IsOptional()
  @IsIn(['NOTHING', 'TO_INVOICE', 'INVOICED', 'UPSELLING'])
  invoiceStatus?: 'NOTHING' | 'TO_INVOICE' | 'INVOICED' | 'UPSELLING';
}

export class CreateQuotationTemplateLineDto {
  @IsOptional()
  @IsInt()
  sequence?: number;

  @IsOptional()
  @IsIn(['PRODUCT', 'SECTION', 'NOTE'])
  lineType?: 'PRODUCT' | 'SECTION' | 'NOTE';

  @IsOptional()
  @IsUUID('all', { message: 'Invalid product ID' })
  productId?: string | null;

  @IsNotEmpty({ message: 'Line description/name is required' })
  @IsString()
  name: string;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  quantity?: number;

  @IsOptional()
  @IsUUID('all', { message: 'Invalid unit of measure ID' })
  uomId?: string | null;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  unitPrice?: number | null;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  discountPercent?: number;

  @IsOptional()
  @IsBoolean()
  isOptional?: boolean;
}

export class CreateQuotationTemplateDto {
  @IsNotEmpty({ message: 'Template name is required' })
  @IsString()
  name: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  validityDays?: number;

  @IsOptional()
  @IsString()
  notes?: string | null;

  @IsOptional()
  @IsString()
  termsAndConditions?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsInt()
  sequence?: number;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateQuotationTemplateLineDto)
  @ArrayMaxSize(500)
  lines?: CreateQuotationTemplateLineDto[];
}

export class UpdateQuotationTemplateDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  validityDays?: number;

  @IsOptional()
  @IsString()
  notes?: string | null;

  @IsOptional()
  @IsString()
  termsAndConditions?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsInt()
  sequence?: number;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateQuotationTemplateLineDto)
  @ArrayMaxSize(500)
  lines?: CreateQuotationTemplateLineDto[];
}

export class SendOrderEmailDto {
  @IsNotEmpty({ message: 'Recipient email is required' })
  @IsString()
  recipientEmail: string;

  @IsOptional()
  @IsString()
  recipientName?: string;

  @IsNotEmpty({ message: 'Subject is required' })
  @IsString()
  subject: string;

  @IsNotEmpty({ message: 'Email body is required' })
  @IsString()
  bodyText: string;

  @IsOptional()
  @IsBoolean()
  attachPdf?: boolean = true;
}


