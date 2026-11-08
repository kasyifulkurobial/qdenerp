import { BadRequestException } from '@nestjs/common';

export type SortOrder = 'asc' | 'desc';

/**
 * Lists are sorted by the key a screen column sends (`customerName`), which is not always a database column
 * (`customerNameSnapshot`). Every list declares the keys it accepts and the column each one sorts by; anything else is a
 * 400, never an unchecked `orderBy` that ends in a server error.
 */
export function resolveOrderBy<T = Record<string, SortOrder>>(
  sortBy: string | undefined,
  sortOrder: string | undefined,
  allowed: Record<string, string>,
  fallbackKey: string,
): T {
  const key = sortBy || fallbackKey;
  const column = Object.prototype.hasOwnProperty.call(allowed, key) ? allowed[key] : undefined;
  if (!column) throw new BadRequestException(`Cannot sort by "${key}". Sort by one of: ${Object.keys(allowed).join(', ')}`);
  return { [column]: sortOrder === 'asc' ? 'asc' : 'desc' } as unknown as T;
}
