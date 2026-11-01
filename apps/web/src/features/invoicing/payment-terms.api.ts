import { apiClient } from '@/lib/api-client';
import type {
  CreatePaymentTermDto,
  PaymentTermDto,
  UpdatePaymentTermDto,
} from '@nusa-erp/core-manifest';

export const paymentTermsApi = {
  list: (includeInactive = false) =>
    apiClient.get<PaymentTermDto[]>(`/payment-terms${includeInactive ? '?includeInactive=true' : ''}`),
  get: (id: string) =>
    apiClient.get<PaymentTermDto>(`/payment-terms/${id}`),
  create: (dto: CreatePaymentTermDto) =>
    apiClient.post<PaymentTermDto>('/payment-terms', dto),
  update: (id: string, dto: UpdatePaymentTermDto) =>
    apiClient.patch<PaymentTermDto>(`/payment-terms/${id}`, dto),
  delete: (id: string) =>
    apiClient.delete(`/payment-terms/${id}`),
};
