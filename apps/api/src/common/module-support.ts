// Helpers shared by the optional modules (interactive-transaction limits, the store's business day, request hashes, yearly document numbers).
// They lived in the POS module, which made Manufacturing, Garment, Restaurant and Retail import POS for things that are not POS.
import { createHash } from 'crypto';
import type { Prisma } from '@prisma/client';

/** Short interactive transactions; stock locks are per product and held only for the checkout. */
export const TX = { timeout: 20000, maxWait: 10000 };

/** Business day and report grouping use the store's local time (WIB, no DST). */
export const BUSINESS_TZ = 'Asia/Jakarta';
const BUSINESS_OFFSET = '+07:00';

const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TZ, year: 'numeric', month: '2-digit', day: '2-digit' });

/** Local calendar day as YYYY-MM-DD. */
export function localDay(at: Date = new Date()): string {
  return dayFormat.format(at);
}

/** Journal entry date: the local business day stored as UTC midnight, like every other ledger date. */
export function ledgerDate(at: Date = new Date()): Date {
  return new Date(`${localDay(at)}T00:00:00.000Z`);
}

/** UTC instant at which a local business day starts. */
export function localDayStart(day: string): Date {
  return new Date(`${day}T00:00:00${BUSINESS_OFFSET}`);
}

export function addDays(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Stable hash of a request body, to tell an idempotent retry from a different request reusing the key. */
export function requestHash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export const CONCURRENCY = 'The data was changed by another process. Reload and try again.';

/**
 * Company-wide yearly sequence (same table as other documents), e.g. POS/2026/000123.
 * A single INSERT … ON CONFLICT so concurrent first numbers of a year cannot abort the caller's transaction.
 */
export async function nextDocumentNumber(tx: Prisma.TransactionClient, tenantId: string, companyId: string, type: string, prefix: string): Promise<string> {
  const year = Number(localDay().slice(0, 4));
  const rows = await tx.$queryRaw<Array<{ lastNumber: number }>>`
    INSERT INTO core_document_sequences (id, "tenantId", "companyId", type, year, "lastNumber", "createdAt", "updatedAt")
    VALUES (gen_random_uuid()::text, ${tenantId}, ${companyId}, ${type}, ${year}, 1, now(), now())
    ON CONFLICT ("companyId", type, year) DO UPDATE SET "lastNumber" = core_document_sequences."lastNumber" + 1, "updatedAt" = now()
    RETURNING "lastNumber"`;
  return `${prefix}/${year}/${String(rows[0]!.lastNumber).padStart(6, '0')}`;
}
