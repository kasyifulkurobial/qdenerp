import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { isSafeLogoImage } from '../../common/pdf/safe-logo';

/** Seller identity printed on documents: only what the company profile holds, nothing invented. */
export interface CompanyDocumentHeader {
  name: string;
  code: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  npwp: string | null;
  isPkp: boolean;
  logo: Buffer | null;
  receiptHeader: string | null;
  receiptFooter: string | null;
}

type AddressParts = { street: string | null; street2: string | null; city: string | null; province: string | null; postalCode: string | null };

/** "Street, Street 2, City Province 12345", or null without any address field. */
export function companyAddress(c: AddressParts): string | null {
  const cityLine = [c.city, c.province, c.postalCode].filter(Boolean).join(' ');
  return [c.street, c.street2, cityLine].filter(Boolean).join(', ') || null;
}

@Injectable()
export class CompanyProfileService {
  constructor(private readonly prisma: PrismaService) {}

  async documentHeader(tenantId: string, companyId: string): Promise<CompanyDocumentHeader> {
    const c = await this.prisma.company.findFirst({
      where: { id: companyId, tenantId },
      include: { logo: { select: { data: true } } },
    });
    if (!c) throw new NotFoundException('Company not found');
    return {
      name: c.legalName || c.name,
      code: c.code,
      address: companyAddress(c),
      phone: c.phone,
      email: c.email,
      npwp: c.npwp,
      isPkp: c.isPkp,
      // A logo stored before the upload was checked is left out of the document when it is not safe to decode
      logo: c.logo && isSafeLogoImage(Buffer.from(c.logo.data)) ? Buffer.from(c.logo.data) : null,
      receiptHeader: c.receiptHeader,
      receiptFooter: c.receiptFooter,
    };
  }
}
