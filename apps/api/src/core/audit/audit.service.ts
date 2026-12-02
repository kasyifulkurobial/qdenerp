import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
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

/** Keys that carry a secret under any spelling (newPassword, accessToken, apiKey, client_secret ...) */
const SENSITIVE_PATTERN = /password|passwd|token|secret|credential|api[-_]?key|private[-_]?key/i;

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
      if (SENSITIVE_KEYS.has(key.toLowerCase()) || SENSITIVE_PATTERN.test(key)) {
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
   * Record an event INSIDE the transaction of the change it describes. Unlike `log`, a failure is not swallowed: the transaction rolls
   * back, so a permission, ledger or tax-document change never commits without its trace (and a rolled-back change leaves none).
   * Use it for the actions whose repudiation matters; `log` stays for the rest.
   */
  async logIn(tx: Prisma.TransactionClient, event: AuditLogInput): Promise<void> {
    await tx.auditLog.create({
      data: {
        tenantId: event.tenantId,
        companyId: event.companyId || null,
        userId: event.userId || null,
        action: event.action,
        entity: event.entity,
        entityId: event.entityId || null,
        payload: event.payload ? this.sanitizePayload(event.payload) : undefined,
        ipAddress: event.ipAddress || null,
        userAgent: event.userAgent ? event.userAgent.slice(0, 500) : null,
      },
    });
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

/**
 * What changed, from what to what: `{ before, after }` for the listed keys whose value differs (compared as text, so Decimals, dates and
 * strings of the same value are equal). Put it in an audit payload so a change of a tax identity, a rate, a price or a role can be
 * reconstructed, not only its new value.
 */
export function changesOf(before: Record<string, unknown>, after: Record<string, unknown>, keys: string[]): { before: Record<string, unknown>; after: Record<string, unknown> } {
  const text = (v: unknown) => (v === undefined || v === null ? null : v instanceof Date ? v.toISOString() : String(v));
  const out = { before: {} as Record<string, unknown>, after: {} as Record<string, unknown> };
  for (const k of keys) {
    if (after[k] === undefined) continue;
    if (text(before[k]) === text(after[k])) continue;
    out.before[k] = text(before[k]);
    out.after[k] = text(after[k]);
  }
  return out;
}
