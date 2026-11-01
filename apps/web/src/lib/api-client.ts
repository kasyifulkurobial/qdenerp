/**
 * Nusa ERP Centralized API Client
 * Encapsulates fetch with base URL, HttpOnly cookie credentials, error normalization, and JSON serialization.
 */

export interface ApiClientConfig {
  baseUrl?: string;
  defaultHeaders?: Record<string, string>;
}

export class ApiError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: any,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export class ApiClient {
  private readonly baseUrl: string;

  constructor(config?: ApiClientConfig) {
    this.baseUrl =
      config?.baseUrl ||
      (import.meta.env.VITE_API_BASE_URL as string) ||
      'http://localhost:4000/api/v1';
  }

  private async request<T>(
    endpoint: string,
    options: RequestInit = {},
  ): Promise<T> {
    const url = endpoint.startsWith('http')
      ? endpoint
      : `${this.baseUrl}${endpoint.startsWith('/') ? '' : '/'}${endpoint}`;

    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...((options.headers as Record<string, string>) || {}),
    };

    // JSON bodies are strings; binary uploads (Blob) carry their own Content-Type
    if (typeof options.body === 'string' && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }

    try {
      const response = await fetch(url, {
        ...options,
        headers,
        credentials: 'include', // Always send HttpOnly session cookie
      });

      if (!response.ok) {
        let errorData: any = null;
        try {
          errorData = await response.json();
        } catch {
          // Response body was not JSON
        }

        const errorCode =
          errorData?.error?.code ||
          errorData?.error ||
          `HTTP_${response.status}`;
        const errorMessage =
          errorData?.error?.message ||
          errorData?.message ||
          response.statusText ||
          'The request could not be processed';

        throw new ApiError(
          response.status,
          errorCode,
          Array.isArray(errorMessage) ? errorMessage.join(', ') : errorMessage,
          errorData?.error?.details || errorData?.details,
        );
      }

      // Handle 204 No Content
      if (response.status === 204) {
        return null as unknown as T;
      }

      return (await response.json()) as T;
    } catch (err: any) {
      if (err instanceof ApiError) {
        throw err;
      }
      throw new ApiError(
        0,
        'NETWORK_ERROR',
        err.message || 'Cannot connect to the ERP server. Check your network connection.',
      );
    }
  }

  get<T>(endpoint: string, headers?: Record<string, string>): Promise<T> {
    return this.request<T>(endpoint, { method: 'GET', headers });
  }

  post<T>(endpoint: string, data?: any, headers?: Record<string, string>): Promise<T> {
    return this.request<T>(endpoint, {
      method: 'POST',
      body: data ? JSON.stringify(data) : undefined,
      headers,
    });
  }

  put<T>(endpoint: string, data?: any, headers?: Record<string, string>): Promise<T> {
    return this.request<T>(endpoint, {
      method: 'PUT',
      body: data ? JSON.stringify(data) : undefined,
      headers,
    });
  }

  patch<T>(endpoint: string, data?: any, headers?: Record<string, string>): Promise<T> {
    return this.request<T>(endpoint, {
      method: 'PATCH',
      body: data ? JSON.stringify(data) : undefined,
      headers,
    });
  }

  delete<T>(endpoint: string, headers?: Record<string, string>): Promise<T> {
    return this.request<T>(endpoint, { method: 'DELETE', headers });
  }

  /** Raw binary upload, e.g. an image sent as the request body with its own type. */
  putBinary<T>(endpoint: string, file: Blob, contentType: string): Promise<T> {
    return this.request<T>(endpoint, { method: 'PUT', body: file, headers: { 'Content-Type': contentType } });
  }
}

export const apiClient = new ApiClient();
