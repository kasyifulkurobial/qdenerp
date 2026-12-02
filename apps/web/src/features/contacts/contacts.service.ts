import { apiClient } from '@/lib/api-client';
import type {
  ContactDetailDto,
  ContactDuplicateDto,
  ContactMergeResultDto,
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
      if (params.tagId) query.append('tagId', params.tagId);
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

  /** Active contacts with the same email, tax number or name (a warning while a contact is entered) */
  async findDuplicates(params: { email?: string; taxIdNumber?: string; name?: string; excludeId?: string }): Promise<ContactDuplicateDto[]> {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (value && value.trim()) query.append(key, value.trim());
    if (query.size === 0) return [];
    return apiClient.get<ContactDuplicateDto[]>(`/contacts/duplicates?${query.toString()}`);
  },

  /** Merge duplicates into a contact: they are archived and their records move to it */
  async mergeContacts(targetId: string, sourceIds: string[]): Promise<ContactMergeResultDto> {
    return apiClient.post<ContactMergeResultDto>(`/contacts/${targetId}/merge`, { sourceIds });
  },

  async getContactById(id: string): Promise<ContactDetailDto> {
    return apiClient.get<ContactDetailDto>(`/contacts/${id}`);
  },

  async createContact(payload: CreateContactPayload): Promise<ContactDetailDto> {
    return apiClient.post<ContactDetailDto>('/contacts', payload);
  },

  async updateContact(id: string, payload: UpdateContactPayload): Promise<ContactDetailDto> {
    return apiClient.patch<ContactDetailDto>(`/contacts/${id}`, payload);
  },

  async archiveContact(id: string): Promise<{ success: boolean; message: string; isActive: boolean }> {
    return apiClient.post(`/contacts/${id}/archive`);
  },

  async restoreContact(id: string): Promise<{ success: boolean; message: string; isActive: boolean }> {
    return apiClient.post(`/contacts/${id}/restore`);
  },
};
