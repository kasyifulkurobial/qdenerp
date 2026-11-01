import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export interface AuditLogInput {
  tenantId: string;
  companyId?: string | null;
  userId?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  payload?: Record<string, any> | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

const SENSITIVE_KEYS = new Set([
  'password',
  'passwordhash',
  'token',
  'tokenhash',
  'secret',
  'credential',
  'refreshtoken',
]);

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Sanitize payload to strip all secrets and sensitive parameters
   */
  private sanitizePayload(data: any): any {
    if (!data || typeof data !== 'object') return data;
    if (Array.isArray(data)) return data.map((item) => this.sanitizePayload(item));

    const cleaned: Record<string, any> = {};
    for (const [key, value] of Object.entries(data)) {
      if (SENSITIVE_KEYS.has(key.toLowerCase())) {
        cleaned[key] = '[REDACTED]';
      } else if (typeof value === 'object' && value !== null) {
        cleaned[key] = this.sanitizePayload(value);
      } else {
        cleaned[key] = value;
      }
    }
    return cleaned;
  }

  /**
   * Asynchronously record an administrative or security audit event
   */
  async log(event: AuditLogInput): Promise<void> {
    try {
      const sanitizedPayload = event.payload ? this.sanitizePayload(event.payload) : undefined;

      await this.prisma.auditLog.create({
        data: {
          tenantId: event.tenantId,
          companyId: event.companyId || null,
          userId: event.userId || null,
          action: event.action,
          entity: event.entity,
          entityId: event.entityId || null,
          payload: sanitizedPayload,
          ipAddress: event.ipAddress || null,
          userAgent: event.userAgent ? event.userAgent.slice(0, 500) : null,
        },
      });
    } catch (err: any) {
      // Audit failure should never crash the main transaction, but log an error
      this.logger.error(`Failed to record audit log: ${err.message}`, err.stack);
    }
  }
}

/** Names of the DTO fields the request actually sent (class fields the client left out are undefined). */
export function providedFields(dto: object): string[] {
  return Object.entries(dto).filter(([, v]) => v !== undefined).map(([k]) => k);
}
