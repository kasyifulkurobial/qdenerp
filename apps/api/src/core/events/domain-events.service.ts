import { Injectable, Logger } from '@nestjs/common';

/**
 * Payload shared by commercial document lifecycle events.
 * Emitted after the owning module has committed its own transaction.
 */
export interface OrderLifecycleEvent {
  tenantId: string;
  companyId: string;
  userId: string | null;
  orderId: string;
}

/** A stock operation linked to an order was validated (kind says which kind of order); quantities delivered or received changed */
export interface OrderOperationEvent extends OrderLifecycleEvent {
  kind: 'sales' | 'purchase';
  /** order.lines-updated: the lines whose quantity or product changed (a price edit touches no stock document) */
  lineIds?: string[];
}

/**
 * Registry of in-process domain events. Modules communicate through these
 * events instead of importing each other (see .agents/rules/architecture.md §3).
 */
export interface DomainEventMap {
  'sales.order.confirmed': OrderLifecycleEvent;
  'sales.order.cancelled': OrderLifecycleEvent;
  'purchase.order.confirmed': OrderLifecycleEvent;
  'purchase.order.approval-requested': OrderLifecycleEvent;
  'purchase.order.cancelled': OrderLifecycleEvent;
  'inventory.order-operation.validated': OrderOperationEvent;
  /** The lines of a confirmed order were edited (kind says which): open stock documents and billing statuses follow */
  'order.lines-updated': OrderOperationEvent;
  /** A POS order left DRAFT after checkout: its last pending payment was confirmed (orderId = the POS order) */
  'pos.order.completed': OrderLifecycleEvent;
  /** A POS draft was cancelled (orderId = the POS order) */
  'pos.order.cancelled': OrderLifecycleEvent;
}

export type DomainEventName = keyof DomainEventMap;
type DomainEventHandler<E extends DomainEventName> = (payload: DomainEventMap[E]) => Promise<void>;

@Injectable()
export class DomainEventsService {
  private readonly logger = new Logger(DomainEventsService.name);
  private readonly handlers = new Map<DomainEventName, DomainEventHandler<any>[]>();

  on<E extends DomainEventName>(event: E, handler: DomainEventHandler<E>): void {
    const list = this.handlers.get(event) || [];
    list.push(handler);
    this.handlers.set(event, list);
  }

  /**
   * Run every subscriber sequentially. A failing subscriber is logged and never
   * propagates to the emitter, whose own transaction has already committed.
   */
  async emit<E extends DomainEventName>(event: E, payload: DomainEventMap[E]): Promise<void> {
    for (const handler of this.handlers.get(event) || []) {
      try {
        await handler(payload);
      } catch (err: any) {
        this.logger.error(`Subscriber for "${event}" failed: ${err?.message}`, err?.stack);
      }
    }
  }
}
