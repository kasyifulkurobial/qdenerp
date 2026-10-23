import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../core/prisma/prisma.service';
import { AuditService } from '../../core/audit/audit.service';
import { SalesRepository } from './sales.repository';
import {
  CreateSalesOrderDto,
  UpdateSalesOrderDto,
  CancelSalesOrderDto,
  QuerySalesOrderDto,
  CreateSalesOrderLineDto,
} from './dto/sales.dto';
import {
  SalesOrderDetailDto,
  PaginatedSalesOrdersResponse,
  SalesDashboardMetricsDto,
  SalesOrderStatus,
} from '@nusa-erp/core-manifest';

import { PdfService } from '../../common/pdf/pdf.service.js';
import { DomainEventsService } from '../../core/events/domain-events.service';

@Injectable()
export class SalesService {
  private readonly logger = new Logger(SalesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly salesRepository: SalesRepository,
    private readonly pdfService: PdfService,
    private readonly domainEvents: DomainEventsService,
  ) {}

  // -------------------------------------------------------------
  // MODULE ACTIVATION GUARD CHECK
  // -------------------------------------------------------------
  private async assertModuleActive(tenantId: string): Promise<void> {
    const install = await this.prisma.moduleInstallation.findFirst({
      where: { tenantId, moduleId: 'sales', status: 'INSTALLED' },
    });
    if (!install) {
      throw new ForbiddenException(
        'Modul Sales belum dipasang atau sedang dinonaktifkan pada perusahaan ini.',
      );
    }
  }

  // -------------------------------------------------------------
  // QUERY METHODS
  // -------------------------------------------------------------

  async findQuotations(
    tenantId: string,
    companyId: string,
    query: QuerySalesOrderDto,
  ): Promise<PaginatedSalesOrdersResponse> {
    await this.assertModuleActive(tenantId);
    return this.salesRepository.findMany(tenantId, companyId, query, [
      'DRAFT',
      'SENT',
    ]);
  }

  async findOrders(
    tenantId: string,
    companyId: string,
    query: QuerySalesOrderDto,
  ): Promise<PaginatedSalesOrdersResponse> {
    await this.assertModuleActive(tenantId);
    return this.salesRepository.findMany(tenantId, companyId, query, [
      'CONFIRMED',
      'CANCELLED',
    ]);
  }

  async findById(
    tenantId: string,
    companyId: string,
    id: string,
  ): Promise<SalesOrderDetailDto> {
    await this.assertModuleActive(tenantId);
    const order = await this.salesRepository.findById(tenantId, companyId, id);
    if (!order) {
      throw new NotFoundException(
        `Dokumen penjualan dengan ID "${id}" tidak ditemukan dalam perusahaan aktif.`,
      );
    }
    return order;
  }

  async getDashboardMetrics(
    tenantId: string,
    companyId: string,
  ): Promise<SalesDashboardMetricsDto> {
    await this.assertModuleActive(tenantId);
    return this.salesRepository.getDashboardMetrics(tenantId, companyId);
  }

  // -------------------------------------------------------------
  // CREATE QUOTATION / SALES ORDER
  // -------------------------------------------------------------

  async createSalesOrder(
    tenantId: string,
    companyId: string,
    userId: string,
    dto: CreateSalesOrderDto,
  ): Promise<SalesOrderDetailDto> {
    await this.assertModuleActive(tenantId);

    if (!dto.lines || dto.lines.length === 0) {
      throw new BadRequestException('Dokumen penjualan harus memiliki minimal 1 item produk.');
    }

    // 1. Validate Customer
    const customer = await this.prisma.contact.findFirst({
      where: { id: dto.customerId, tenantId, companyId, isActive: true },
      include: {
        addresses: {
          where: { isPrimary: true },
          take: 1,
        },
      },
    });
    if (!customer) {
      throw new BadRequestException(
        'Kontak pelanggan tidak valid, tidak aktif, atau tidak terdaftar dalam perusahaan ini.',
      );
    }

    const primaryAddress = customer.addresses[0];
    const customerAddressSnapshot = primaryAddress
      ? `${primaryAddress.street}, ${primaryAddress.city}, ${primaryAddress.province} ${primaryAddress.postalCode}`
      : null;

    // 2. Validate Optional CRM Opportunity
    if (dto.opportunityId) {
      const opp = await this.prisma.crmRecord.findFirst({
        where: {
          id: dto.opportunityId,
          tenantId,
          companyId,
          recordType: 'OPPORTUNITY',
        },
      });
      if (!opp) {
        throw new BadRequestException(
          'Peluang CRM yang ditautkan tidak ditemukan dalam perusahaan aktif.',
        );
      }
    }

    // 3. Compute and Validate Order Lines
    const { computedLines, docSubtotal, docDiscountTotal, docTotalAmount } =
      await this.computeOrderLines(tenantId, companyId, dto.lines);

    // 4. Atomic Execution inside Transaction
    const currentYear = dto.quotationDate
      ? new Date(dto.quotationDate).getFullYear()
      : new Date().getFullYear();

    const createdOrder = await this.prisma.$transaction(async (tx) => {
      const documentNumber = await this.salesRepository.generateDocumentNumber(
        tenantId,
        companyId,
        currentYear,
        tx,
      );

      const order = await tx.salesOrder.create({
        data: {
          tenantId,
          companyId,
          documentNumber,
          customerId: customer.id,
          opportunityId: dto.opportunityId || null,
          status: 'DRAFT',
          quotationDate: dto.quotationDate ? new Date(dto.quotationDate) : new Date(),
          expirationDate: dto.expirationDate ? new Date(dto.expirationDate) : null,
          currencyCode: dto.currencyCode || 'IDR',
          customerNameSnapshot: customer.name,
          customerAddressSnapshot,
          customerPhoneSnapshot: customer.phone || customer.mobile || null,
          customerEmailSnapshot: customer.email || null,
          subtotal: docSubtotal,
          discountTotal: docDiscountTotal,
          totalAmount: docTotalAmount,
          notes: dto.notes || null,
          termsAndConditions: dto.termsAndConditions || null,
          createdById: userId,
          lines: {
            create: computedLines.map((line, idx) => ({
              tenantId,
              companyId,
              sequence: line.sequence ?? (idx + 1) * 10,
              productId: line.productId,
              productNameSnapshot: line.productNameSnapshot,
              productSkuSnapshot: line.productSkuSnapshot,
              description: line.description,
              quantity: line.quantity,
              uomId: line.uomId,
              uomNameSnapshot: line.uomNameSnapshot,
              unitPrice: line.unitPrice,
              discountPercent: line.discountPercent,
              subtotal: line.subtotal,
              discountAmount: line.discountAmount,
              totalAmount: line.totalAmount,
            })),
          },
        },
      });

      return order;
    });

    await this.auditService.log({
      tenantId,
      companyId,
      userId,
      action: 'sales.order.created',
      entity: 'SalesOrder',
      entityId: createdOrder.id,
      payload: {
        documentNumber: createdOrder.documentNumber,
        customerName: customer.name,
        totalAmount: docTotalAmount.toString(),
      },
    });

    const result = await this.findById(tenantId, companyId, createdOrder.id);
    return result;
  }

  // -------------------------------------------------------------
  // UPDATE QUOTATION
  // -------------------------------------------------------------

  async updateSalesOrder(
    tenantId: string,
    companyId: string,
    userId: string,
    id: string,
    dto: UpdateSalesOrderDto,
  ): Promise<SalesOrderDetailDto> {
    await this.assertModuleActive(tenantId);

    const existing = await this.prisma.salesOrder.findFirst({
      where: { id, tenantId, companyId },
    });
    if (!existing) {
      throw new NotFoundException(
        `Dokumen penjualan dengan ID "${id}" tidak ditemukan.`,
      );
    }

    if (existing.status !== 'DRAFT' && existing.status !== 'SENT') {
      throw new BadRequestException(
        'Hanya penawaran dengan status DRAFT atau SENT yang dapat diubah.',
      );
    }

    // Customer validation if changed
    let customerNameSnapshot = existing.customerNameSnapshot;
    let customerAddressSnapshot = existing.customerAddressSnapshot;
    let customerPhoneSnapshot = existing.customerPhoneSnapshot;
    let customerEmailSnapshot = existing.customerEmailSnapshot;

    if (dto.customerId && dto.customerId !== existing.customerId) {
      const customer = await this.prisma.contact.findFirst({
        where: { id: dto.customerId, tenantId, companyId, isActive: true },
        include: { addresses: { where: { isPrimary: true }, take: 1 } },
      });
      if (!customer) {
        throw new BadRequestException('Kontak pelanggan tidak valid atau tidak aktif.');
      }
      customerNameSnapshot = customer.name;
      const addr = customer.addresses[0];
      customerAddressSnapshot = addr
        ? `${addr.street}, ${addr.city}, ${addr.province} ${addr.postalCode}`
        : null;
      customerPhoneSnapshot = customer.phone || customer.mobile || null;
      customerEmailSnapshot = customer.email || null;
    }

    // Optional CRM Opportunity check
    if (dto.opportunityId) {
      const opp = await this.prisma.crmRecord.findFirst({
        where: { id: dto.opportunityId, tenantId, companyId, recordType: 'OPPORTUNITY' },
      });
      if (!opp) {
        throw new BadRequestException('Peluang CRM tidak valid.');
      }
    }

    // Execute atomic update
    await this.prisma.$transaction(async (tx) => {
      let docSubtotal = existing.subtotal;
      let docDiscountTotal = existing.discountTotal;
      let docTotalAmount = existing.totalAmount;

      if (dto.lines) {
        if (dto.lines.length === 0) {
          throw new BadRequestException('Dokumen penjualan harus memiliki minimal 1 item.');
        }

        const comp = await this.computeOrderLines(tenantId, companyId, dto.lines);
        docSubtotal = comp.docSubtotal;
        docDiscountTotal = comp.docDiscountTotal;
        docTotalAmount = comp.docTotalAmount;

        // Delete previous lines and recreate
        await tx.salesOrderLine.deleteMany({
          where: { salesOrderId: id },
        });

        await tx.salesOrderLine.createMany({
          data: comp.computedLines.map((line, idx) => ({
            tenantId,
            companyId,
            salesOrderId: id,
            sequence: line.sequence ?? (idx + 1) * 10,
            productId: line.productId,
            productNameSnapshot: line.productNameSnapshot,
            productSkuSnapshot: line.productSkuSnapshot,
            description: line.description,
            quantity: line.quantity,
            uomId: line.uomId,
            uomNameSnapshot: line.uomNameSnapshot,
            unitPrice: line.unitPrice,
            discountPercent: line.discountPercent,
            subtotal: line.subtotal,
            discountAmount: line.discountAmount,
            totalAmount: line.totalAmount,
          })),
        });
      }

      await tx.salesOrder.update({
        where: { id },
        data: {
          customerId: dto.customerId ?? existing.customerId,
          opportunityId: dto.opportunityId !== undefined ? dto.opportunityId : existing.opportunityId,
          quotationDate: dto.quotationDate ? new Date(dto.quotationDate) : existing.quotationDate,
          expirationDate: dto.expirationDate !== undefined ? (dto.expirationDate ? new Date(dto.expirationDate) : null) : existing.expirationDate,
          currencyCode: dto.currencyCode ?? existing.currencyCode,
          customerNameSnapshot,
          customerAddressSnapshot,
          customerPhoneSnapshot,
          customerEmailSnapshot,
          subtotal: docSubtotal,
          discountTotal: docDiscountTotal,
          totalAmount: docTotalAmount,
          notes: dto.notes !== undefined ? dto.notes : existing.notes,
          termsAndConditions: dto.termsAndConditions !== undefined ? dto.termsAndConditions : existing.termsAndConditions,
          updatedById: userId,
          version: { increment: 1 },
        },
      });
    });

    await this.auditService.log({
      tenantId,
      companyId,
      userId,
      action: 'sales.order.updated',
      entity: 'SalesOrder',
      entityId: id,
      payload: {
        documentNumber: existing.documentNumber,
      },
    });

    return this.findById(tenantId, companyId, id);
  }

  // -------------------------------------------------------------
  // WORKFLOW TRANSITIONS
  // -------------------------------------------------------------

  async markAsSent(
    tenantId: string,
    companyId: string,
    userId: string,
    id: string,
  ): Promise<SalesOrderDetailDto> {
    await this.assertModuleActive(tenantId);

    const existing = await this.prisma.salesOrder.findFirst({
      where: { id, tenantId, companyId },
    });
    if (!existing) {
      throw new NotFoundException(`Dokumen penjualan tidak ditemukan.`);
    }

    if (existing.status !== 'DRAFT') {
      throw new BadRequestException(
        `Hanya dokumen berstatus DRAFT yang dapat ditandai telah dikirim. Status saat ini: ${existing.status}`,
      );
    }

    await this.prisma.salesOrder.update({
      where: { id },
      data: {
        status: 'SENT',
        updatedById: userId,
        version: { increment: 1 },
      },
    });

    await this.auditService.log({
      tenantId,
      companyId,
      userId,
      action: 'sales.order.sent',
      entity: 'SalesOrder',
      entityId: id,
      payload: { documentNumber: existing.documentNumber },
    });

    return this.findById(tenantId, companyId, id);
  }

  async confirmOrder(
    tenantId: string,
    companyId: string,
    userId: string,
    id: string,
  ): Promise<SalesOrderDetailDto> {
    await this.assertModuleActive(tenantId);

    const existing = await this.prisma.salesOrder.findFirst({
      where: { id, tenantId, companyId },
      include: { lines: true },
    });
    if (!existing) {
      throw new NotFoundException(`Dokumen penjualan tidak ditemukan.`);
    }

    if (existing.status !== 'DRAFT' && existing.status !== 'SENT') {
      throw new BadRequestException(
        `Hanya penawaran DRAFT atau SENT yang dapat dikonfirmasi menjadi pesanan penjualan. Status saat ini: ${existing.status}`,
      );
    }

    if (existing.lines.length === 0) {
      throw new BadRequestException('Pesanan tidak dapat dikonfirmasi tanpa item produk.');
    }

    // Atomic update with optimistic concurrency control
    const updated = await this.prisma.salesOrder.updateMany({
      where: {
        id,
        tenantId,
        companyId,
        version: existing.version,
      },
      data: {
        status: 'CONFIRMED',
        confirmedAt: new Date(),
        updatedById: userId,
        version: { increment: 1 },
      },
    });

    if (updated.count === 0) {
      throw new ConflictException(
        'Konflik konkurensi: Dokumen telah diubah oleh pengguna lain. Silakan muat ulang data.',
      );
    }

    await this.auditService.log({
      tenantId,
      companyId,
      userId,
      action: 'sales.order.confirmed',
      entity: 'SalesOrder',
      entityId: id,
      payload: {
        documentNumber: existing.documentNumber,
        totalAmount: existing.totalAmount.toString(),
      },
    });

    await this.domainEvents.emit('sales.order.confirmed', { tenantId, companyId, userId, orderId: id });

    return this.findById(tenantId, companyId, id);
  }

  async cancelOrder(
    tenantId: string,
    companyId: string,
    userId: string,
    id: string,
    dto: CancelSalesOrderDto,
  ): Promise<SalesOrderDetailDto> {
    await this.assertModuleActive(tenantId);

    const existing = await this.prisma.salesOrder.findFirst({
      where: { id, tenantId, companyId },
    });
    if (!existing) {
      throw new NotFoundException(`Dokumen penjualan tidak ditemukan.`);
    }

    if (existing.status === 'CANCELLED') {
      throw new BadRequestException('Dokumen penjualan ini sudah dibatalkan sebelumnya.');
    }

    await this.prisma.salesOrder.update({
      where: { id },
      data: {
        status: 'CANCELLED',
        cancelledAt: new Date(),
        cancelReason: dto.reason,
        updatedById: userId,
        version: { increment: 1 },
      },
    });

    await this.auditService.log({
      tenantId,
      companyId,
      userId,
      action: 'sales.order.cancelled',
      entity: 'SalesOrder',
      entityId: id,
      payload: {
        documentNumber: existing.documentNumber,
        reason: dto.reason,
      },
    });

    await this.domainEvents.emit('sales.order.cancelled', { tenantId, companyId, userId, orderId: id });

    return this.findById(tenantId, companyId, id);
  }

  // -------------------------------------------------------------
  // PRIVATE HELPER: VALIDATE & COMPUTE ORDER LINES
  // -------------------------------------------------------------

  private async computeOrderLines(
    tenantId: string,
    companyId: string,
    lines: CreateSalesOrderLineDto[],
  ) {
    let docSubtotal = new Prisma.Decimal(0);
    let docDiscountTotal = new Prisma.Decimal(0);

    const computedLines = [];

    for (const line of lines) {
      let productName = 'Item Layanan Kustom';
      let productSku: string | null = null;
      let uomName = 'Unit';

      // 1. Validate Product if specified
      if (line.productId) {
        const product = await this.prisma.product.findFirst({
          where: {
            id: line.productId,
            tenantId,
            companyId,
            isActive: true,
          },
          include: {
            baseUom: true,
          },
        });
        if (!product) {
          throw new BadRequestException(
            `Produk dengan ID "${line.productId}" tidak ditemukan atau tidak aktif.`,
          );
        }

        if (!product.canBeSold) {
          throw new BadRequestException(
            `Produk "${product.name}" tidak dikonfigurasi untuk dapat dijual (canBeSold = false).`,
          );
        }

        // Validate UoM Category compatibility
        const selectedUom = await this.prisma.uom.findFirst({
          where: { id: line.uomId, tenantId, isActive: true },
        });
        if (!selectedUom) {
          throw new BadRequestException('Satuan ukuran (UoM) tidak valid atau tidak aktif.');
        }

        if (selectedUom.categoryId !== product.baseUom.categoryId) {
          throw new BadRequestException(
            `Satuan "${selectedUom.name}" tidak kompatibel dengan kategori satuan produk "${product.name}".`,
          );
        }

        productName = product.name;
        productSku = product.internalReference;
        uomName = selectedUom.name;
      } else {
        // Free-text service line
        const selectedUom = await this.prisma.uom.findFirst({
          where: { id: line.uomId, tenantId, isActive: true },
        });
        if (!selectedUom) {
          throw new BadRequestException('Satuan ukuran (UoM) tidak valid.');
        }
        productName = line.description || 'Layanan Non-Master';
        uomName = selectedUom.name;
      }

      // Calculations with explicit Decimal precision
      const qty = new Prisma.Decimal(line.quantity);
      const unitPrice = new Prisma.Decimal(line.unitPrice);
      const discountPercent = new Prisma.Decimal(line.discountPercent || 0);

      if (qty.lte(0)) {
        throw new BadRequestException('Kuantitas item harus lebih besar dari 0.');
      }
      if (unitPrice.lt(0)) {
        throw new BadRequestException('Harga satuan tidak boleh negatif.');
      }
      if (discountPercent.lt(0) || discountPercent.gt(100)) {
        throw new BadRequestException('Persentase diskon harus di antara 0% dan 100%.');
      }

      // Gross Line Subtotal = Qty * Price
      const lineSubtotal = qty
        .mul(unitPrice)
        .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

      // Line Discount = Subtotal * (DiscountPercent / 100)
      const lineDiscount = lineSubtotal
        .mul(discountPercent)
        .div(100)
        .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

      // Line Net Total = Subtotal - Discount
      const lineTotal = lineSubtotal
        .sub(lineDiscount)
        .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

      docSubtotal = docSubtotal.add(lineSubtotal);
      docDiscountTotal = docDiscountTotal.add(lineDiscount);

      computedLines.push({
        sequence: line.sequence,
        productId: line.productId || null,
        productNameSnapshot: productName,
        productSkuSnapshot: productSku,
        description: line.description || null,
        quantity: qty,
        uomId: line.uomId,
        uomNameSnapshot: uomName,
        unitPrice,
        discountPercent,
        subtotal: lineSubtotal,
        discountAmount: lineDiscount,
        totalAmount: lineTotal,
      });
    }

    const docTotalAmount = docSubtotal
      .sub(docDiscountTotal)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

    return {
      computedLines,
      docSubtotal,
      docDiscountTotal,
      docTotalAmount,
    };
  }

  async generateOrderPdf(
    tenantId: string,
    companyId: string,
    id: string,
    type: 'quotation' | 'order',
  ): Promise<Buffer> {
    await this.assertModuleActive(tenantId);
    const order = await this.salesRepository.findById(tenantId, companyId, id);
    if (!order) {
      throw new NotFoundException('Dokumen penjualan tidak ditemukan');
    }

    const company = await this.prisma.company.findFirst({
      where: { id: companyId, tenantId },
    });
    if (!company) {
      throw new NotFoundException('Entitas perusahaan tidak ditemukan');
    }

    const isQuotation = type === 'quotation' || order.status === 'DRAFT' || order.status === 'SENT';

    return this.pdfService.generateCommercialDocumentPdf({
      documentType: isQuotation ? 'QUOTATION' : 'SALES_ORDER',
      documentTitle: isQuotation
        ? 'PENAWARAN HARGA (QUOTATION)'
        : 'SURAT PESANAN PENJUALAN (SALES ORDER)',
      documentNumber: order.documentNumber,
      date: new Date(order.quotationDate).toLocaleDateString('id-ID', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      }),
      validOrArrivalDateLabel: 'Berlaku Hingga',
      validOrArrivalDate: order.expirationDate
        ? new Date(order.expirationDate).toLocaleDateString('id-ID', {
            year: 'numeric',
            month: 'long',
            day: 'numeric',
          })
        : null,
      company: {
        name: company.name,
        code: company.code,
        address: 'Jl. Jenderal Sudirman Kav. 52-53, Jakarta Selatan',
        phone: '+62 21 555-0100',
        email: 'sales@nusa.co.id',
      },
      partner: {
        label: 'Pelanggan',
        name: order.customerName,
        address: order.customerAddressSnapshot,
        phone: order.customerPhoneSnapshot,
        email: order.customerEmailSnapshot,
      },
      creatorName: order.creatorName,
      currencyCode: order.currencyCode,
      lines: order.lines.map((l) => ({
        sequence: l.sequence,
        productName: l.productNameSnapshot,
        sku: l.productSkuSnapshot,
        description: l.description,
        quantity: Number(l.quantity),
        uom: l.uomNameSnapshot,
        unitPrice: Number(l.unitPrice),
        discountPercent: Number(l.discountPercent),
        totalAmount: Number(l.totalAmount),
      })),
      subtotal: Number(order.subtotal),
      discountTotal: Number(order.discountTotal),
      totalAmount: Number(order.totalAmount),
      notes: order.notes,
      termsAndConditions: order.termsAndConditions,
    });
  }
}
