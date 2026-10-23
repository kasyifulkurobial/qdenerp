import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

export interface DocumentPostingContext {
  tenantId: string;
  companyId: string;
  documentId: string;
}

/** Synchronous checks that run inside the owner's posting transaction. A thrown error aborts the posting. */
export interface PostingHookMap {
  'vendor-bill.before-post': DocumentPostingContext;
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

  async run<K extends keyof PostingHookMap>(name: K, tx: Prisma.TransactionClient, ctx: PostingHookMap[K]): Promise<void> {
    for (const hook of this.hooks.get(name) ?? []) await hook(tx, ctx);
  }
}
