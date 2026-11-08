import { ForbiddenException } from '@nestjs/common';
import type { CollaborationActor } from './activities.service';

/**
 * Notes, attachments and activities hang off a document by a free `documentType` string. Whoever may read the document
 * may read and write its chatter; nobody else may, whatever the endpoint. An unknown type is refused (fail closed).
 */
const READ_PERMISSION_BY_DOCUMENT_TYPE: Record<string, string> = {
  CRM_RECORD: 'crm.read',
  SALES_ORDER: 'sales.read',
  PURCHASE_ORDER: 'purchase.read',
  INVOICE: 'invoicing.read',
  VENDOR_BILL: 'invoicing.read',
  CONTACT: 'contacts.read',
  FOLLOW_UP: 'accounting.read',
  POS_RECEIPT: 'pos.read',
  PAYMENT_RECEIPT: 'invoicing.payments.read',
};

/** An actor without `permissions` is an internal caller (a service tracking changes), not a request: not restricted. */
export function canAccessDocumentType(actor: CollaborationActor, documentType: string): boolean {
  if (!actor.permissions || actor.isSystemAdmin) return true;
  const needed = READ_PERMISSION_BY_DOCUMENT_TYPE[documentType];
  return needed ? actor.permissions.includes(needed) : false;
}

export function assertDocumentAccess(actor: CollaborationActor, documentType: string): void {
  if (!canAccessDocumentType(actor, documentType)) {
    throw new ForbiddenException(`You do not have access to the notes and activities of ${documentType} documents`);
  }
}

/** The document types the actor may see, or null when there is no restriction. */
export function accessibleDocumentTypes(actor: CollaborationActor): string[] | null {
  if (!actor.permissions || actor.isSystemAdmin) return null;
  return Object.keys(READ_PERMISSION_BY_DOCUMENT_TYPE).filter((t) => canAccessDocumentType(actor, t));
}
