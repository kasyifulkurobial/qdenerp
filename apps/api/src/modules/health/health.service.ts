import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service';
import { SystemHealthResponse } from '@nusa-erp/core-manifest';

@Injectable()
export class HealthService {
  private readonly startTime = Date.now();

  constructor(private readonly prisma: PrismaService) {}

  async getHealth(): Promise<SystemHealthResponse> {
    const dbHealth = await this.prisma.checkHealth();
    const isOk = dbHealth.status === 'connected';

    return {
      status: isOk ? 'ok' : 'degraded',
      service: 'Nusa ERP Core API',
      version: '0.1.0',
      uptime: Math.floor((Date.now() - this.startTime) / 1000),
      timestamp: new Date().toISOString(),
      database: dbHealth,
      environment: process.env.NODE_ENV || 'development',
    };
  }
}
