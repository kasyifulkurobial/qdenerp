import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

export interface DocumentPostingContext {
  tenantId: string;
  companyId: string;
  documentId: string;
  userId?: string | null;
}

/** One line of a confirmed order whose quantity, price or presence is about to change */
export interface OrderLineChange {
  lineId: string;
  /** Ordered quantity (in the line's unit) before and after; null as new quantity when the line is removed */
  oldQuantity: string;
  newQuantity: string | null;
  removed: boolean;
  /** The product or the unit of the line changes */
  productChanged: boolean;
  /** The unit price, discount or tax of the line changes */
  priceChanged: boolean;
  productName: string;
}

export interface OrderLinesUpdateContext {
  tenantId: string;
  companyId: string;
  /** 'sales' or 'purchase' */
  kind: 'sales' | 'purchase';
  documentId: string;
  userId?: string | null;
  changes: OrderLineChange[];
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

/** A product that is about to be deleted or archived: modules holding active documents/rules may refuse or react. */
export interface ProductLifecycleContext {
  tenantId: string;
  companyId: string;
  productId: string;
}

/**
 * A product whose standard price (the purchase price, when its category values at standard cost) or category changed, inside the
 * transaction of the change: Inventory revalues the stock on hand (Odoo revalues the stock when the standard price changes).
 */
export interface ProductCostChangeContext {
  tenantId: string;
  companyId: string;
  productId: string;
  userId?: string | null;
  previousPurchasePrice: string;
  previousCategoryId: string | null;
}

/** A category whose costing method changed, inside the transaction of the change: Inventory re-bases the stock of its products. */
export interface CategoryCostMethodChangeContext {
  tenantId: string;
  companyId: string;
  categoryId: string;
  userId?: string | null;
  previousCostingMethod: 'AVCO' | 'FIFO' | 'STANDARD';
}

export interface CategoryValuationModeChangeContext {
  tenantId: string;
  companyId: string;
  categoryId: string;
  userId?: string | null;
  previousValuationMode: 'AUTOMATED' | 'MANUAL';
}

/** Synchronous checks that run inside the owner's posting transaction. A thrown error aborts the posting. */
export interface PostingHookMap {
  'product.cost-changed': ProductCostChangeContext;
  'product-category.cost-method-changed': CategoryCostMethodChangeContext;
  /** Inside the transaction that switches the valuation mode of a category: Inventory refuses a user who may not revalue stock */
  'product-category.valuation-mode-changed': CategoryValuationModeChangeContext;
  'product.before-structure-change': ProductStructureChangeContext;
  'product.before-delete': ProductLifecycleContext;
  'product.before-archive': ProductLifecycleContext;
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
  /**
   * Inside the transaction that edits the lines of a CONFIRMED sales or purchase order. Invoicing refuses what would go below what
   * was already delivered, received or invoiced (Odoo: the ordered quantity cannot be decreased below what is delivered/invoiced).
   */
  'order.before-lines-update': OrderLinesUpdateContext;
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
