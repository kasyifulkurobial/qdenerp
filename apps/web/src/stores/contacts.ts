import type { TaxIdType } from '@nusa-erp/core-manifest';
import { defineStore } from 'pinia';
import { ref } from 'vue';
import type {
  ContactAddressType,
  ContactType,
  ContactListItemDto,
  ContactDetailDto,
  ContactBankAccountDto,
  PaginatedContactsResponse,
} from '@nusa-erp/core-manifest';
import { contactsApiService } from '@/features/contacts/contacts.service';

export interface ContactsQueryParams {
  search?: string;
  tagId?: string;
  type?: ContactType;
  isCustomer?: boolean;
  isVendor?: boolean;
  isActive?: boolean;
  sortBy?: 'name' | 'createdAt' | 'updatedAt' | 'type';
  sortOrder?: 'asc' | 'desc';
  page?: number;
  limit?: number;
}

export interface ExtraAddressPayload {
  type: ContactAddressType;
  label: string;
  street: string;
  street2?: string;
  city: string;
  province?: string;
  postalCode?: string;
  countryCode?: string;
}

export interface CreateContactPayload {
  tagIds?: string[];
  /** Further addresses (invoice, delivery, other) besides the main one */
  extraAddresses?: ExtraAddressPayload[];
  type: ContactType;
  name: string;
  email?: string;
  phone?: string;
  mobile?: string;
  website?: string;
  parentContactId?: string;
  isCustomer?: boolean;
  isVendor?: boolean;
  notes?: string;
  /** Tax identity (Phase 17.1); null clears it */
  taxIdType?: TaxIdType | null;
  taxIdNumber?: string | null;
  nitku?: string | null;
  isPkp?: boolean;
  creditLimit?: number;
  bankAccounts?: ContactBankAccountDto[];
  address?: {
    label: string;
    street: string;
    street2?: string;
    city: string;
    province?: string;
    postalCode?: string;
    countryCode?: string;
    isPrimary?: boolean;
  };
}

export interface UpdateContactPayload {
  tagIds?: string[];
  extraAddresses?: ExtraAddressPayload[];
  type?: ContactType;
  name?: string;
  /** null clears the value (leaving a field out keeps it) */
  email?: string | null;
  phone?: string | null;
  mobile?: string | null;
  website?: string | null;
  parentContactId?: string | null;
  isCustomer?: boolean;
  isVendor?: boolean;
  notes?: string | null;
  /** Tax identity (Phase 17.1); null clears it */
  taxIdType?: TaxIdType | null;
  taxIdNumber?: string | null;
  nitku?: string | null;
  isPkp?: boolean;
  creditLimit?: number;
  bankAccounts?: ContactBankAccountDto[];
  address?: {
    label: string;
    street: string;
    street2?: string;
    city: string;
    province?: string;
    postalCode?: string;
    countryCode?: string;
    isPrimary?: boolean;
  };
}

export const useContactsStore = defineStore('contacts', () => {
  const contacts = ref<ContactListItemDto[]>([]);
  const currentContact = ref<ContactDetailDto | null>(null);
  const companyOptions = ref<{ id: string; name: string }[]>([]);
  const total = ref<number>(0);
  const page = ref<number>(1);
  const limit = ref<number>(20);
  const totalPages = ref<number>(1);
  const isLoading = ref<boolean>(false);
  const isSaving = ref<boolean>(false);
  const error = ref<string | null>(null);

  /**
   * Fetch contacts list with server-side filters and pagination
   */
  async function fetchContacts(params: ContactsQueryParams = {}): Promise<void> {
    isLoading.value = true;
    error.value = null;

    try {
      const result: PaginatedContactsResponse = await contactsApiService.getContacts(params);
      contacts.value = result.data;
      total.value = result.total;
      page.value = result.page;
      limit.value = result.limit;
      totalPages.value = result.totalPages;
    } catch (err: any) {
      error.value = err.message || 'Could not load contacts.';
    } finally {
      isLoading.value = false;
    }
  }

  /**
   * Fetch single contact detail by ID
   */
  async function fetchContactDetail(id: string): Promise<ContactDetailDto | null> {
    isLoading.value = true;
    error.value = null;

    try {
      const contact = await contactsApiService.getContactById(id);
      currentContact.value = contact;
      return contact;
    } catch (err: any) {
      error.value = err.message || 'The contact was not found.';
      return null;
    } finally {
      isLoading.value = false;
    }
  }

  /**
   * Fetch parent company options for dropdown
   */
  async function fetchCompanyOptions(): Promise<void> {
    try {
      const result = await contactsApiService.getContacts({
        type: 'COMPANY',
        isActive: true,
        limit: 100,
      });
      companyOptions.value = result.data.map((c) => ({ id: c.id, name: c.name }));
    } catch {
      companyOptions.value = [];
    }
  }

  /**
   * Create a new contact
   */
  async function createContact(payload: CreateContactPayload): Promise<{ success: boolean; contact?: ContactDetailDto; message?: string }> {
    isSaving.value = true;
    error.value = null;

    try {
      const contact = await contactsApiService.createContact(payload);
      return { success: true, contact };
    } catch (err: any) {
      const msg = err.message || 'Could not save the contact.';
      return { success: false, message: msg };
    } finally {
      isSaving.value = false;
    }
  }

  /**
   * Update an existing contact
   */
  async function updateContact(id: string, payload: UpdateContactPayload): Promise<{ success: boolean; contact?: ContactDetailDto; message?: string }> {
    isSaving.value = true;
    error.value = null;

    try {
      const contact = await contactsApiService.updateContact(id, payload);
      if (currentContact.value?.id === id) {
        currentContact.value = contact;
      }
      return { success: true, contact };
    } catch (err: any) {
      const msg = err.message || 'Could not update the contact.';
      return { success: false, message: msg };
    } finally {
      isSaving.value = false;
    }
  }

  /**
   * Archive contact
   */
  async function archiveContact(id: string): Promise<{ success: boolean; message?: string }> {
    try {
      await contactsApiService.archiveContact(id);
      return { success: true };
    } catch (err: any) {
      return { success: false, message: err.message || 'Could not archive the contact.' };
    }
  }

  /**
   * Restore archived contact
   */
  async function restoreContact(id: string): Promise<{ success: boolean; message?: string }> {
    try {
      await contactsApiService.restoreContact(id);
      return { success: true };
    } catch (err: any) {
      return { success: false, message: err.message || 'Could not restore the contact.' };
    }
  }

  return {
    contacts,
    currentContact,
    companyOptions,
    total,
    page,
    limit,
    totalPages,
    isLoading,
    isSaving,
    error,
    fetchContacts,
    fetchContactDetail,
    fetchCompanyOptions,
    createContact,
    updateContact,
    archiveContact,
    restoreContact,
  };
});
