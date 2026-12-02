import type { Prisma } from '@prisma/client';

/**
 * Serialises everything that changes the stock of a product or what it is worth (movements, holds, scrap, landed costs, revaluation,
 * a cost or category change of the product) per (company, product). One key for all of them: two locks with different keys would
 * not exclude each other. Keys are taken in sorted order so two callers cannot lock the same products in opposite order. Must run
 * inside a transaction (the lock is released at its end).
 *
 * Lock order everywhere: this lock first, then any row of the product (a product update, a valuation layer): code that updates the
 * product row before asking for the lock would deadlock with a stock posting that holds the lock and then updates the product.
 */
export async function lockStockOfProducts(tx: Prisma.TransactionClient, companyId: string, productIds: string[]): Promise<void> {
  const keys = Array.from(new Set(productIds)).sort();
  for (const productId of keys) {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`stock:${companyId}:${productId}`}, 0))::text AS locked`;
  }
}
