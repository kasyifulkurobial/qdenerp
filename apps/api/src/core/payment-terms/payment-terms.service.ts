import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PaymentTerm, PaymentTermLine, PaymentTermValueType, Prisma } from '@prisma/client';
import type { PaymentTermDto, PaymentTermLineDto } from '@nusa-erp/core-manifest';
import type { CreatePaymentTermDto, UpdatePaymentTermDto } from './dto/payment-term.dto';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService, providedFields } from '../audit/audit.service';

export interface CommercialActor {
  tenantId: string;
  companyId: string;
  userId: string;
}

const DEFAULT_TERMS: Array<{
  name: string;
  note: string;
  sequence: number;
  lines: Array<{ valueType: PaymentTermValueType; value: number; days: number; endOfMonth: boolean; sequence: number }>;
}> = [
  {
    name: 'Immediate Payment',
    note: 'Payment due upon receipt of invoice.',
    sequence: 10,
    lines: [{ valueType: 'BALANCE', value: 100, days: 0, endOfMonth: false, sequence: 10 }],
  },
  {
    name: '15 Days',
    note: 'Payment due within 15 days.',
    sequence: 20,
    lines: [{ valueType: 'BALANCE', value: 100, days: 15, endOfMonth: false, sequence: 10 }],
  },
  {
    name: '30 Days',
    note: 'Payment due within 30 days.',
    sequence: 30,
    lines: [{ valueType: 'BALANCE', value: 100, days: 30, endOfMonth: false, sequence: 10 }],
  },
  {
    name: 'End of Following Month',
    note: 'Payment due on the last day of the following month.',
    sequence: 40,
    lines: [{ valueType: 'BALANCE', value: 100, days: 30, endOfMonth: true, sequence: 10 }],
  },
  {
    name: '50% Advance, 50% on Delivery',
    note: '50% upfront down payment, remainder 50% net 30 days.',
    sequence: 50,
    lines: [
      { valueType: 'PERCENT', value: 50, days: 0, endOfMonth: false, sequence: 10 },
      { valueType: 'BALANCE', value: 50, days: 30, endOfMonth: false, sequence: 20 },
    ],
  },
];

function toLineDto(l: PaymentTermLine): PaymentTermLineDto {
  return {
    id: l.id,
    paymentTermId: l.paymentTermId,
    valueType: l.valueType as any,
    value: l.value.toFixed(2),
    days: l.days,
    endOfMonth: l.endOfMonth,
    sequence: l.sequence,
  };
}

function toDto(t: PaymentTerm & { lines: PaymentTermLine[] }): PaymentTermDto {
  return {
    id: t.id,
    companyId: t.companyId,
    name: t.name,
    note: t.note,
    sequence: t.sequence,
    isActive: t.isActive,
    lines: (t.lines || []).map(toLineDto),
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  };
}

@Injectable()
export class PaymentTermsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async ensureDefaults(tenantId: string, companyId: string): Promise<void> {
    const count = await this.prisma.paymentTerm.count({ where: { companyId } });
    if (count > 0) return;

    for (const def of DEFAULT_TERMS) {
      await this.prisma.paymentTerm.create({
        data: {
          tenantId,
          companyId,
          name: def.name,
          note: def.note,
          sequence: def.sequence,
          lines: {
            create: def.lines.map((l) => ({
              valueType: l.valueType,
              value: new Prisma.Decimal(l.value),
              days: l.days,
              endOfMonth: l.endOfMonth,
              sequence: l.sequence,
            })),
          },
        },
      });
    }
  }

  async list(actor: CommercialActor, includeInactive = false): Promise<PaymentTermDto[]> {
    await this.ensureDefaults(actor.tenantId, actor.companyId);
    const rows = await this.prisma.paymentTerm.findMany({
      where: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        ...(includeInactive ? {} : { isActive: true }),
      },
      include: {
        lines: { orderBy: { sequence: 'asc' } },
      },
      orderBy: [{ sequence: 'asc' }, { name: 'asc' }],
    });

    return rows.map(toDto);
  }

  async get(actor: CommercialActor, id: string): Promise<PaymentTermDto> {
    const row = await this.prisma.paymentTerm.findFirst({
      where: { id, tenantId: actor.tenantId, companyId: actor.companyId },
      include: { lines: { orderBy: { sequence: 'asc' } } },
    });
    if (!row) throw new NotFoundException(`Payment term with id ${id} not found`);
    return toDto(row);
  }

  async create(actor: CommercialActor, dto: CreatePaymentTermDto): Promise<PaymentTermDto> {
    const name = dto.name.trim();
    if (!name) throw new BadRequestException('Payment term name is required');
    if (!dto.lines || dto.lines.length === 0) {
      throw new BadRequestException('Payment term must have at least one line');
    }

    const existing = await this.prisma.paymentTerm.findFirst({
      where: { companyId: actor.companyId, name },
      select: { id: true },
    });
    if (existing) throw new ConflictException(`Payment term "${name}" already exists`);

    const created = await this.prisma.paymentTerm.create({
      data: {
        tenantId: actor.tenantId,
        companyId: actor.companyId,
        name,
        note: dto.note?.trim() || null,
        sequence: dto.sequence ?? 10,
        isActive: dto.isActive ?? true,
        createdById: actor.userId,
        lines: {
          create: dto.lines.map((l, idx) => ({
            valueType: l.valueType,
            value: new Prisma.Decimal(l.value || 0),
            days: l.days || 0,
            endOfMonth: Boolean(l.endOfMonth),
            sequence: l.sequence ?? (idx + 1) * 10,
          })),
        },
      },
      include: { lines: { orderBy: { sequence: 'asc' } } },
    });

    await this.audit.log({
      tenantId: actor.tenantId,
      companyId: actor.companyId,
      userId: actor.userId,
      action: 'payment-term.created',
      entity: 'PaymentTerm',
      entityId: created.id,
      payload: { name: created.name, lineCount: created.lines.length },
    });

    return toDto(created);
  }

  async update(actor: CommercialActor, id: string, dto: UpdatePaymentTermDto): Promise<PaymentTermDto> {
    const term = await this.prisma.paymentTerm.findFirst({
      where: { id, tenantId: actor.tenantId, companyId: actor.companyId },
      include: { lines: true },
    });
    if (!term) throw new NotFoundException(`Payment term with id ${id} not found`);

    if (dto.name) {
      const name = dto.name.trim();
      const existing = await this.prisma.paymentTerm.findFirst({
        where: { companyId: actor.companyId, name, NOT: { id } },
        select: { id: true },
      });
      if (existing) throw new ConflictException(`Payment term "${name}" already exists`);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if (dto.lines) {
        await tx.paymentTermLine.deleteMany({ where: { paymentTermId: id } });
        await tx.paymentTermLine.createMany({
          data: dto.lines.map((l, idx) => ({
            paymentTermId: id,
            valueType: l.valueType,
            value: new Prisma.Decimal(l.value || 0),
            days: l.days || 0,
            endOfMonth: Boolean(l.endOfMonth),
            sequence: l.sequence ?? (idx + 1) * 10,
          })),
        });
      }

      return tx.paymentTerm.update({
        where: { id },
        data: {
          ...(dto.name ? { name: dto.name.trim() } : {}),
          ...(dto.note !== undefined ? { note: dto.note?.trim() || null } : {}),
          ...(dto.sequence !== undefined ? { sequence: dto.sequence } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          version: { increment: 1 },
        },
        include: { lines: { orderBy: { sequence: 'asc' } } },
      });
    });

    await this.audit.log({
      tenantId: actor.tenantId,
      companyId: actor.companyId,
      userId: actor.userId,
      action: 'payment-term.updated',
      entity: 'PaymentTerm',
      entityId: updated.id,
      payload: { changes: providedFields(dto) },
    });

    return toDto(updated);
  }

  async delete(actor: CommercialActor, id: string): Promise<void> {
    const term = await this.prisma.paymentTerm.findFirst({
      where: { id, tenantId: actor.tenantId, companyId: actor.companyId },
    });
    if (!term) throw new NotFoundException(`Payment term with id ${id} not found`);

    await this.prisma.paymentTerm.delete({ where: { id } });

    await this.audit.log({
      tenantId: actor.tenantId,
      companyId: actor.companyId,
      userId: actor.userId,
      action: 'payment-term.deleted',
      entity: 'PaymentTerm',
      entityId: id,
      payload: { name: term.name },
    });
  }
}
