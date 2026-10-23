import type { LicenseInstallMode, LicenseState, LicenseWarningDto } from '@nusa-erp/core-manifest';

type Tone = { label: string; color: string; bg: string };
const tone = (label: string, kind: 'info' | 'success' | 'warning' | 'error' | 'neutral'): Tone =>
  kind === 'neutral'
    ? { label, color: 'var(--erp-text-secondary)', bg: 'var(--erp-disabled-bg)' }
    : { label, color: `var(--erp-status-${kind})`, bg: `var(--erp-status-${kind}-bg)` };

export const LICENSE_STATE: Record<LicenseState, Tone> = {
  COMMUNITY: tone('Community', 'neutral'),
  ACTIVE: tone('Aktif', 'success'),
  EXPIRING: tone('Segera berakhir', 'warning'),
  GRACE_PERIOD: tone('Masa tenggang', 'warning'),
  EXPIRED: tone('Berakhir', 'error'),
  INVALID: tone('Tidak valid', 'error'),
  REVOKED: tone('Dicabut', 'error'),
};

export const INSTALL_MODE: Record<LicenseInstallMode, string> = {
  ACTIVATE: 'Aktivasi lisensi baru',
  RENEW: 'Perpanjangan lisensi terpasang',
  REPLACE: 'Penggantian lisensi terpasang',
};

export const HISTORY_ACTION: Record<string, Tone> = {
  LICENSE_ACTIVATED: tone('Aktivasi', 'success'),
  LICENSE_RENEWED: tone('Perpanjangan', 'success'),
  LICENSE_REPLACED: tone('Penggantian', 'info'),
  LICENSE_ACTIVATION_REJECTED: tone('Ditolak', 'error'),
};

export function warningType(code: LicenseWarningDto['code']): 'error' | 'warning' | 'info' {
  if (code === 'EXPIRED' || code === 'INVALID' || code === 'REVOKED') return 'error';
  if (code === 'UNRECOGNIZED_ENTITLEMENTS') return 'info';
  return 'warning';
}

/** Short notices for administrators outside the license page; states without an entry need no notice. */
export const LICENSE_NOTICE: Partial<Record<LicenseState, { type: 'warning' | 'error'; text: string }>> = {
  EXPIRING: { type: 'warning', text: 'Lisensi Enterprise akan segera berakhir.' },
  GRACE_PERIOD: { type: 'warning', text: 'Lisensi Enterprise telah berakhir dan sedang dalam masa tenggang.' },
  EXPIRED: { type: 'error', text: 'Lisensi Enterprise telah berakhir; instalasi berjalan sebagai Community. Data tetap tersimpan.' },
  INVALID: { type: 'error', text: 'Lisensi terpasang tidak dapat diverifikasi; instalasi berjalan sebagai Community.' },
  REVOKED: { type: 'error', text: 'Lisensi terpasang telah dicabut; instalasi berjalan sebagai Community.' },
};
