import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { PrismaService } from '../../core/prisma/prisma.service';

type Db = Prisma.TransactionClient | PrismaService;

export interface RecipeLine {
  componentId: string;
  quantity: Prisma.Decimal;
  uomId: string;
}

const MAX_DEPTH = 5;

/** Same component and unit twice: add the quantities, keep the first position. */
function merge(lines: RecipeLine[]): RecipeLine[] {
  const out = new Map<string, RecipeLine>();
  for (const l of lines) {
    const key = `${l.componentId}|${l.uomId}`;
    const seen = out.get(key);
    out.set(key, seen ? { ...seen, quantity: seen.quantity.add(l.quantity) } : l);
  }
  return Array.from(out.values());
}

/**
 * Replace every component that is a kit (it has an active PHANTOM bill of materials) by the components of the kit,
 * scaled to the quantity needed, down to real components. A kit is never built or stocked.
 */
export async function explodeKits(db: Db, tenantId: string, companyId: string, lines: RecipeLine[], depth = 0): Promise<RecipeLine[]> {
  if (depth > MAX_DEPTH) throw new BadRequestException('A kit contains itself, directly or through other kits');
  const ids = Array.from(new Set(lines.map((l) => l.componentId)));
  const kits = await db.mrpBom.findMany({
    where: { tenantId, companyId, isActive: true, type: 'PHANTOM', productId: { in: ids } },
    orderBy: { createdAt: 'desc' },
    include: { lines: { orderBy: { sequence: 'asc' } }, uom: { select: { conversionFactor: true } } },
  });
  if (kits.length === 0) return merge(lines);
  const kitOf = new Map<string, (typeof kits)[number]>();
  for (const k of kits) if (!kitOf.has(k.productId)) kitOf.set(k.productId, k);
  const uoms = await db.uom.findMany({ where: { id: { in: lines.map((l) => l.uomId) } }, select: { id: true, conversionFactor: true } });

  const plain: RecipeLine[] = [];
  const inner: RecipeLine[] = [];
  for (const l of lines) {
    const kit = kitOf.get(l.componentId);
    if (!kit) {
      plain.push(l);
      continue;
    }
    const factor = uoms.find((u) => u.id === l.uomId)?.conversionFactor ?? kit.uom.conversionFactor;
    // How many runs of the kit recipe the line asks for, whatever unit the line uses
    const runs = l.quantity.mul(factor).div(kit.uom.conversionFactor).div(kit.quantity);
    for (const kl of kit.lines) inner.push({ componentId: kl.componentId, quantity: kl.quantity.mul(runs).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP), uomId: kl.uomId });
  }
  const expanded = inner.length ? await explodeKits(db, tenantId, companyId, inner, depth + 1) : [];
  return merge([...plain, ...expanded]);
}
