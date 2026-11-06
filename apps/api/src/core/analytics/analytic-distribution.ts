import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';

type Db = Prisma.TransactionClient | PrismaService;
export type Distribution = Record<string, number>;

/** Stored JSON -> distribution, tolerating null and malformed values */
export function readDistribution(value: Prisma.JsonValue | null | undefined): Distribution | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const out: Distribution = {};
  for (const [k, v] of Object.entries(value)) if (typeof v === 'number' && v > 0) out[k] = v;
  return Object.keys(out).length ? out : null;
}

/**
 * Validate an analytic distribution from the client: accounts must exist in the company and be active,
 * each percentage in (0, 100], and the percentages of one plan add up to at most 100.
 * Returns the cleaned value to store (null when empty).
 */
export async function validateDistribution(
  db: Db,
  tenantId: string,
  companyId: string,
  input: Distribution | null | undefined,
): Promise<Distribution | null> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const entries = Object.entries(input).filter(([, v]) => v !== null && v !== undefined);
  if (entries.length === 0) return null;
  for (const [, pct] of entries) {
    if (typeof pct !== 'number' || !Number.isFinite(pct) || pct <= 0 || pct > 100) {
      throw new BadRequestException('Analytic percentages must be between 0 and 100');
    }
  }
  const accounts = await db.analyticAccount.findMany({
    where: { id: { in: entries.map(([id]) => id) }, tenantId, companyId, isActive: true },
    select: { id: true, planId: true },
  });
  if (accounts.length !== entries.length) {
    throw new BadRequestException('An analytic account is missing, inactive, or belongs to another company');
  }
  const perPlan = new Map<string, number>();
  for (const a of accounts) perPlan.set(a.planId, (perPlan.get(a.planId) ?? 0) + input[a.id]!);
  for (const total of perPlan.values()) {
    if (total > 100.0001) throw new BadRequestException('The analytic percentages of one plan cannot exceed 100');
  }
  return Object.fromEntries(entries.map(([id, pct]) => [id, Math.round(pct * 100) / 100]));
}

/** Prisma JSON input for an optional distribution */
export function distributionJson(d: Distribution | null): Prisma.InputJsonValue | typeof Prisma.DbNull {
  return d ?? Prisma.DbNull;
}
