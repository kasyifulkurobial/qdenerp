import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

export interface DocumentPostingContext {
  tenantId: string;
  companyId: string;
  documentId: string;
  userId?: string | null;
}

/** A product whose unit, tracking or type is about to change: modules that hold documents of it may refuse. */
export interface ProductStructureChangeContext {
  tenantId: string;
  companyId: string;
  productId: string;
  /** What changes, for the message: 'unit of measure', 'tracking', 'product type' */
  changes: string[];
}

/** A unit of measure whose conversion factor is about to change: every document in that unit would silently change its meaning. */
export interface UomFactorChangeContext {
  tenantId: string;
  uomId: string;
}

/** Synchronous checks that run inside the owner's posting transaction. A thrown error aborts the posting. */
export interface PostingHookMap {
  'product.before-structure-change': ProductStructureChangeContext;
  'uom.before-factor-change': UomFactorChangeContext;
  'vendor-bill.before-post': DocumentPostingContext;
  /** Inside the transaction of a validated purchase receipt, after its stock was valued (Manufacturing completes subcontract orders) */
  'stock-receipt.validated': DocumentPostingContext;
  /**
   * Inside the transaction that cancels a purchase order (documentId = the order), after it was marked cancelled.
   * Invoicing refuses while a posted vendor bill exists (Odoo purchase `button_cancel`).
   */
  'purchase-order.before-cancel': DocumentPostingContext;
  /**
   * Inside the transaction that cancels a sales order (documentId = the order), after it was marked cancelled.
   * Invoicing cancels the draft invoices of the order (Odoo sale `_action_cancel`).
   */
  'sales-order.before-cancel': DocumentPostingContext;
}

/** Where a returned receipt goes when it is not back to the vendor (Odoo: the return wizard of mrp_subcontracting). */
export interface ReturnRoute {
  /** An owned location: the goods stay company stock, only their place changes (an internal transfer, nothing is valued) */
  destinationLocationId: string;
}

export interface ReturnRouteContext {
  tenantId: string;
  companyId: string;
  /** The receipt being returned and the products of the lines the user returns */
  operationId: string;
  productIds: string[];
  userId?: string | null;
}

type PostingHook<K extends keyof PostingHookMap> = (tx: Prisma.TransactionClient, ctx: PostingHookMap[K]) => Promise<void>;

/**
 * Lets an optional module (e.g. Accounting) veto another module's posting without a compile-time
 * dependency in either direction. Unlike DomainEventsService, hooks are awaited before commit and may throw.
 */
@Injectable()
export class PostingHooksService {
  private readonly hooks = new Map<keyof PostingHookMap, PostingHook<any>[]>();

  register<K extends keyof PostingHookMap>(name: K, hook: PostingHook<K>): void {
    this.hooks.set(name, [...(this.hooks.get(name) ?? []), hook]);
  }

  private readonly returnRoutes: Array<(tx: Prisma.TransactionClient, ctx: ReturnRouteContext) => Promise<ReturnRoute | null>> = [];

  registerReturnRoute(fn: (tx: Prisma.TransactionClient, ctx: ReturnRouteContext) => Promise<ReturnRoute | null>): void {
    this.returnRoutes.push(fn);
  }

  /** The first module that claims the return decides; null means the normal return to the vendor. A thrown error refuses the return. */
  async returnRoute(tx: Prisma.TransactionClient, ctx: ReturnRouteContext): Promise<ReturnRoute | null> {
    for (const fn of this.returnRoutes) {
      const route = await fn(tx, ctx);
      if (route) return route;
    }
    return null;
  }

  async run<K extends keyof PostingHookMap>(name: K, tx: Prisma.TransactionClient, ctx: PostingHookMap[K]): Promise<void> {
    for (const hook of this.hooks.get(name) ?? []) await hook(tx, ctx);
  }
}
