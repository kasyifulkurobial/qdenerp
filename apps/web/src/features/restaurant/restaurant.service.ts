import { apiClient } from '@/lib/api-client';
import type {
  CreateRestaurantOrderPayload,
  DiningAreaDto,
  KitchenTicketDto,
  KitchenTicketStatus,
  RestaurantLinesPayload,
  RestaurantOrderDetailDto,
  RestaurantOrderPage,
  RestaurantOrderStatus,
  RestaurantPayPayload,
  RestaurantSplitResultDto,
  RestaurantTableDto,
} from '@nusa-erp/core-manifest';

function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') q.append(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const restaurantApi = {
  getAreas: () => apiClient.get<DiningAreaDto[]>('/restaurant/areas'),
  createArea: (name: string) => apiClient.post<DiningAreaDto[]>('/restaurant/areas', { name }),
  getTables: () => apiClient.get<RestaurantTableDto[]>('/restaurant/tables'),
  createTable: (payload: { areaId: string; name: string; capacity: number }) => apiClient.post<RestaurantTableDto[]>('/restaurant/tables', payload),
  updateTable: (id: string, payload: { areaId: string; name: string; capacity: number; isActive: boolean }) => apiClient.put<RestaurantTableDto[]>(`/restaurant/tables/${id}`, payload),
  getOrders: (params: { status?: RestaurantOrderStatus; page?: number; limit?: number } = {}) => apiClient.get<RestaurantOrderPage>(`/restaurant/orders${qs({ ...params })}`),
  getOrder: (id: string) => apiClient.get<RestaurantOrderDetailDto>(`/restaurant/orders/${id}`),
  createOrder: (payload: CreateRestaurantOrderPayload) => apiClient.post<RestaurantOrderDetailDto>('/restaurant/orders', payload),
  setLines: (id: string, payload: RestaurantLinesPayload) => apiClient.put<RestaurantOrderDetailDto>(`/restaurant/orders/${id}/lines`, payload),
  send: (id: string, version: number, sendKey: string) => apiClient.post<RestaurantOrderDetailDto>(`/restaurant/orders/${id}/send`, { version, sendKey }),
  pay: (id: string, payload: RestaurantPayPayload) => apiClient.post<RestaurantOrderDetailDto>(`/restaurant/orders/${id}/pay`, payload),
  settle: (id: string) => apiClient.post<RestaurantOrderDetailDto>(`/restaurant/orders/${id}/settle`),
  transferTable: (id: string, version: number, tableId: string) => apiClient.post<RestaurantOrderDetailDto>(`/restaurant/orders/${id}/transfer`, { version, tableId }),
  split: (id: string, payload: { version: number; mode: 'LINES' | 'EQUAL'; lines?: Array<{ lineId: string; quantity: number }>; parts?: number }) =>
    apiClient.post<RestaurantSplitResultDto>(`/restaurant/orders/${id}/split`, payload),
  merge: (id: string, version: number, sourceId: string) => apiClient.post<RestaurantOrderDetailDto>(`/restaurant/orders/${id}/merge`, { version, sourceId }),
  cancel: (id: string, version: number, reason: string) => apiClient.post<RestaurantOrderDetailDto>(`/restaurant/orders/${id}/cancel`, { version, reason }),
  getKitchen: () => apiClient.get<KitchenTicketDto[]>('/restaurant/kitchen'),
  setTicketStatus: (id: string, version: number, status: Exclude<KitchenTicketStatus, 'QUEUED'>) => apiClient.post<KitchenTicketDto>(`/restaurant/tickets/${id}/status`, { version, status }),
  forPosOrder: (posOrderId: string) => apiClient.get<{ orderId: string | null; orderNumber: string | null; ticketCount: number }>(`/restaurant/integrations/pos-orders/${posOrderId}`),
};
