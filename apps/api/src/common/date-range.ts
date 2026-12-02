/**
 * Business days are Jakarta days (UTC+7, as in the tax and invoicing code). A filter "from 2026-11-01 to 2026-11-30" covers
 * every instant of those two days: reading the end as midnight dropped everything that happened on the last day, and reading
 * the start as UTC midnight dropped the first seven hours of the first one.
 */
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const OFFSET = '+07:00';

/** First instant of the day in `value` (a date only), or the instant itself when it already has a time. */
export function startOfLocalDay(value: string | Date): Date {
  if (value instanceof Date) return new Date(localKey(value) + `T00:00:00.000${OFFSET}`);
  return DAY.test(value) ? new Date(`${value}T00:00:00.000${OFFSET}`) : new Date(value);
}

/** Last instant of the day in `value` (a date only), or the instant itself when it already has a time. */
export function endOfLocalDay(value: string | Date): Date {
  if (value instanceof Date) return new Date(localKey(value) + `T23:59:59.999${OFFSET}`);
  return DAY.test(value) ? new Date(`${value}T23:59:59.999${OFFSET}`) : new Date(value);
}

/** YYYY-MM-DD of an instant in Jakarta */
function localKey(d: Date): string {
  return new Date(d.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
}

/**
 * The Jakarta calendar day of an instant, as a date-only value (UTC midnight of that day). Ledger dates are stored this way, so a
 * posting made at 03:00 on the 1st (Jakarta) belongs to the 1st: its period, its lock and its reports are the ones of the 1st, not
 * of the previous UTC day. A date that is already date-only comes back unchanged.
 */
export function jakartaDay(value: Date = new Date()): Date {
  return new Date(`${localKey(value)}T00:00:00.000Z`);
}
