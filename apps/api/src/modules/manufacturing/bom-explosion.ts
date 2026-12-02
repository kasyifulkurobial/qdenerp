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
/** Most kit lines one explosion may expand (all levels together): a legal but wide tree of kits would otherwise build millions of lines */
export const MAX_KIT_EXPANSION = 20_000;

/** What is left of the expansion allowance; one object can be shared by several explosions (a list of BOMs) */
export interface KitBudget {
  left: number;
}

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
export async function explodeKits(
  db: Db,
  tenantId: string,
  companyId: string,
  lines: RecipeLine[],
  depth = 0,
  budget: KitBudget = { left: MAX_KIT_EXPANSION },
): Promise<RecipeLine[]> {
  if (depth > MAX_DEPTH) throw new BadRequestException('A kit contains itself, directly or through other kits');
  // The same component twice is one line: the working set of a level is its distinct components, not the paths that lead to them
  lines = merge(lines);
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
  const inner = new Map<string, RecipeLine>();
  for (const l of lines) {
    const kit = kitOf.get(l.componentId);
    if (!kit) {
      plain.push(l);
      continue;
    }
    const factor = uoms.find((u) => u.id === l.uomId)?.conversionFactor ?? kit.uom.conversionFactor;
    // How many runs of the kit recipe the line asks for, whatever unit the line uses
    const runs = l.quantity.mul(factor).div(kit.uom.conversionFactor).div(kit.quantity);
    budget.left -= kit.lines.length;
    if (budget.left < 0) throw new BadRequestException('The kits of this bill of materials expand into too many lines (nested kits are too wide)');
    for (const kl of kit.lines) {
      const add = kl.quantity.mul(runs).toDecimalPlaces(4, Prisma.Decimal.ROUND_HALF_UP);
      const key = `${kl.componentId}|${kl.uomId}`;
      const seen = inner.get(key);
      inner.set(key, seen ? { ...seen, quantity: seen.quantity.add(add) } : { componentId: kl.componentId, quantity: add, uomId: kl.uomId });
    }
  }
  const expanded = inner.size ? await explodeKits(db, tenantId, companyId, Array.from(inner.values()), depth + 1, budget) : [];
  return merge([...plain, ...expanded]);
}
