import { apiClient } from '@/lib/api-client';
import type {
  ActivityTypeDto,
  CreateActivityTypeDto,
  UpdateActivityTypeDto,
  RecordActivityDto,
  CreateRecordActivityDto,
  UpdateRecordActivityDto,
  MarkActivityDoneDto,
  ActivitySummaryDto,
  ChatterMessageDto,
  CreateChatterMessageDto,
  ChatterAttachmentDto,
  CreateChatterAttachmentDto,
  DocumentChatterFeedDto,
} from '@nusa-erp/core-manifest';

export const collaborationApi = {
  // Activity Types Master
  listActivityTypes: (includeInactive = false) =>
    apiClient.get<ActivityTypeDto[]>(`/activities/types${includeInactive ? '?includeInactive=true' : ''}`),
  getActivityType: (id: string) =>
    apiClient.get<ActivityTypeDto>(`/activities/types/${id}`),
  createActivityType: (dto: CreateActivityTypeDto) =>
    apiClient.post<ActivityTypeDto>('/activities/types', dto),
  updateActivityType: (id: string, dto: UpdateActivityTypeDto) =>
    apiClient.patch<ActivityTypeDto>(`/activities/types/${id}`, dto),
  deleteActivityType: (id: string) =>
    apiClient.delete(`/activities/types/${id}`),

  // Record Activities
  listActivities: (params?: {
    documentType?: string;
    documentId?: string;
    assignedToId?: string;
    status?: string;
    myOnly?: boolean;
  }) => {
    const q = new URLSearchParams();
    if (params?.documentType) q.set('documentType', params.documentType);
    if (params?.documentId) q.set('documentId', params.documentId);
    if (params?.assignedToId) q.set('assignedToId', params.assignedToId);
    if (params?.status) q.set('status', params.status);
    if (params?.myOnly !== undefined) q.set('myOnly', params.myOnly ? '1' : '0');
    const queryStr = q.toString() ? `?${q.toString()}` : '';
    return apiClient.get<RecordActivityDto[]>(`/activities${queryStr}`);
  },
  getActivitySummary: (myOnly = true) =>
    apiClient.get<ActivitySummaryDto>(`/activities/summary?myOnly=${myOnly ? '1' : '0'}`),
  createActivity: (dto: CreateRecordActivityDto) =>
    apiClient.post<RecordActivityDto>('/activities', dto),
  updateActivity: (id: string, dto: UpdateRecordActivityDto) =>
    apiClient.patch<RecordActivityDto>(`/activities/${id}`, dto),
  markActivityDone: (id: string, dto: MarkActivityDoneDto = {}) =>
    apiClient.post<{ activity: RecordActivityDto; nextActivityType?: ActivityTypeDto | null }>(
      `/activities/${id}/mark-done`,
      dto,
    ),
  cancelActivity: (id: string) =>
    apiClient.post<RecordActivityDto>(`/activities/${id}/cancel`),

  // Chatter Feed, Messages & Attachments
  getFeed: (documentType: string, documentId: string) =>
    apiClient.get<DocumentChatterFeedDto>(`/chatter/feed?documentType=${documentType}&documentId=${documentId}`),
  sendMessage: (dto: CreateChatterMessageDto) =>
    apiClient.post<ChatterMessageDto>('/chatter/messages', dto),
  uploadAttachment: (dto: CreateChatterAttachmentDto) =>
    apiClient.post<ChatterAttachmentDto>('/chatter/attachments', dto),
  getAttachment: (id: string) =>
    apiClient.get<ChatterAttachmentDto & { fileData: string }>(`/chatter/attachments/${id}`),
  deleteAttachment: (id: string) =>
    apiClient.delete(`/chatter/attachments/${id}`),
};
