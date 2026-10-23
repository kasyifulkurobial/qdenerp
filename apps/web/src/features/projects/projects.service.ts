import { apiClient } from '@/lib/api-client';
import type {
  CompanyUserDto,
  PageResult,
  ProjectDetailDto,
  ProjectPage,
  ProjectPayload,
  ProjectStatus,
  ProjectTaskDto,
  ProjectTaskPayload,
  ProjectTaskStatus,
  TimeEntryDto,
  TimeEntryPayload,
} from '@nusa-erp/core-manifest';

function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') q.append(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const projectsApi = {
  getProjects: (params: { status?: ProjectStatus; customerId?: string; search?: string; page?: number; limit?: number } = {}) => apiClient.get<ProjectPage>(`/projects${qs({ ...params })}`),
  getProject: (id: string) => apiClient.get<ProjectDetailDto>(`/projects/${id}`),
  createProject: (payload: ProjectPayload) => apiClient.post<ProjectDetailDto>('/projects', payload),
  updateProject: (id: string, payload: ProjectPayload) => apiClient.put<ProjectDetailDto>(`/projects/${id}`, payload),
  addMilestone: (id: string, payload: { name: string; dueDate?: string | null }) => apiClient.post<ProjectDetailDto>(`/projects/${id}/milestones`, payload),
  updateMilestone: (milestoneId: string, payload: { name: string; dueDate?: string | null; completed: boolean }) => apiClient.put<ProjectDetailDto>(`/projects/milestones/${milestoneId}`, payload),
  getTasks: (projectId: string) => apiClient.get<ProjectTaskDto[]>(`/projects/${projectId}/tasks`),
  getMyTasks: () => apiClient.get<ProjectTaskDto[]>('/projects/tasks?assignee=me'),
  getTask: (id: string) => apiClient.get<ProjectTaskDto>(`/projects/tasks/${id}`),
  createTask: (projectId: string, payload: ProjectTaskPayload) => apiClient.post<ProjectTaskDto>(`/projects/${projectId}/tasks`, payload),
  updateTask: (id: string, payload: ProjectTaskPayload) => apiClient.put<ProjectTaskDto>(`/projects/tasks/${id}`, payload),
  moveTask: (id: string, version: number, status: ProjectTaskStatus, sortOrder: number) => apiClient.post<ProjectTaskDto>(`/projects/tasks/${id}/move`, { version, status, sortOrder }),
  getTimeEntries: (params: { projectId?: string; user?: 'me'; status?: TimeEntryDto['status']; page?: number; limit?: number } = {}) =>
    apiClient.get<PageResult<TimeEntryDto>>(`/projects/time-entries${qs({ ...params })}`),
  logTime: (projectId: string, payload: TimeEntryPayload) => apiClient.post<TimeEntryDto>(`/projects/${projectId}/time-entries`, payload),
  setTimeStatus: (id: string, version: number, status: 'APPROVED' | 'REJECTED') => apiClient.post<TimeEntryDto>(`/projects/time-entries/${id}/status`, { version, status }),
  getUsers: () => apiClient.get<CompanyUserDto[]>('/projects/users'),
  forContact: (contactId: string) => apiClient.get<{ count: number }>(`/projects/integrations/contacts/${contactId}`),
};
