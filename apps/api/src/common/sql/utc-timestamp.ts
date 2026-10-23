import { Prisma } from '@prisma/client';

/**
 * Binds a Date in raw SQL as a UTC wall-clock `timestamp`. Prisma stores DateTime columns as
 * `timestamp` holding UTC; a bare Date parameter binds as `timestamptz` and would be shifted by
 * the database session timezone when compared.
 */
export function utcTimestamp(d: Date): Prisma.Sql {
  return Prisma.sql`${d.toISOString().replace('Z', '')}::timestamp`;
}
