export interface DatabaseHealth {
  status: 'connected' | 'disconnected' | 'error';
  latencyMs?: number;
  message?: string;
}

export interface SystemHealthResponse {
  status: 'ok' | 'degraded' | 'down';
  service: string;
  version: string;
  uptime: number;
  timestamp: string;
  database: DatabaseHealth;
  environment: string;
}
