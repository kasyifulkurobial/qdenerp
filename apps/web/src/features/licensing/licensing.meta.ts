import type { LicenseInstallMode, LicenseState, LicenseWarningDto } from '@nusa-erp/core-manifest';

type Tone = { label: string; color: string; bg: string };
const tone = (label: string, kind: 'info' | 'success' | 'warning' | 'error' | 'neutral'): Tone =>
  kind === 'neutral'
    ? { label, color: 'var(--erp-text-secondary)', bg: 'var(--erp-disabled-bg)' }
    : { label, color: `var(--erp-status-${kind})`, bg: `var(--erp-status-${kind}-bg)` };

export const LICENSE_STATE: Record<LicenseState, Tone> = {
  COMMUNITY: tone('Community', 'neutral'),
  ACTIVE: tone('Active', 'success'),
  EXPIRING: tone('Expiring soon', 'warning'),
  GRACE_PERIOD: tone('Grace period', 'warning'),
  EXPIRED: tone('Expired', 'error'),
  INVALID: tone('Invalid', 'error'),
  REVOKED: tone('Revoked', 'error'),
};

export const INSTALL_MODE: Record<LicenseInstallMode, string> = {
  ACTIVATE: 'Activation of a new license',
  RENEW: 'Renewal of the installed license',
  REPLACE: 'Replacement of the installed license',
};

export const HISTORY_ACTION: Record<string, Tone> = {
  LICENSE_ACTIVATED: tone('Activation', 'success'),
  LICENSE_RENEWED: tone('Renewal', 'success'),
  LICENSE_REPLACED: tone('Replacement', 'info'),
  LICENSE_ACTIVATION_REJECTED: tone('Rejected', 'error'),
};

export function warningType(code: LicenseWarningDto['code']): 'error' | 'warning' | 'info' {
  if (code === 'EXPIRED' || code === 'INVALID' || code === 'REVOKED') return 'error';
  if (code === 'UNRECOGNIZED_ENTITLEMENTS') return 'info';
  return 'warning';
}

/** Short notices for administrators outside the license page; states without an entry need no notice. */
export const LICENSE_NOTICE: Partial<Record<LicenseState, { type: 'warning' | 'error'; text: string }>> = {
  EXPIRING: { type: 'warning', text: 'The Enterprise license expires soon.' },
  GRACE_PERIOD: { type: 'warning', text: 'The Enterprise license has expired and is in its grace period.' },
  EXPIRED: { type: 'error', text: 'The Enterprise license has expired; this installation runs as Community. Data is kept.' },
  INVALID: { type: 'error', text: 'The installed license cannot be verified; this installation runs as Community.' },
  REVOKED: { type: 'error', text: 'The installed license was revoked; this installation runs as Community.' },
};
