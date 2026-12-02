import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';

type Db = PrismaService | Prisma.TransactionClient;

/** What a client may point a record at, by the label shown in the error. Every one of these tables carries tenantId + companyId. */
const COMPANY_OWNED = {
  tag: 'tag',
  utmCampaign: 'campaign',
  utmMedium: 'medium',
  utmSource: 'source',
  crmLostReason: 'lost reason',
  crmStage: 'stage',
  salesTeam: 'sales team',
  priceList: 'price list',
  paymentTerm: 'payment term',
  quotationTemplate: 'quotation template',
  activityType: 'activity type',
  subscriptionPlan: 'subscription plan',
  warehouse: 'warehouse',
  contact: 'contact',
} as const;

export type CompanyOwnedModel = keyof typeof COMPANY_OWNED;
export type OwnedRefs = Partial<Record<CompanyOwnedModel | 'user', Array<string | null | undefined> | undefined>>;

/**
 * A foreign key sent by a client is only an id: Prisma `connect` would accept the id of another tenant's record, and the
 * response (contact name, email, phone) would then show it. Every id given must belong to the caller's own company
 * (`user`: an active member of it). Empty and missing ids are ignored; one unknown id fails the whole request.
 */
export async function assertOwned(db: Db, scope: { tenantId: string; companyId: string }, refs: OwnedRefs): Promise<void> {
  for (const [model, given] of Object.entries(refs) as Array<[CompanyOwnedModel | 'user', Array<string | null | undefined> | undefined]>) {
    const ids = Array.from(new Set((given ?? []).filter((v): v is string => typeof v === 'string' && v.length > 0)));
    if (ids.length === 0) continue;
    const found =
      model === 'user'
        ? await db.membership.count({ where: { userId: { in: ids }, tenantId: scope.tenantId, companyId: scope.companyId, isActive: true } })
        : await (db[model] as unknown as { count(args: { where: Record<string, unknown> }): Promise<number> }).count({
            where: { id: { in: ids }, tenantId: scope.tenantId, companyId: scope.companyId },
          });
    if (found !== ids.length) {
      const label = model === 'user' ? 'user' : COMPANY_OWNED[model];
      throw new BadRequestException(`The selected ${label} was not found in the active company`);
    }
  }
}
