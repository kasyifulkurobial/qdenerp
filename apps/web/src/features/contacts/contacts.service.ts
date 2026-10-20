import { apiClient } from '@/lib/api-client';
import type {
  ContactDetailDto,
  PaginatedContactsResponse,
} from '@nusa-erp/core-manifest';
import type {
  ContactsQueryParams,
  CreateContactPayload,
  UpdateContactPayload,
} from '@/stores/contacts';

export const contactsApiService = {
  async getContacts(params?: ContactsQueryParams): Promise<PaginatedContactsResponse> {
    const query = new URLSearchParams();
    if (params) {
      if (params.search) query.append('search', params.search);
      if (params.type) query.append('type', params.type);
      if (params.isCustomer !== undefined) query.append('isCustomer', String(params.isCustomer));
      if (params.isVendor !== undefined) query.append('isVendor', String(params.isVendor));
      if (params.isActive !== undefined) query.append('isActive', String(params.isActive));
      if (params.sortBy) query.append('sortBy', params.sortBy);
      if (params.sortOrder) query.append('sortOrder', params.sortOrder);
      if (params.page) query.append('page', String(params.page));
      if (params.limit) query.append('limit', String(params.limit));
    }

    const qs = query.toString();
    const endpoint = `/contacts${qs ? `?${qs}` : ''}`;
    return apiClient.get<PaginatedContactsResponse>(endpoint);
  },

  async getContactById(id: string): Promise<ContactDetailDto> {
    return apiClient.get<ContactDetailDto>(`/contacts/${id}`);
  },

  async createContact(payload: CreateContactPayload): Promise<ContactDetailDto> {
    return apiClient.post<ContactDetailDto>('/contacts', payload);
  },

  async updateContact(id: string, payload: UpdateContactPayload): Promise<ContactDetailDto> {
    return apiClient.put<ContactDetailDto>(`/contacts/${id}`, payload);
  },

  async archiveContact(id: string): Promise<{ success: boolean; message: string; isActive: boolean }> {
    return apiClient.post(`/contacts/${id}/archive`);
  },

  async restoreContact(id: string): Promise<{ success: boolean; message: string; isActive: boolean }> {
    return apiClient.post(`/contacts/${id}/restore`);
  },
};
