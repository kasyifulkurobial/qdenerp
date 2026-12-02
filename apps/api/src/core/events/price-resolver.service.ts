import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

type Db = Prisma.TransactionClient | PrismaService;

export interface PriceQuery {
  tenantId: string;
  companyId: string;
  /** POS register asking, for register-scoped price lists; null = no register context. */
  registerId: string | null;
  productIds: string[];
  /**
   * Quantity being priced per product, in the product's base unit. A price-list item with a minimum quantity applies only from that
   * quantity on. Absent (a catalog or an estimate) means one unit, so a bulk price is not shown for a single piece.
   */
  quantities?: Map<string, Prisma.Decimal>;
  at: Date;
}

export interface ResolvedPrice {
  /** Price per product base unit. */
  price: Prisma.Decimal;
  priceListId: string;
  priceListName: string;
  rule: 'PRODUCT_FIXED' | 'PRODUCT_DISCOUNT' | 'TEMPLATE_FIXED' | 'TEMPLATE_DISCOUNT';
}

type Resolver = (db: Db, q: PriceQuery) => Promise<Map<string, ResolvedPrice>>;

/**
 * Lets an optional pricing module (Retail price lists) supply authoritative prices to a selling module (POS)
 * without either importing the other. Products absent from the result keep their master sale price.
 */
@Injectable()
export class PriceResolverService {
  private resolver: Resolver | null = null;

  register(resolver: Resolver): void {
    this.resolver = resolver;
  }

  async resolve(db: Db, q: PriceQuery): Promise<Map<string, ResolvedPrice>> {
    if (!this.resolver || q.productIds.length === 0) return new Map();
    return this.resolver(db, q);
  }
}
