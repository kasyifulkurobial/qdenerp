import type { TaxIdType } from './tax-identity.js';

export type ContactType = 'PERSON' | 'COMPANY';

export interface ContactBankAccountDto {
  id?: string;
  bankName: string;
  accountNumber: string;
  accountHolder: string;
  branch?: string | null;
  isPrimary?: boolean;
}

export interface ContactAddressDto {
  id?: string;
  label: string;
  street: string;
  street2?: string | null;
  city: string;
  province: string;
  postalCode: string;
  countryCode?: string;
  isPrimary?: boolean;
}

export interface ContactListItemDto {
  id: string;
  companyId: string;
  type: ContactType;
  name: string;
  email?: string | null;
  phone?: string | null;
  mobile?: string | null;
  website?: string | null;
  parentContactId?: string | null;
  parentContactName?: string | null;
  isCustomer: boolean;
  isVendor: boolean;
  notes?: string | null;
  isActive: boolean;
  primaryCity?: string | null;
  /** Tax identity (Phase 17.1); numbers are stored as digits only */
  taxIdType: TaxIdType | null;
  taxIdNumber: string | null;
  nitku: string | null;
  isPkp: boolean;
  creditLimit?: string;
  bankAccounts?: ContactBankAccountDto[];
  createdAt: string;
  updatedAt: string;
}

export interface ContactDetailDto extends ContactListItemDto {
  parentContact?: {
    id: string;
    name: string;
    type?: ContactType;
  } | null;
  addresses: ContactAddressDto[];
  subContacts?: Array<{
    id: string;
    name: string;
    type: ContactType;
    email?: string | null;
    phone?: string | null;
    mobile?: string | null;
    isActive?: boolean;
  }>;
}

export interface PaginatedContactsResponse {
  data: ContactListItemDto[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}
