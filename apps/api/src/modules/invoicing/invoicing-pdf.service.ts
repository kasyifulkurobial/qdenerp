import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../core/prisma/prisma.service';
import { PdfService } from '../../common/pdf/pdf.service';
import { InvoicesService, InvoicingActor } from './invoices.service';
import { PaymentsService } from './payments.service';

const TITLES = {
  CUSTOMER_INVOICE: 'FAKTUR PENJUALAN',
  CUSTOMER_CREDIT_NOTE: 'NOTA KREDIT PELANGGAN',
  VENDOR_BILL: 'TAGIHAN VENDOR',
  VENDOR_CREDIT_NOTE: 'NOTA KREDIT VENDOR',
} as const;

const NOT_TAX_DOCUMENT = 'Dokumen ini bukan Faktur Pajak dan tidak memuat perhitungan PPN/PPh.';

const idDate = (iso: string) => new Date(iso).toLocaleDateString('id-ID', { year: 'numeric', month: 'long', day: 'numeric' });

/** PDFs are rendered from stored document snapshots, never from the current product catalog. */
@Injectable()
export class InvoicingPdfService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pdf: PdfService,
    private readonly invoices: InvoicesService,
    private readonly payments: PaymentsService,
  ) {}

  async invoicePdf(actor: InvoicingActor, id: string): Promise<{ buffer: Buffer; filename: string }> {
    const inv = await this.invoices.get(actor, id);
    const company = await this.company(actor);
    const isCustomer = inv.documentType.startsWith('CUSTOMER');
    const number = inv.documentNumber ?? 'DRAF';
    const buffer = await this.pdf.generateCommercialDocumentPdf({
      documentType: inv.documentType,
      documentTitle: inv.isDownPayment && inv.documentType === 'CUSTOMER_INVOICE' ? 'FAKTUR UANG MUKA' : TITLES[inv.documentType],
      documentNumber: inv.status === 'DRAFT' ? `${number} (BELUM DIPOSTING)` : inv.status === 'CANCELLED' ? `${number} (DIBATALKAN)` : number,
      date: idDate(inv.invoiceDate),
      validOrArrivalDateLabel: 'Jatuh Tempo',
      validOrArrivalDate: inv.dueDate ? idDate(inv.dueDate) : null,
      company,
      partner: {
        label: isCustomer ? 'Pelanggan' : 'Vendor',
        name: inv.partnerName,
        address: inv.partnerAddressSnapshot,
        reference: inv.vendorReference,
      },
      creatorName: inv.createdByName,
      currencyCode: inv.currencyCode,
      lines: inv.lines.map((l) => ({
        sequence: l.sequence,
        productName: l.productNameSnapshot,
        sku: l.productSkuSnapshot,
        description: l.description,
        quantity: Number(l.quantity),
        uom: l.uomNameSnapshot ?? '',
        unitPrice: Number(l.unitPrice),
        discountPercent: Number(l.discountPercent),
        totalAmount: Number(l.totalAmount),
      })),
      subtotal: Number(inv.subtotal),
      discountTotal: Number(inv.discountTotal),
      totalAmount: Number(inv.totalAmount),
      summaryRows:
        inv.status === 'POSTED'
          ? [
              { label: 'Telah Dibayar / Dikreditkan:', amount: Number(inv.amountPaid) },
              { label: 'SISA TAGIHAN:', amount: Number(inv.amountDue), bold: true },
            ]
          : [],
      notes: [inv.originDocumentNumber ? `Dokumen sumber: ${inv.originDocumentNumber}` : null, inv.notes].filter(Boolean).join('\n') || null,
      footerNote: NOT_TAX_DOCUMENT,
    });
    return { buffer, filename: `${number.replace(/\//g, '-')}.pdf` };
  }

  async paymentPdf(actor: InvoicingActor, id: string): Promise<{ buffer: Buffer; filename: string }> {
    const p = await this.payments.get(actor, id);
    const company = await this.company(actor);
    const active = p.allocations.filter((a) => a.status === 'ACTIVE' || p.status === 'CANCELLED');
    const buffer = await this.pdf.generateCommercialDocumentPdf({
      documentType: 'PAYMENT_RECEIPT',
      documentTitle: p.direction === 'INBOUND' ? 'TANDA TERIMA PEMBAYARAN' : 'BUKTI PENGELUARAN KAS/BANK',
      documentNumber: p.status === 'CANCELLED' ? `${p.paymentNumber} (DIBATALKAN)` : p.paymentNumber,
      date: idDate(p.paymentDate),
      validOrArrivalDateLabel: 'Jurnal',
      validOrArrivalDate: `${p.journalCode} — ${p.journalName}`,
      company,
      partner: { label: p.partnerType === 'CUSTOMER' ? 'Pelanggan' : 'Vendor', name: p.partnerName, reference: p.reference },
      creatorName: p.createdByName,
      currencyCode: 'IDR',
      lines: active.map((a, i) => ({
        sequence: i + 1,
        productName: `Pelunasan ${a.invoiceNumber ?? ''}`.trim(),
        quantity: 1,
        uom: '',
        unitPrice: Number(a.amount),
        discountPercent: 0,
        totalAmount: Number(a.amount),
      })),
      subtotal: Number(p.amount),
      discountTotal: 0,
      totalAmount: Number(p.amount),
      notes: 'Pembayaran tercatat di sistem. Dokumen ini tidak membuktikan dana telah diterima bank (belum direkonsiliasi).',
      footerNote: NOT_TAX_DOCUMENT,
    });
    return { buffer, filename: `${p.paymentNumber.replace(/\//g, '-')}.pdf` };
  }

  private async company(actor: InvoicingActor) {
    const company = await this.prisma.company.findFirst({ where: { id: actor.companyId, tenantId: actor.tenantId } });
    if (!company) throw new NotFoundException('Perusahaan tidak ditemukan');
    // Company has no address/logo fields yet; nothing is invented here
    return { name: company.name, code: company.code };
  }
}
