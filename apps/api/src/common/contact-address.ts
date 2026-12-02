/**
 * Addresses of a contact for documents (Odoo: the invoice and delivery child contacts of a partner). A document takes the
 * address of the type it needs and falls back to the main address, so a contact without typed addresses behaves as before.
 */
export type ContactAddressKind = 'CONTACT' | 'INVOICE' | 'DELIVERY' | 'OTHER';

export interface ContactAddressRow {
  type: string;
  isPrimary: boolean;
  street: string;
  street2?: string | null;
  city: string;
  province: string;
  postalCode: string;
}

/** The address of that type, else the main address, else the first one. */
export function pickAddress<T extends ContactAddressRow>(rows: T[], kind: ContactAddressKind): T | null {
  return rows.find((a) => a.type === kind && (kind !== 'CONTACT' || a.isPrimary)) ?? rows.find((a) => a.isPrimary) ?? rows[0] ?? null;
}

/** One line: street, city, province and postal code; empty parts are left out. */
export function addressLine(a: ContactAddressRow | null | undefined): string | null {
  if (!a) return null;
  const text = [a.street, a.street2, a.city, [a.province, a.postalCode].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  return text || null;
}
