import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  GarmentMatrixDto,
  GarmentMatrixOrderResult,
  GarmentModelDetailDto,
  GarmentModelListItemDto,
  GarmentWorkOrderDetailDto,
  GarmentWorkOrderListItemDto,
  PageResult,
} from '@nusa-erp/core-manifest';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { assertCompanyUser } from '../../core/modules/company-users';
import type { ModuleActor } from '../../core/modules/module-active.guard';
import { money, sum } from '../invoicing/invoicing.constants';
import { SalesService } from '../sales/sales.service';
import type { CreateSalesOrderDto } from '../sales/dto/sales.dto';
import { TX, nextDocumentNumber } from '../pos/pos.constants';
import { GarmentModelDto, MatrixOrderDto, QueryWorkOrdersDto, WorkOrderDto, WorkOrderProgressDto, WorkOrderStatusDto } from './dto/garment.dto';

const CONCURRENCY = 'Perintah kerja telah diubah oleh pengguna lain. Muat ulang lalu coba lagi.';
const q4 = (v: Prisma.Decimal) => v.toFixed(4);

/** Forward one step at a time; cancellable until completed. Drag-and-drop on the board uses the same rules. */
const TRANSITIONS: Record<string, string[]> = {
  DRAFT: ['PLANNED', 'CANCELLED'],
  PLANNED: ['DRAFT', 'IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

const modelInclude = {
  template: { select: { name: true, _count: { select: { variants: true } } } },
  sizeAttribute: { select: { name: true } },
  colorAttribute: { select: { name: true } },
} satisfies Prisma.GarmentModelInclude;

/**
 * Garment models over product templates (size × colour variants), size-matrix quotations created through
 * the Sales module, and production work orders. Production is operational tracking only: no material
 * consumption or finished-goods receipt is posted to Inventory.
 */
@Injectable()
export class GarmentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sales: SalesService,
  ) {}

  // -------------------------------------------------------------
  // MODELS & MATRIX
  // -------------------------------------------------------------

  async models(actor: ModuleActor): Promise<GarmentModelListItemDto[]> {
    const rows = await this.prisma.garmentModel.findMany({ where: { tenantId: actor.tenantId, companyId: actor.companyId }, include: modelInclude, orderBy: { code: 'asc' } });
    return rows.map((m) => this.toModelItem(m));
  }

  private toModelItem(m: Prisma.GarmentModelGetPayload<{ include: typeof modelInclude }>): GarmentModelListItemDto {
    return {
      id: m.id,
      code: m.code,
      name: m.name,
      templateId: m.templateId,
      templateName: m.template.name,
      sizeAttributeName: m.sizeAttribute.name,
      colorAttributeName: m.colorAttribute?.name ?? null,
      variantCount: m.template._count.variants,
      isActive: m.isActive,
    };
  }

  async model(actor: ModuleActor, id: string): Promise<GarmentModelDetailDto> {
    const m = await this.prisma.garmentModel.findFirst({
      where: { id, tenantId: actor.tenantId, companyId: actor.companyId },
      include: { ...modelInclude, matrixOrders: { where: { salesOrderId: { not: null } }, include: { salesOrder: { select: { id: true, documentNumber: true, status: true, createdAt: true } } }, orderBy: { createdAt: 'desc' }, take: 20 }, _count: { select: { workOrders: true } } },
    });
    if (!m) throw new NotFoundException('Model garmen tidak ditemukan');
    return {
      ...this.toModelItem(m),
      sizeAttributeId: m.sizeAttributeId,
      colorAttributeId: m.colorAttributeId,
      notes: m.notes,
      matrix: await this.matrix(m.templateId, m.sizeAttributeId, m.colorAttributeId),
      salesOrders: m.matrixOrders.filter((o) => o.salesOrder).map((o) => ({ id: o.salesOrder!.id, documentNumber: o.salesOrder!.documentNumber, status: o.salesOrder!.status, createdAt: o.salesOrder!.createdAt.toISOString() })),
      workOrderCount: m._count.workOrders,
    };
  }

  /** Colour rows × size columns of the template's variants; sizes and colours in attribute value order. */
  private async matrix(templateId: string, sizeAttributeId: string, colorAttributeId: string | null): Promise<GarmentMatrixDto> {
    const variants = await this.prisma.product.findMany({
      where: { templateId, isActive: true },
      select: { id: true, internalReference: true, salePrice: true, variantValues: { select: { attributeValue: { select: { id: true, attributeId: true } } } } },
    });
    const values = await this.prisma.productAttributeValue.findMany({
      where: { attributeId: { in: [sizeAttributeId, ...(colorAttributeId ? [colorAttributeId] : [])] } },
      orderBy: [{ sequence: 'asc' }, { name: 'asc' }],
    });
    const cellOf = (v: (typeof variants)[number]) => {
      const vals = v.variantValues.map((x) => x.attributeValue);
      return { size: vals.find((x) => x.attributeId === sizeAttributeId)?.id ?? null, color: colorAttributeId ? (vals.find((x) => x.attributeId === colorAttributeId)?.id ?? null) : null };
    };
    const used = variants.map(cellOf);
    const sizes = values.filter((v) => v.attributeId === sizeAttributeId && used.some((u) => u.size === v.id)).map((v) => ({ valueId: v.id, name: v.name }));
    const colors = colorAttributeId
      ? values.filter((v) => v.attributeId === colorAttributeId && used.some((u) => u.color === v.id)).map((v) => ({ valueId: v.id as string | null, name: v.name }))
      : [{ valueId: null, name: 'Semua' }];
    const cells = colors.flatMap((c) =>
      sizes.map((s) => {
        const v = variants.find((x) => {
          const u = cellOf(x);
          return u.size === s.valueId && u.color === c.valueId;
        });
        return { colorValueId: c.valueId, sizeValueId: s.valueId, productId: v?.id ?? null, sku: v?.internalReference ?? null, salePrice: v ? v.salePrice.toFixed(2) : null };
      }),
    );
    return { sizes, colors, cells };
  }

  async createModel(actor: ModuleActor, dto: GarmentModelDto): Promise<GarmentModelDetailDto> {
    const template = await this.prisma.productTemplate.findFirst({
      where: { id: dto.templateId, tenantId: actor.tenantId, companyId: actor.companyId },
      include: { attributes: { select: { attributeId: true } } },
    });
    if (!template) throw new BadRequestException('Template produk tidak ditemukan di perusahaan ini');
    if (template.productType !== 'GOODS') throw new BadRequestException('Model garmen memerlukan template bertipe barang');
    const attrs = new Set(template.attributes.map((a) => a.attributeId));
    const wanted = new Set([dto.sizeAttributeId, ...(dto.colorAttributeId ? [dto.colorAttributeId] : [])]);
    // Matrix cells must be unambiguous: the template varies by exactly size (and colour)
    if (dto.colorAttributeId === dto.sizeAttributeId || attrs.size !== wanted.size || [...wanted].some((a) => !attrs.has(a))) {
      throw new BadRequestException('Atribut template harus tepat ukuran (dan warna bila ada) agar matriks ukuran tidak ambigu');
    }
    try {
      const m = await this.prisma.garmentModel.create({
        data: { tenantId: actor.tenantId, companyId: actor.companyId, code: dto.code.toUpperCase(), name: dto.name.trim(), templateId: template.id, sizeAttributeId: dto.sizeAttributeId, colorAttributeId: dto.colorAttributeId ?? null, notes: dto.notes?.trim() || null },
      });
      await this.log(actor, 'garment.model.created', m.id, { code: m.code }, 'GarmentModel');
      return this.model(actor, m.id);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new ConflictException(`Kode model ${dto.code.toUpperCase()} sudah dipakai`);
      throw err;
    }
  }

  /**
   * Size-matrix quotation through the Sales module. Prices come from the variant (or a validated per-size
   * override), never from the client total. The request key is claimed first, so a retry cannot create a
   * second quotation.
   */
  async createMatrixOrder(actor: ModuleActor, modelId: string, dto: MatrixOrderDto): Promise<GarmentMatrixOrderResult> {
    const existing = await this.prisma.garmentMatrixOrder.findUnique({ where: { companyId_requestKey: { companyId: actor.companyId, requestKey: dto.requestKey } }, include: { salesOrder: { include: { lines: true } } } });
    if (existing) {
      if (!existing.salesOrder) throw new ConflictException('Pesanan dengan kunci ini sedang diproses. Tunggu sebentar lalu muat ulang.');
      return this.matrixResult(existing.salesOrder);
    }
    const m = await this.prisma.garmentModel.findFirst({ where: { id: modelId, tenantId: actor.tenantId, companyId: actor.companyId, isActive: true } });
    if (!m) throw new NotFoundException('Model garmen tidak ditemukan atau nonaktif');
    const ids = dto.cells.map((c) => c.productId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Satu varian hanya boleh muncul sekali dalam matriks');
    const variants = await this.prisma.product.findMany({
      where: { id: { in: ids }, templateId: m.templateId, companyId: actor.companyId, isActive: true },
      include: { variantValues: { select: { attributeValue: { select: { id: true, attributeId: true } } } } },
    });
    if (variants.length !== ids.length) throw new BadRequestException('Sel matriks harus varian aktif dari model ini');
    const sizePrice = new Map((dto.sizePrices ?? []).map((s) => [s.sizeValueId, new Prisma.Decimal(s.unitPrice)]));
    const lines = dto.cells
      .filter((c) => c.quantity > 0)
      .map((c, i) => {
        const v = variants.find((x) => x.id === c.productId)!;
        const size = v.variantValues.find((x) => x.attributeValue.attributeId === m.sizeAttributeId)?.attributeValue.id;
        const unitPrice = (size ? sizePrice.get(size) : undefined) ?? v.salePrice;
        return { sequence: i + 1, productId: v.id, quantity: c.quantity, uomId: v.baseUomId, unitPrice: Number(unitPrice.toFixed(2)), discountPercent: 0 };
      });
    if (lines.length === 0) throw new BadRequestException('Isi kuantitas minimal pada satu ukuran');

    let claim: { id: string };
    try {
      claim = await this.prisma.garmentMatrixOrder.create({ data: { tenantId: actor.tenantId, companyId: actor.companyId, modelId: m.id, requestKey: dto.requestKey, createdById: actor.userId } });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new ConflictException('Pesanan dengan kunci ini sedang diproses. Tunggu sebentar lalu muat ulang.');
      throw err;
    }
    try {
      const order: CreateSalesOrderDto = {
        customerId: dto.customerId,
        currencyCode: 'IDR',
        notes: [`Pesanan matriks ukuran model ${m.code} ${m.name}`, dto.notes?.trim()].filter(Boolean).join('\n'),
        lines,
      };
      const so = await this.sales.createSalesOrder(actor.tenantId, actor.companyId, actor.userId ?? '', order);
      await this.prisma.garmentMatrixOrder.update({ where: { id: claim.id }, data: { salesOrderId: so.id } });
      await this.log(actor, 'garment.matrix_order.created', m.id, { salesOrderId: so.id, lines: lines.length }, 'GarmentModel');
      const stored = await this.prisma.salesOrder.findUniqueOrThrow({ where: { id: so.id }, include: { lines: true } });
      return this.matrixResult(stored);
    } catch (err) {
      // Nothing was created in Sales: release the key so the user can correct and resubmit
      await this.prisma.garmentMatrixOrder.deleteMany({ where: { id: claim.id, salesOrderId: null } });
      throw err;
    }
  }

  private matrixResult(so: Prisma.SalesOrderGetPayload<{ include: { lines: true } }>): GarmentMatrixOrderResult {
    const qty = sum(so.lines.map((l) => l.quantity));
    const amount = sum(so.lines.map((l) => money(l.unitPrice.mul(l.quantity))));
    return { salesOrderId: so.id, documentNumber: so.documentNumber, totalQuantity: q4(qty), totalAmount: amount.toFixed(2) };
  }

  // -------------------------------------------------------------
  // WORK ORDERS
  // -------------------------------------------------------------

  private readonly woInclude = {
    model: { select: { name: true } },
    salesOrder: { select: { documentNumber: true } },
    responsible: { select: { fullName: true } },
    lines: { include: { product: { select: { name: true, internalReference: true } } }, orderBy: { product: { name: 'asc' } } },
  } satisfies Prisma.GarmentWorkOrderInclude;

  private toWoItem(w: Prisma.GarmentWorkOrderGetPayload<{ include: GarmentService['woInclude'] }>): GarmentWorkOrderListItemDto {
    return {
      id: w.id,
      number: w.number,
      modelName: w.model.name,
      status: w.status,
      salesOrderId: w.salesOrderId,
      salesOrderNumber: w.salesOrder?.documentNumber ?? null,
      responsibleName: w.responsible?.fullName ?? null,
      dueDate: w.dueDate ? w.dueDate.toISOString().slice(0, 10) : null,
      plannedQuantity: q4(sum(w.lines.map((l) => l.plannedQuantity))),
      completedQuantity: q4(sum(w.lines.map((l) => l.completedQuantity))),
      version: w.version,
    };
  }

  async workOrders(actor: ModuleActor, q: QueryWorkOrdersDto): Promise<PageResult<GarmentWorkOrderListItemDto>> {
    const page = q.page ?? 1;
    const limit = q.limit ?? 50;
    const where: Prisma.GarmentWorkOrderWhereInput = {
      tenantId: actor.tenantId,
      companyId: actor.companyId,
      ...(q.status ? { status: q.status } : {}),
      ...(q.salesOrderId ? { salesOrderId: q.salesOrderId } : {}),
      ...(q.modelId ? { modelId: q.modelId } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.garmentWorkOrder.count({ where }),
      this.prisma.garmentWorkOrder.findMany({ where, include: this.woInclude, orderBy: [{ dueDate: { sort: 'asc', nulls: 'last' } }, { createdAt: 'desc' }], skip: (page - 1) * limit, take: limit }),
    ]);
    return { items: rows.map((w) => this.toWoItem(w)), total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) };
  }

  async workOrder(actor: ModuleActor, id: string): Promise<GarmentWorkOrderDetailDto> {
    const w = await this.prisma.garmentWorkOrder.findFirst({
      where: { id, tenantId: actor.tenantId, companyId: actor.companyId },
      include: { ...this.woInclude, logs: { include: { user: { select: { fullName: true } } }, orderBy: { createdAt: 'desc' }, take: 100 } },
    });
    if (!w) throw new NotFoundException('Perintah kerja tidak ditemukan');
    return {
      ...this.toWoItem(w),
      modelId: w.modelId,
      responsibleId: w.responsibleId,
      notes: w.notes,
      completedAt: w.completedAt?.toISOString() ?? null,
      lines: w.lines.map((l) => ({ id: l.id, productId: l.productId, productName: l.product.name, sku: l.product.internalReference, plannedQuantity: q4(l.plannedQuantity), completedQuantity: q4(l.completedQuantity) })),
      logs: w.logs.map((g) => ({ id: g.id, note: g.note, userName: g.user?.fullName ?? null, createdAt: g.createdAt.toISOString(), quantities: (g.quantities as Record<string, string> | null) ?? null })),
    };
  }

  async createWorkOrder(actor: ModuleActor, dto: WorkOrderDto): Promise<GarmentWorkOrderDetailDto> {
    const m = await this.prisma.garmentModel.findFirst({ where: { id: dto.modelId, tenantId: actor.tenantId, companyId: actor.companyId } });
    if (!m) throw new BadRequestException('Model garmen tidak ditemukan');
    const ids = dto.lines.map((l) => l.productId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Satu varian hanya boleh muncul sekali');
    const count = await this.prisma.product.count({ where: { id: { in: ids }, templateId: m.templateId, companyId: actor.companyId } });
    if (count !== ids.length) throw new BadRequestException('Baris harus varian dari model ini');
    if (dto.salesOrderId) {
      const so = await this.prisma.salesOrder.findFirst({ where: { id: dto.salesOrderId, tenantId: actor.tenantId, companyId: actor.companyId }, select: { id: true } });
      if (!so) throw new BadRequestException('Pesanan penjualan tidak ditemukan di perusahaan ini');
    }
    await assertCompanyUser(this.prisma, actor.tenantId, actor.companyId, dto.responsibleId, 'Penanggung jawab');
    const id = await this.prisma.$transaction(async (tx) => {
      const number = await nextDocumentNumber(tx, actor.tenantId, actor.companyId, 'GARMENT_WORK_ORDER', 'WO');
      const w = await tx.garmentWorkOrder.create({
        data: {
          tenantId: actor.tenantId,
          companyId: actor.companyId,
          number,
          modelId: m.id,
          salesOrderId: dto.salesOrderId ?? null,
          responsibleId: dto.responsibleId ?? null,
          dueDate: dto.dueDate ? new Date(`${dto.dueDate.slice(0, 10)}T00:00:00.000Z`) : null,
          notes: dto.notes?.trim() || null,
          createdById: actor.userId,
          lines: { create: dto.lines.map((l) => ({ productId: l.productId, plannedQuantity: new Prisma.Decimal(l.plannedQuantity) })) },
          logs: { create: { userId: actor.userId, note: 'Perintah kerja dibuat' } },
        },
      });
      return w.id;
    }, TX);
    await this.log(actor, 'garment.work_order.created', id, { modelId: m.id, lines: dto.lines.length });
    return this.workOrder(actor, id);
  }

  async setStatus(actor: ModuleActor, id: string, dto: WorkOrderStatusDto): Promise<GarmentWorkOrderDetailDto> {
    const w = await this.prisma.garmentWorkOrder.findFirst({ where: { id, tenantId: actor.tenantId, companyId: actor.companyId } });
    if (!w) throw new NotFoundException('Perintah kerja tidak ditemukan');
    if (!TRANSITIONS[w.status]!.includes(dto.status)) throw new BadRequestException(`Status tidak dapat berubah dari ${w.status} ke ${dto.status}`);
    await this.prisma.$transaction(async (tx) => {
      // Conditional on version and current status: a second, concurrent completion changes nothing
      const res = await tx.garmentWorkOrder.updateMany({
        where: { id, version: dto.version, status: w.status },
        data: { status: dto.status, completedAt: dto.status === 'COMPLETED' ? new Date() : null, version: { increment: 1 } },
      });
      if (res.count === 0) throw new ConflictException(CONCURRENCY);
      await tx.garmentWorkOrderLog.create({ data: { workOrderId: id, userId: actor.userId, note: `Status: ${w.status} → ${dto.status}` } });
    }, TX);
    await this.log(actor, 'garment.work_order.status_changed', id, { from: w.status, to: dto.status });
    return this.workOrder(actor, id);
  }

  async progress(actor: ModuleActor, id: string, dto: WorkOrderProgressDto): Promise<GarmentWorkOrderDetailDto> {
    await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM mod_garment_work_orders WHERE id = ${id} AND "tenantId" = ${actor.tenantId} AND "companyId" = ${actor.companyId} FOR UPDATE`;
      if (rows.length === 0) throw new NotFoundException('Perintah kerja tidak ditemukan');
      const w = await tx.garmentWorkOrder.findUniqueOrThrow({ where: { id }, include: { lines: true } });
      if (w.version !== dto.version) throw new ConflictException(CONCURRENCY);
      if (w.status !== 'PLANNED' && w.status !== 'IN_PROGRESS') throw new BadRequestException('Progres hanya dapat dicatat untuk perintah kerja yang direncanakan atau sedang berjalan');
      const quantities: Record<string, string> = {};
      for (const p of dto.lines) {
        const line = w.lines.find((l) => l.id === p.lineId);
        if (!line) throw new BadRequestException('Baris perintah kerja tidak ditemukan');
        const next = line.completedQuantity.add(p.quantity);
        if (next.gt(line.plannedQuantity)) throw new BadRequestException(`Kuantitas selesai melebihi rencana (${line.plannedQuantity.toFixed(0)})`);
        await tx.garmentWorkOrderLine.update({ where: { id: line.id }, data: { completedQuantity: next } });
        quantities[line.id] = String(p.quantity);
      }
      await tx.garmentWorkOrder.update({ where: { id }, data: { status: 'IN_PROGRESS', version: { increment: 1 } } });
      await tx.garmentWorkOrderLog.create({ data: { workOrderId: id, userId: actor.userId, note: dto.note.trim(), quantities: dto.lines.length ? quantities : Prisma.JsonNull } });
    }, TX);
    await this.log(actor, 'garment.work_order.progress', id, { lines: dto.lines.length });
    return this.workOrder(actor, id);
  }

  /** Smart Buttons on a Sales Order. */
  async forSalesOrder(actor: ModuleActor, salesOrderId: string): Promise<{ workOrderCount: number; model: { id: string; name: string } | null }> {
    const [count, link] = await Promise.all([
      this.prisma.garmentWorkOrder.count({ where: { tenantId: actor.tenantId, companyId: actor.companyId, salesOrderId } }),
      this.prisma.garmentMatrixOrder.findFirst({ where: { tenantId: actor.tenantId, companyId: actor.companyId, salesOrderId }, include: { model: { select: { id: true, name: true } } } }),
    ]);
    return { workOrderCount: count, model: link ? { id: link.model.id, name: link.model.name } : null };
  }

  private async log(actor: ModuleActor, action: string, entityId: string, payload: Record<string, unknown>, entity = 'GarmentWorkOrder'): Promise<void> {
    await this.audit.log({ tenantId: actor.tenantId, companyId: actor.companyId, userId: actor.userId, action, entity, entityId, payload });
  }
}

