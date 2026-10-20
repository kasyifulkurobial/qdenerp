import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../core/prisma/prisma.service';
import { CreateContactDto } from './dto/create-contact.dto';
import { UpdateContactDto } from './dto/update-contact.dto';

export interface FindContactsOptions {
  tenantId: string;
  companyId: string;
  skip: number;
  take: number;
  where: Prisma.ContactWhereInput;
  orderBy: Prisma.ContactOrderByWithRelationInput;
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
        parentContact: {
          select: { id: true, name: true, type: true, email: true, phone: true },
        },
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
            province: dto.address.province.trim(),
            postalCode: dto.address.postalCode.trim(),
            countryCode: dto.address.countryCode || 'ID',
            isPrimary: dto.address.isPrimary ?? true,
          },
        });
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
              province: dto.address.province.trim(),
              postalCode: dto.address.postalCode.trim(),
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
              province: dto.address.province.trim(),
              postalCode: dto.address.postalCode.trim(),
              countryCode: dto.address.countryCode || 'ID',
              isPrimary: true,
            },
          });
        }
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
