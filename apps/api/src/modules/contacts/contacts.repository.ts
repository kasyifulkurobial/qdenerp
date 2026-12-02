import { BadRequestException, Injectable } from '@nestjs/common';
import type { TaxIdentity } from '@nusa-erp/core-manifest';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../core/prisma/prisma.service';
import { CreateContactBankAccountDto, CreateContactDto } from './dto/create-contact.dto';
import { UpdateContactDto } from './dto/update-contact.dto';

export interface FindContactsOptions {
  tenantId: string;
  companyId: string;
  skip: number;
  take: number;
  where: Prisma.ContactWhereInput;
  orderBy: Prisma.ContactOrderByWithRelationInput;
}

function normalizeBankAccounts(items: CreateContactBankAccountDto[]) {
  const valid = items
    .map((b) => ({
      bankName: b.bankName.trim(),
      accountNumber: b.accountNumber.trim(),
      accountHolder: b.accountHolder.trim(),
      branch: b.branch?.trim() || null,
      isPrimary: Boolean(b.isPrimary),
    }))
    .filter((b) => b.bankName && b.accountNumber && b.accountHolder);

  if (valid.length === 0) return [];
  // The same account twice on one contact is refused (Odoo: unique sanitized account number per partner)
  const seen = new Set<string>();
  for (const b of valid) {
    const key = b.accountNumber.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
    if (seen.has(key)) throw new BadRequestException(`The bank account ${b.accountNumber} is listed twice for this contact`);
    seen.add(key);
  }
  const primaryIdx = valid.findIndex((b) => b.isPrimary);
  const effectivePrimaryIdx = primaryIdx >= 0 ? primaryIdx : 0;
  return valid.map((b, i) => ({
    ...b,
    isPrimary: i === effectivePrimaryIdx,
  }));
}

@Injectable()
export class ContactsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async count(where: Prisma.ContactWhereInput): Promise<number> {
    return this.prisma.contact.count({ where });
  }

  async findMany(options: FindContactsOptions) {
    return this.prisma.contact.findMany({
      where: options.where,
      skip: options.skip,
      take: options.take,
      orderBy: options.orderBy,
      include: {
        parentContact: {
          select: { id: true, name: true, type: true },
        },
        addresses: {
          where: { isPrimary: true },
          take: 1,
          select: { city: true, province: true, street: true },
        },
        bankAccounts: {
          orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
        },
        tags: { select: { tag: { select: { id: true, name: true, colorHex: true } } } },
      },
    });
  }

  async findById(tenantId: string, companyId: string, id: string) {
    return this.prisma.contact.findFirst({
      where: {
        id,
        tenantId,
        companyId,
      },
      include: {
        addresses: {
          orderBy: { isPrimary: 'desc' },
        },
        bankAccounts: {
          orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
        },
        parentContact: {
          select: { id: true, name: true, type: true, email: true, phone: true },
        },
        tags: { select: { tag: { select: { id: true, name: true, colorHex: true } } } },
        subContacts: {
          where: { isActive: true },
          select: {
            id: true,
            name: true,
            type: true,
            email: true,
            phone: true,
            mobile: true,
            isActive: true,
          },
        },
      },
    });
  }

  async findParentCandidate(tenantId: string, companyId: string, id: string) {
    return this.prisma.contact.findFirst({
      where: {
        id,
        tenantId,
        companyId,
      },
      select: {
        id: true,
        parentContactId: true,
      },
    });
  }

  async findAncestor(id: string) {
    return this.prisma.contact.findUnique({
      where: { id },
      select: { parentContactId: true },
    });
  }

  async createWithAddress(
    tenantId: string,
    companyId: string,
    userId: string,
    dto: CreateContactDto,
    tax: TaxIdentity,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const created = await tx.contact.create({
        data: {
          tenantId,
          companyId,
          type: dto.type,
          name: dto.name.trim(),
          email: dto.email?.trim().toLowerCase() || null,
          phone: dto.phone?.trim() || null,
          mobile: dto.mobile?.trim() || null,
          website: dto.website?.trim() || null,
          parentContactId: dto.parentContactId || null,
          isCustomer: dto.isCustomer ?? false,
          isVendor: dto.isVendor ?? false,
          notes: dto.notes?.trim() || null,
          // A credit limit belongs to a customer
          creditLimit: new Prisma.Decimal(dto.isCustomer ? (dto.creditLimit ?? 0) : 0),
          ...tax,
          isActive: true,
          createdById: userId,
        },
      });

      if (dto.address) {
        await tx.contactAddress.create({
          data: {
            tenantId,
            contactId: created.id,
            label: dto.address.label || 'Kantor Utama',
            street: dto.address.street.trim(),
            street2: dto.address.street2?.trim() || null,
            city: dto.address.city.trim(),
            province: (dto.address.province ?? '').trim(),
            postalCode: (dto.address.postalCode ?? '').trim(),
            countryCode: dto.address.countryCode || 'ID',
            isPrimary: dto.address.isPrimary ?? true,
          },
        });
      }

      if (dto.extraAddresses?.length) {
        await tx.contactAddress.createMany({ data: dto.extraAddresses.map((a) => ({
                tenantId,
                contactId: created.id,
                type: a.type ?? 'CONTACT',
                label: a.label || 'Alamat',
                street: a.street.trim(),
                street2: a.street2?.trim() || null,
                city: a.city.trim(),
                province: (a.province ?? '').trim(),
                postalCode: (a.postalCode ?? '').trim(),
                countryCode: a.countryCode || 'ID',
                isPrimary: false,
              })) });
      }
      if (dto.tagIds?.length) {
        await tx.contactTag.createMany({ data: Array.from(new Set(dto.tagIds)).map((tagId) => ({ contactId: created.id, tagId })) });
      }

      if (dto.bankAccounts && dto.bankAccounts.length > 0) {
        const normalized = normalizeBankAccounts(dto.bankAccounts);
        if (normalized.length > 0) {
          await tx.contactBankAccount.createMany({
            data: normalized.map((b) => ({
              tenantId,
              companyId,
              contactId: created.id,
              bankName: b.bankName,
              accountNumber: b.accountNumber,
              accountHolder: b.accountHolder,
              branch: b.branch,
              isPrimary: b.isPrimary,
            })),
          });
        }
      }

      return created;
    });
  }

  async updateWithAddress(
    tenantId: string,
    companyId: string,
    id: string,
    userId: string,
    dto: UpdateContactDto,
    tax?: TaxIdentity,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const updateData: Prisma.ContactUpdateInput = {
        updatedById: userId,
      };

      if (dto.type !== undefined) updateData.type = dto.type;
      if (dto.name !== undefined) updateData.name = dto.name.trim();
      if (dto.email !== undefined) updateData.email = dto.email ? dto.email.trim().toLowerCase() : null;
      if (dto.phone !== undefined) updateData.phone = dto.phone ? dto.phone.trim() : null;
      if (dto.mobile !== undefined) updateData.mobile = dto.mobile ? dto.mobile.trim() : null;
      if (dto.website !== undefined) updateData.website = dto.website ? dto.website.trim() : null;
      if (dto.parentContactId !== undefined) updateData.parentContact = dto.parentContactId ? { connect: { id: dto.parentContactId } } : { disconnect: true };
      if (dto.isCustomer !== undefined) updateData.isCustomer = dto.isCustomer;
      if (dto.isVendor !== undefined) updateData.isVendor = dto.isVendor;
      if (dto.notes !== undefined) updateData.notes = dto.notes ? dto.notes.trim() : null;
      if (dto.creditLimit !== undefined) updateData.creditLimit = new Prisma.Decimal(dto.creditLimit);
      if (tax) Object.assign(updateData, tax);

      const updated = await tx.contact.update({
        where: { id },
        data: updateData,
      });

      if (dto.address) {
        const existingPrimary = await tx.contactAddress.findFirst({
          where: { contactId: id, isPrimary: true },
        });

        if (existingPrimary) {
          await tx.contactAddress.update({
            where: { id: existingPrimary.id },
            data: {
              label: dto.address.label || existingPrimary.label,
              street: dto.address.street.trim(),
              street2: dto.address.street2?.trim() || null,
              city: dto.address.city.trim(),
              province: (dto.address.province ?? '').trim(),
              postalCode: (dto.address.postalCode ?? '').trim(),
              countryCode: dto.address.countryCode || 'ID',
            },
          });
        } else {
          await tx.contactAddress.create({
            data: {
              tenantId,
              contactId: id,
              label: dto.address.label || 'Kantor Utama',
              street: dto.address.street.trim(),
              street2: dto.address.street2?.trim() || null,
              city: dto.address.city.trim(),
              province: (dto.address.province ?? '').trim(),
              postalCode: (dto.address.postalCode ?? '').trim(),
              countryCode: dto.address.countryCode || 'ID',
              isPrimary: true,
            },
          });
        }
      }

      if (dto.extraAddresses !== undefined) {
        await tx.contactAddress.deleteMany({ where: { contactId: id, isPrimary: false } });
        if (dto.extraAddresses.length > 0) {
          await tx.contactAddress.createMany({ data: dto.extraAddresses.map((a) => ({
                tenantId,
                contactId: id,
                type: a.type ?? 'CONTACT',
                label: a.label || 'Alamat',
                street: a.street.trim(),
                street2: a.street2?.trim() || null,
                city: a.city.trim(),
                province: (a.province ?? '').trim(),
                postalCode: (a.postalCode ?? '').trim(),
                countryCode: a.countryCode || 'ID',
                isPrimary: false,
              })) });
        }
      }
      if (dto.tagIds !== undefined) {
        await tx.contactTag.deleteMany({ where: { contactId: id } });
        if (dto.tagIds.length > 0) {
          await tx.contactTag.createMany({ data: Array.from(new Set(dto.tagIds)).map((tagId) => ({ contactId: id, tagId })) });
        }
      }

      if (dto.bankAccounts !== undefined) {
        // An account that is still listed keeps its row (id and creation date); removed ones go, new ones are added
        const normalized = normalizeBankAccounts(dto.bankAccounts);
        const current = await tx.contactBankAccount.findMany({ where: { tenantId, companyId, contactId: id } });
        const keyOf = (n: string) => n.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
        const byKey = new Map(current.map((c) => [keyOf(c.accountNumber), c]));
        const keep = new Set<string>();
        for (const b of normalized) {
          const found = byKey.get(keyOf(b.accountNumber));
          if (found) {
            keep.add(found.id);
            await tx.contactBankAccount.update({
              where: { id: found.id },
              data: { bankName: b.bankName, accountNumber: b.accountNumber, accountHolder: b.accountHolder, branch: b.branch, isPrimary: b.isPrimary },
            });
          } else {
            await tx.contactBankAccount.create({
              data: { tenantId, companyId, contactId: id, bankName: b.bankName, accountNumber: b.accountNumber, accountHolder: b.accountHolder, branch: b.branch, isPrimary: b.isPrimary },
            });
          }
        }
        await tx.contactBankAccount.deleteMany({ where: { tenantId, companyId, contactId: id, id: { in: current.filter((c) => !keep.has(c.id)).map((c) => c.id) } } });
      }

      return updated;
    });
  }

  async setActiveState(id: string, isActive: boolean, userId: string) {
    return this.prisma.contact.update({
      where: { id },
      data: {
        isActive,
        updatedById: userId,
      },
    });
  }
}
