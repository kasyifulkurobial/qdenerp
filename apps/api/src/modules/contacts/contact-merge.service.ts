import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';

export interface ContactDuplicateDto {
  id: string;
  name: string;
  type: 'PERSON' | 'COMPANY';
  email: string | null;
  taxIdNumber: string | null;
  /** Why it was found: the same email, tax number or name */
  reasons: Array<'EMAIL' | 'TAX_ID' | 'NAME'>;
}

export interface ContactMergeResultDto {
  targetId: string;
  mergedContacts: number;
  /** Records pointed at the kept contact, by what they are */
  moved: Record<string, number>;
}

const digits = (v: string) => v.replace(/\D/g, '');
const accountKey = (v: string) => v.replace(/[^A-Za-z0-9]/g, '').toLowerCase();

/**
 * Duplicate warning and merge of contacts (Odoo "Merge Contacts"). A merge points every record of the merged contacts at the
 * contact that is kept and archives the merged ones. Anything that carries accounting (invoices, payments, journal items, tax
 * certificates, dunning) stays with the contact it was posted for: the ledger is never rewritten, so such a contact is
 * archived rather than merged.
 */
@Injectable()
export class ContactMergeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Active contacts of the company that share the email, the tax number or the name (case and spacing aside). */
  async findDuplicates(
    tenantId: string,
    companyId: string,
    q: { email?: string; taxIdNumber?: string; name?: string; excludeId?: string },
  ): Promise<ContactDuplicateDto[]> {
    const email = q.email?.trim().toLowerCase() ?? '';
    const tax = q.taxIdNumber ? digits(q.taxIdNumber) : '';
    const name = q.name?.trim() ?? '';
    const or: Prisma.ContactWhereInput[] = [];
    if (email.includes('@')) or.push({ email: { equals: email, mode: 'insensitive' } });
    if (tax.length >= 10) or.push({ taxIdNumber: tax });
    if (name.length >= 3) or.push({ name: { equals: name, mode: 'insensitive' } });
    if (or.length === 0) return [];

    const rows = await this.prisma.contact.findMany({
      where: { tenantId, companyId, isActive: true, ...(q.excludeId ? { id: { not: q.excludeId } } : {}), OR: or },
      select: { id: true, name: true, type: true, email: true, taxIdNumber: true },
      orderBy: { createdAt: 'asc' },
      take: 5,
    });
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      type: r.type,
      email: r.email,
      taxIdNumber: r.taxIdNumber,
      reasons: [
        ...(email && r.email?.toLowerCase() === email ? (['EMAIL'] as const) : []),
        ...(tax.length >= 10 && r.taxIdNumber === tax ? (['TAX_ID'] as const) : []),
        ...(name && r.name.trim().toLowerCase() === name.toLowerCase() ? (['NAME'] as const) : []),
      ],
    }));
  }

  async merge(tenantId: string, companyId: string, userId: string, targetId: string, sourceIds: string[]): Promise<ContactMergeResultDto> {
    const sources = Array.from(new Set(sourceIds));
    if (sources.length === 0) throw new BadRequestException('Choose at least one contact to merge');
    if (sources.length > 10) throw new BadRequestException('At most 10 contacts can be merged at once');
    if (sources.includes(targetId)) throw new BadRequestException('A contact cannot be merged into itself');

    const moved: Record<string, number> = {};
    await this.prisma.$transaction(async (tx) => {
      const all = await tx.contact.findMany({
        where: { id: { in: [targetId, ...sources] }, tenantId, companyId },
        include: { bankAccounts: true, tags: true },
      });
      const target = all.find((c) => c.id === targetId);
      if (!target) throw new NotFoundException(`Contact "${targetId}" was not found in the active company.`);
      if (!target.isActive) throw new BadRequestException('The contact to keep is archived: restore it first');
      const merged = sources.map((id) => all.find((c) => c.id === id));
      if (merged.some((c) => !c)) throw new NotFoundException('A contact to merge was not found in the active company.');
      const sourceRows = merged as typeof all;

      // Accounting stays where it was posted
      const where = { partnerId: { in: sources } };
      const [invoices, payments, entryLines, manualLines, certificates, dunning] = await Promise.all([
        tx.invoice.count({ where }),
        tx.payment.count({ where }),
        tx.journalEntryLine.count({ where }),
        tx.manualEntryLine.count({ where }),
        tx.withholdingCertificate.count({ where }),
        tx.dunningLog.count({ where }),
      ]);
      const financial = [
        invoices && `${invoices} invoice(s) or bill(s)`,
        payments && `${payments} payment(s)`,
        entryLines && `${entryLines} journal item(s)`,
        manualLines && `${manualLines} manual journal item(s)`,
        certificates && `${certificates} withholding certificate(s)`,
        dunning && `${dunning} reminder(s)`,
      ].filter(Boolean);
      if (financial.length > 0) {
        throw new BadRequestException(
          `These contacts cannot be merged: they have accounting records (${financial.join(', ')}) that stay with the contact they were posted for. Archive the duplicate instead.`,
        );
      }

      const count = (key: string, n: number) => {
        if (n > 0) moved[key] = (moved[key] ?? 0) + n;
      };

      // Hierarchy: the children of a merged contact become children of the kept one, and the kept one must not end up under a merged one
      const ancestors = new Set<string>();
      for (let cur = target.parentContactId; cur && !ancestors.has(cur); ) {
        ancestors.add(cur);
        cur = (await tx.contact.findUnique({ where: { id: cur }, select: { parentContactId: true } }))?.parentContactId ?? null;
      }
      if (sources.some((id) => ancestors.has(id))) await tx.contact.update({ where: { id: targetId }, data: { parentContactId: null } });
      count('sub-contacts', (await tx.contact.updateMany({ where: { parentContactId: { in: sources }, id: { not: targetId } }, data: { parentContactId: targetId } })).count);

      // Documents and records that point at a contact
      count('CRM leads and opportunities', (await tx.crmRecord.updateMany({ where: { contactId: { in: sources } }, data: { contactId: targetId } })).count);
      count('sales orders', (await tx.salesOrder.updateMany({ where: { customerId: { in: sources } }, data: { customerId: targetId } })).count);
      count('purchase orders', (await tx.purchaseOrder.updateMany({ where: { vendorId: { in: sources } }, data: { vendorId: targetId } })).count);
      count('vendor prices', (await tx.vendorProductPrice.updateMany({ where: { vendorId: { in: sources } }, data: { vendorId: targetId } })).count);
      count('stock operations', (await tx.stockOperation.updateMany({ where: { partnerId: { in: sources } }, data: { partnerId: targetId } })).count);
      count('reordering rules', (await tx.reorderingRule.updateMany({ where: { vendorId: { in: sources } }, data: { vendorId: targetId } })).count);
      count('POS orders', (await tx.posOrder.updateMany({ where: { customerId: { in: sources } }, data: { customerId: targetId } })).count);
      count('POS registers', (await tx.posRegister.updateMany({ where: { defaultCustomerId: { in: sources } }, data: { defaultCustomerId: targetId } })).count);
      count('projects', (await tx.project.updateMany({ where: { customerId: { in: sources } }, data: { customerId: targetId } })).count);
      count('analytic accounts', (await tx.analyticAccount.updateMany({ where: { partnerId: { in: sources } }, data: { partnerId: targetId } })).count);
      count('analytic lines', (await tx.analyticLine.updateMany({ where: { partnerId: { in: sources } }, data: { partnerId: targetId } })).count);
      count('manufacturing orders', (await tx.mrpProduction.updateMany({ where: { subcontractorId: { in: sources } }, data: { subcontractorId: targetId } })).count);
      // A recipe lists a subcontractor once: where the kept contact is already listed, the merged one is dropped
      const listed = await tx.mrpBomSubcontractor.findMany({ where: { partnerId: targetId }, select: { bomId: true } });
      await tx.mrpBomSubcontractor.deleteMany({ where: { partnerId: { in: sources }, bomId: { in: listed.map((l) => l.bomId) } } });
      count('subcontract recipes', (await tx.mrpBomSubcontractor.updateMany({ where: { partnerId: { in: sources } }, data: { partnerId: targetId } })).count);

      // Addresses, bank accounts and tags come along; what the kept contact already has is not repeated
      count('addresses', (await tx.contactAddress.updateMany({ where: { contactId: { in: sources } }, data: { contactId: targetId, isPrimary: false } })).count);
      const known = new Set(target.bankAccounts.map((b) => accountKey(b.accountNumber)));
      let keepsPrimary = target.bankAccounts.some((b) => b.isPrimary);
      for (const s of sourceRows) {
        for (const b of s.bankAccounts) {
          const key = accountKey(b.accountNumber);
          if (known.has(key)) {
            await tx.contactBankAccount.delete({ where: { id: b.id } });
            continue;
          }
          known.add(key);
          await tx.contactBankAccount.update({ where: { id: b.id }, data: { contactId: targetId, isPrimary: !keepsPrimary } });
          keepsPrimary = true;
          count('bank accounts', 1);
        }
      }
      const tagIds = Array.from(new Set(sourceRows.flatMap((s) => s.tags.map((t) => t.tagId))));
      if (tagIds.length > 0) {
        count('tags', (await tx.contactTag.createMany({ data: tagIds.map((tagId) => ({ contactId: targetId, tagId })), skipDuplicates: true })).count);
      }

      // The kept contact fills its empty fields from the merged ones (first one that has a value) and keeps its own values
      const firstOf = <K extends 'email' | 'phone' | 'mobile' | 'website'>(key: K) => sourceRows.find((s) => s[key])?.[key] ?? null;
      const withTax = sourceRows.find((s) => s.taxIdNumber);
      const note = `Merged: ${sourceRows.map((s) => s.name).join(', ')} (${new Date().toISOString().slice(0, 10)})`;
      await tx.contact.update({
        where: { id: targetId },
        data: {
          email: target.email ?? firstOf('email'),
          phone: target.phone ?? firstOf('phone'),
          mobile: target.mobile ?? firstOf('mobile'),
          website: target.website ?? firstOf('website'),
          isCustomer: target.isCustomer || sourceRows.some((s) => s.isCustomer),
          isVendor: target.isVendor || sourceRows.some((s) => s.isVendor),
          creditLimit: Prisma.Decimal.max(target.creditLimit, ...sourceRows.map((s) => s.creditLimit)),
          notes: target.notes ? `${target.notes}\n${note}` : note,
          ...(!target.taxIdNumber && withTax
            ? { taxIdType: withTax.taxIdType, taxIdNumber: withTax.taxIdNumber, nitku: withTax.nitku, isPkp: withTax.isPkp }
            : {}),
        },
      });

      // The merged contacts are archived with a pointer to where they went
      for (const s of sourceRows) {
        await tx.contact.update({
          where: { id: s.id },
          data: { isActive: false, notes: `${s.notes ? `${s.notes}\n` : ''}Merged into ${target.name} (${new Date().toISOString().slice(0, 10)})` },
        });
      }
    }, { timeout: 30_000 });

    await this.audit.log({
      tenantId,
      companyId,
      userId,
      action: 'CONTACT_MERGED',
      entity: 'Contact',
      entityId: targetId,
      payload: { mergedContactIds: sources, moved },
    });
    return { targetId, mergedContacts: sources.length, moved };
  }
}
