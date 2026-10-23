import { Injectable } from '@nestjs/common';
// eslint-disable-next-line @typescript-eslint/no-require-imports
import PDFDocument = require('pdfkit');

export interface CommercialPdfLine {
  sequence: number;
  productName: string;
  sku?: string | null;
  description?: string | null;
  quantity: number;
  uom: string;
  unitPrice: number;
  discountPercent: number;
  totalAmount: number;
}

export interface CommercialPdfDocument {
  documentType:
    | 'QUOTATION'
    | 'SALES_ORDER'
    | 'RFQ'
    | 'PURCHASE_ORDER'
    | 'CUSTOMER_INVOICE'
    | 'CUSTOMER_CREDIT_NOTE'
    | 'VENDOR_BILL'
    | 'VENDOR_CREDIT_NOTE'
    | 'PAYMENT_RECEIPT'
    | 'POS_RECEIPT';
  documentTitle: string;
  documentNumber: string;
  date: string;
  validOrArrivalDateLabel: string;
  validOrArrivalDate?: string | null;
  company: {
    name: string;
    code: string;
    address?: string | null;
    phone?: string | null;
    email?: string | null;
  };
  partner: {
    label: string; // e.g. "Vendor" or "Pelanggan"
    name: string;
    address?: string | null;
    phone?: string | null;
    email?: string | null;
    reference?: string | null;
  };
  creatorName?: string | null;
  currencyCode: string;
  lines: CommercialPdfLine[];
  subtotal: number;
  discountTotal: number;
  totalAmount: number;
  notes?: string | null;
  termsAndConditions?: string | null;
  /** Extra rows under the total, e.g. amount paid and balance due. */
  summaryRows?: Array<{ label: string; amount: number; bold?: boolean }>;
  /** Statement printed above the page footer, e.g. that the document is not a tax invoice. */
  footerNote?: string | null;
}

@Injectable()
export class PdfService {
  /**
   * Generates a professional A4 commercial document PDF buffer
   */
  async generateCommercialDocumentPdf(docData: CommercialPdfDocument): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({
        size: 'A4',
        margin: 40,
        bufferPages: true,
        info: {
          Title: `${docData.documentTitle} - ${docData.documentNumber}`,
          Author: docData.company.name,
          Subject: docData.documentNumber,
        },
      });

      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', (err: Error) => reject(err));

      const primaryColor = '#344C40'; // Deep Sage
      const accentColor = '#79A88B'; // Sage
      const tableHeaderBg = '#EAF3EB'; // Soft Sage
      const mutedColor = '#63776B';

      // 1. TOP BRANDING BAR
      doc.rect(40, 40, 515, 4).fill(accentColor);

      // 2. HEADER
      doc.y = 52;
      doc
        .fontSize(16)
        .fillColor(primaryColor)
        .font('Helvetica-Bold')
        .text(docData.company.name, 40, 52);

      doc
        .fontSize(9)
        .font('Helvetica')
        .fillColor(mutedColor)
        .text(`Entitas Bisnis: ${docData.company.code}`, 40, 72);

      if (docData.company.address) {
        doc.text(docData.company.address, 40, 84, { width: 250 });
      }

      // Title & Document Number (Top Right)
      doc
        .fontSize(14)
        .font('Helvetica-Bold')
        .fillColor(primaryColor)
        .text(docData.documentTitle, 300, 52, { align: 'right', width: 255 });

      doc
        .fontSize(12)
        .font('Helvetica-Bold')
        .fillColor(accentColor)
        .text(docData.documentNumber, 300, 70, { align: 'right', width: 255 });

      doc.rect(40, 115, 515, 1).fill('#E4EAE3');

      // 3. PARTNER & METADATA SECTION
      const metaY = 125;

      // Left Box: Partner Details
      doc
        .fontSize(9)
        .font('Helvetica-Bold')
        .fillColor(primaryColor)
        .text(`KEPADA (${docData.partner.label.toUpperCase()}):`, 40, metaY);

      doc
        .fontSize(10)
        .font('Helvetica-Bold')
        .fillColor('#1A2E24')
        .text(docData.partner.name, 40, metaY + 14);

      let partnerCurrentY = metaY + 28;
      doc.fontSize(8.5).font('Helvetica').fillColor(mutedColor);

      if (docData.partner.address) {
        doc.text(docData.partner.address, 40, partnerCurrentY, { width: 240 });
        partnerCurrentY += 20;
      }
      if (docData.partner.phone) {
        doc.text(`Telp: ${docData.partner.phone}`, 40, partnerCurrentY);
        partnerCurrentY += 12;
      }
      if (docData.partner.email) {
        doc.text(`Email: ${docData.partner.email}`, 40, partnerCurrentY);
      }

      // Right Box: Document Metadata Table
      const metaRightX = 330;
      doc
        .fontSize(9)
        .font('Helvetica-Bold')
        .fillColor(primaryColor)
        .text('DETAIL DOKUMEN:', metaRightX, metaY);

      const renderMetaRow = (label: string, val: string, y: number) => {
        doc.fontSize(8.5).font('Helvetica').fillColor(mutedColor).text(label, metaRightX, y);
        doc
          .font('Helvetica-Bold')
          .fillColor('#1A2E24')
          .text(val, metaRightX + 110, y, { align: 'right', width: 115 });
      };

      renderMetaRow('Tanggal Dokumen:', docData.date, metaY + 16);
      if (docData.validOrArrivalDate) {
        renderMetaRow(
          `${docData.validOrArrivalDateLabel}:`,
          docData.validOrArrivalDate,
          metaY + 30,
        );
      }
      renderMetaRow('Mata Uang:', docData.currencyCode, metaY + 44);
      if (docData.creatorName) {
        renderMetaRow('Petugas:', docData.creatorName, metaY + 58);
      }

      // 4. ITEMS TABLE
      const tableTopY = Math.max(partnerCurrentY + 20, metaY + 80);
      doc.y = tableTopY;

      // Table Header
      doc.rect(40, tableTopY, 515, 20).fill(tableHeaderBg);

      doc
        .fontSize(8.5)
        .font('Helvetica-Bold')
        .fillColor(primaryColor)
        .text('No.', 45, tableTopY + 5, { width: 25 })
        .text('Deskripsi / Produk', 75, tableTopY + 5, { width: 185 })
        .text('Kuantitas', 265, tableTopY + 5, { width: 65, align: 'right' })
        .text('Harga Satuan', 335, tableTopY + 5, { width: 75, align: 'right' })
        .text('Diskon', 415, tableTopY + 5, { width: 45, align: 'right' })
        .text('Jumlah (IDR)', 465, tableTopY + 5, { width: 85, align: 'right' });

      let currentY = tableTopY + 24;

      docData.lines.forEach((line, idx) => {
        // Page break if too close to bottom
        if (currentY > 710) {
          doc.addPage();
          currentY = 50;
        }

        const isEven = idx % 2 === 1;
        if (isEven) {
          doc.rect(40, currentY - 2, 515, 18).fill('#FAFAF6');
        }

        doc
          .fontSize(8.5)
          .font('Helvetica')
          .fillColor('#222222')
          .text(String(line.sequence || idx + 1), 45, currentY, { width: 25 });

        // Product Name and SKU
        const productText = line.sku
          ? `[${line.sku}] ${line.productName}`
          : line.productName;

        doc.text(productText, 75, currentY, { width: 185 });

        // Quantity + UoM
        doc.text(
          `${Number(line.quantity).toLocaleString('id-ID')} ${line.uom}`,
          265,
          currentY,
          { width: 65, align: 'right' },
        );

        // Unit Price
        doc.text(
          `Rp ${Math.round(line.unitPrice).toLocaleString('id-ID')}`,
          335,
          currentY,
          { width: 75, align: 'right' },
        );

        // Discount
        doc.text(
          line.discountPercent > 0 ? `${line.discountPercent}%` : '—',
          415,
          currentY,
          { width: 45, align: 'right' },
        );

        // Total Amount
        doc
          .font('Helvetica-Bold')
          .text(
            `Rp ${Math.round(line.totalAmount).toLocaleString('id-ID')}`,
            465,
            currentY,
            { width: 85, align: 'right' },
          );

        currentY += 20;
      });

      // Bottom line of table
      doc.rect(40, currentY, 515, 1).fill('#E4EAE3');
      currentY += 10;

      // 5. TOTALS SECTION
      const totalsX = 350;
      const renderTotalLine = (label: string, amount: number, bold = false) => {
        doc
          .fontSize(8.5)
          .font(bold ? 'Helvetica-Bold' : 'Helvetica')
          .fillColor(bold ? primaryColor : mutedColor)
          .text(label, totalsX, currentY);

        doc
          .font(bold ? 'Helvetica-Bold' : 'Helvetica')
          .fillColor(bold ? primaryColor : '#222222')
          .text(`Rp ${Math.round(amount).toLocaleString('id-ID')}`, totalsX + 80, currentY, {
            align: 'right',
            width: 125,
          });
        currentY += 14;
      };

      renderTotalLine('Subtotal:', docData.subtotal);
      if (docData.discountTotal > 0) {
        renderTotalLine('Total Diskon:', docData.discountTotal);
      }
      currentY += 4;
      doc.rect(totalsX, currentY - 2, 205, 1).fill('#CCD7D0');
      renderTotalLine('TOTAL AKHIR:', docData.totalAmount, true);
      for (const row of docData.summaryRows ?? []) {
        renderTotalLine(row.label, row.amount, row.bold);
      }

      // 6. NOTES & SIGNATURES SECTION
      currentY = Math.max(currentY + 25, 620);
      if (currentY > 700) {
        doc.addPage();
        currentY = 50;
      }

      // Notes (Left)
      if (docData.notes || docData.termsAndConditions) {
        doc
          .fontSize(8)
          .font('Helvetica-Bold')
          .fillColor(primaryColor)
          .text('CATATAN & KETENTUAN:', 40, currentY);

        const notesText = [docData.notes, docData.termsAndConditions]
          .filter(Boolean)
          .join('\n');

        doc
          .fontSize(7.5)
          .font('Helvetica')
          .fillColor(mutedColor)
          .text(notesText, 40, currentY + 12, { width: 260 });
      }

      // Signatures (Right)
      const signX = 380;
      doc
        .fontSize(8)
        .font('Helvetica')
        .fillColor(mutedColor)
        .text('Disahkan & Diterbitkan Oleh:', signX, currentY, {
          align: 'center',
          width: 175,
        });

      doc.rect(signX + 20, currentY + 50, 135, 1).fill('#CCD7D0');

      doc
        .fontSize(8.5)
        .font('Helvetica-Bold')
        .fillColor(primaryColor)
        .text(docData.company.name, signX, currentY + 55, {
          align: 'center',
          width: 175,
        });

      // 7. FOOTER & PAGE NUMBERING
      const range = doc.bufferedPageRange();
      for (let i = range.start; i < range.start + range.count; i++) {
        doc.switchToPage(i);
        if (docData.footerNote) {
          doc.fontSize(7).font('Helvetica-Oblique').fillColor('#8A9992').text(docData.footerNote, 40, 788, { align: 'center', width: 515 });
        }
        doc
          .fontSize(7.5)
          .font('Helvetica')
          .fillColor('#8A9992')
          .text(
            `Nusa ERP — Dokumen Resmi Sistem | Halaman ${i + 1} dari ${range.count}`,
            40,
            800,
            { align: 'center', width: 515 },
          );
      }

      doc.end();
    });
  }
}
