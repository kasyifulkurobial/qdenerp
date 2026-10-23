import { LICENSE_EXPIRY_WARNING_DAYS, type LicensePayload, type LicenseState } from '@nusa-erp/core-manifest';

const DAY = 86_400_000;

export interface LicenseTimeline {
  state: Extract<LicenseState, 'ACTIVE' | 'EXPIRING' | 'GRACE_PERIOD' | 'EXPIRED' | 'INVALID'>;
  graceEndsAt: number;
  daysRemaining: number;
  graceDaysRemaining: number | null;
}

/**
 * Lifecycle of a verified license at `now`. Grace starts exactly at expiresAt and ends (exclusive) at
 * expiresAt + gracePeriodDays × 24 h; it only exists when the signed license grants it.
 * A license that is not valid yet is INVALID (activation refuses those, so this only happens for stored data).
 */
export function resolveTimeline(payload: LicensePayload, now: number): LicenseTimeline {
  const validFrom = Date.parse(payload.validFrom);
  const expiresAt = Date.parse(payload.expiresAt);
  const graceEndsAt = expiresAt + payload.gracePeriodDays * DAY;
  const daysRemaining = Math.ceil((expiresAt - now) / DAY);

  let state: LicenseTimeline['state'];
  if (now < validFrom) state = 'INVALID';
  else if (now < expiresAt - LICENSE_EXPIRY_WARNING_DAYS * DAY) state = 'ACTIVE';
  else if (now < expiresAt) state = 'EXPIRING';
  else if (now < graceEndsAt) state = 'GRACE_PERIOD';
  else state = 'EXPIRED';

  return {
    state,
    graceEndsAt,
    daysRemaining,
    graceDaysRemaining: state === 'GRACE_PERIOD' ? Math.ceil((graceEndsAt - now) / DAY) : null,
  };
}
