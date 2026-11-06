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
  /** From the company profile (CompanyProfileService); missing fields are left out, never invented. */
  company: {
    name: string;
    code: string;
    address?: string | null;
    phone?: string | null;
    email?: string | null;
    npwp?: string | null;
    logo?: Buffer | null;
  };
  partner: {
    label: string; // e.g. "Vendor" or "Pelanggan"
    name: string;
    address?: string | null;
    phone?: string | null;
    email?: string | null;
    reference?: string | null;
    /** e.g. "NPWP 0012345678901000" */
    taxId?: string | null;
  };
  creatorName?: string | null;
  currencyCode: string;
  lines: CommercialPdfLine[];
  subtotal: number;
  discountTotal: number;
  totalAmount: number;
  notes?: string | null;
  termsAndConditions?: string | null;
  /** PPN rows between the discount and the total (Phase 17.2): untaxed amount, DPP nilai lain and tax per code. */
  taxRows?: Array<{ label: string; amount: number }>;
  /** Extra rows under the total, e.g. amount paid and balance due. */
  summaryRows?: Array<{ label: string; amount: number; bold?: boolean }>;
  /** Statement printed above the page footer, e.g. that the document is not a tax invoice. */
  footerNote?: string | null;
}

/** PDF rows for a taxed document: untaxed amount, then DPP nilai lain and PPN per tax code; none when untaxed. */
export function taxRowsFor(
  lines: Array<{
    taxCodeId: string | null;
    taxName: string | null;
    taxBase: string;
    taxAmount: string;
    withholdingTaxCodeId?: string | null;
    withholdingTaxName?: string | null;
    withholdingTaxAmount?: string;
  }>,
  untaxedTotal: string,
): Array<{ label: string; amount: number }> {
  const whtLines = lines.filter((l) => l.withholdingTaxCodeId && Number(l.withholdingTaxAmount ?? 0) > 0);
  const taxed = lines.filter((l) => l.taxCodeId);
  if (!taxed.length && !whtLines.length) return [];
  const groups = new Map<string, { base: number; tax: number }>();
  for (const l of taxed) {
    const key = l.taxName ?? 'PPN';
    const g = groups.get(key) ?? { base: 0, tax: 0 };
    g.base += Number(l.taxBase);
    g.tax += Number(l.taxAmount);
    groups.set(key, g);
  }
  const rows = [{ label: 'Harga jual tanpa PPN:', amount: Number(untaxedTotal) }];
  for (const [name, g] of groups) rows.push({ label: 'DPP nilai lain:', amount: g.base }, { label: `${name}:`, amount: g.tax });
  const whtGroups = new Map<string, number>();
  for (const l of whtLines) {
    const key = l.withholdingTaxName ?? 'PPh';
    whtGroups.set(key, (whtGroups.get(key) ?? 0) + Number(l.withholdingTaxAmount));
  }
  for (const [name, amt] of whtGroups) rows.push({ label: `Potongan ${name}:`, amount: -amt });
  return rows;
}

/** "Rp 1.234.567" or "Rp 2.601,80": cents only when present. */
const idr = (amount: number) => `Rp ${amount.toLocaleString('id-ID', { minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 })}`;

export interface ReminderLetterData {
  company: { name: string; address: string | null; phone: string | null; email: string | null; npwp: string | null; logo: Buffer | null };
  recipientName: string;
  dateLabel: string;
  levelName: string;
  subject: string;
  /** Letter text before and after the invoice table (the template splits at the invoices placeholder) */
  bodyBefore: string;
  bodyAfter: string;
  invoices: Array<{ number: string; dueDate: string; daysOverdue: number; amountDue: number }>;
  total: number;
}

@Injectable()
export class PdfService {
  /** Payment reminder letter (surat pengingat), Indonesian, one or two A4 pages. */
  async generateReminderLetterPdf(d: ReminderLetterData): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: d.subject, Author: d.company.name } });
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', (e: Error) => reject(e));

      const primary = '#344C40';
      const muted = '#63776B';
      doc.rect(50, 40, 495, 4).fill('#79A88B');

      let x = 50;
      if (d.company.logo) {
        try {
          doc.image(d.company.logo, 50, 54, { fit: [60, 42] });
          x = 120;
        } catch {
          // An unreadable logo never blocks the letter
        }
      }
      doc.font('Helvetica-Bold').fontSize(15).fillColor(primary).text(d.company.name, x, 54, { width: 425 });
      doc.font('Helvetica').fontSize(9).fillColor(muted);
      for (const line of [d.company.npwp ? `NPWP: ${d.company.npwp}` : null, d.company.address, [d.company.phone ? `Telp: ${d.company.phone}` : null, d.company.email].filter(Boolean).join(', ') || null]) {
        if (line) doc.text(line, x, doc.y + 1, { width: 425 });
      }
      const top = Math.max(doc.y, 100) + 10;
      doc.rect(50, top, 495, 1).fill('#E4EAE3');

      doc.font('Helvetica').fontSize(10).fillColor('#1A2E24').text(d.dateLabel, 50, top + 16, { align: 'right', width: 495 });
      doc.font('Helvetica-Bold').text(`Perihal: ${d.subject}`, 50, top + 36, { width: 495 });
      doc.moveDown(1);
      doc.font('Helvetica').fontSize(10).fillColor('#1A2E24').text(d.bodyBefore.trim(), 50, doc.y, { width: 495, align: 'left', lineGap: 2 });
      doc.moveDown(1);

      // Invoice table
      const col = [50, 190, 330, 420];
      const header = (y: number) => {
        doc.rect(50, y - 4, 495, 18).fill('#EAF3EB');
        doc.font('Helvetica-Bold').fontSize(9).fillColor(primary);
        doc.text('No. Faktur', col[0]! + 4, y, { width: 135 });
        doc.text('Jatuh Tempo', col[1]!, y, { width: 135 });
        doc.text('Terlambat', col[2]!, y, { width: 85 });
        doc.text('Sisa Tagihan', col[3]!, y, { width: 120 });
      };
      let y = doc.y + 4;
      header(y);
      y += 20;
      doc.font('Helvetica').fontSize(9).fillColor('#1A2E24');
      for (const inv of d.invoices) {
        if (y > 740) {
          doc.addPage();
          y = 60;
          header(y);
          y += 20;
          doc.font('Helvetica').fontSize(9).fillColor('#1A2E24');
        }
        doc.text(inv.number, col[0]! + 4, y, { width: 135 });
        doc.text(inv.dueDate, col[1]!, y, { width: 135 });
        doc.text(`${inv.daysOverdue} hari`, col[2]!, y, { width: 85 });
        doc.text(idr(inv.amountDue), col[3]!, y, { width: 120 });
        y += 16;
      }
      doc.rect(50, y, 495, 1).fill('#E4EAE3');
      doc.font('Helvetica-Bold').fontSize(10).fillColor(primary).text('Total tunggakan', col[0]! + 4, y + 8, { width: 270 });
      doc.text(idr(d.total), col[3]!, y + 8, { width: 120 });
      doc.y = y + 34;
      if (d.bodyAfter.trim()) {
        doc.font('Helvetica').fontSize(10).fillColor('#1A2E24').text(d.bodyAfter.trim(), 50, doc.y, { width: 495, align: 'left', lineGap: 2 });
      }

      // The footer sits inside the bottom margin; without this pdfkit would start an empty second page for it
      doc.page.margins.bottom = 0;
      doc.font('Helvetica').fontSize(8).fillColor(muted).text(`Surat ini dibuat otomatis oleh sistem (${d.levelName}).`, 50, 800, { width: 495, align: 'center' });
      doc.end();
    });
  }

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

      // 2. HEADER: optional logo, then the seller identity from the company profile
      let companyX = 40;
      if (docData.company.logo) {
        try {
          doc.image(docData.company.logo, 40, 52, { fit: [64, 44] });
          companyX = 114;
        } catch {
          // An unreadable image never blocks the document
        }
      }
      const companyWidth = 290 - companyX;
      doc
        .fontSize(16)
        .fillColor(primaryColor)
        .font('Helvetica-Bold')
        .text(docData.company.name, companyX, 52, { width: companyWidth });

      doc.fontSize(9).font('Helvetica').fillColor(mutedColor);
      let companyY = doc.y + 2;
      const companyLines = [
        docData.company.npwp ? `NPWP: ${docData.company.npwp}` : null,
        docData.company.address,
        [docData.company.phone ? `Telp: ${docData.company.phone}` : null, docData.company.email].filter(Boolean).join(', ') || null,
      ].filter((l): l is string => Boolean(l));
      for (const line of companyLines) {
        doc.text(line, companyX, companyY, { width: companyWidth });
        companyY = doc.y + 1;
      }
      const headerBottom = Math.max(companyY, 100);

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

      doc.rect(40, headerBottom + 8, 515, 1).fill('#E4EAE3');

      // 3. PARTNER & METADATA SECTION
      const metaY = headerBottom + 18;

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

      if (docData.partner.taxId) {
        doc.text(docData.partner.taxId, 40, partnerCurrentY, { width: 240 });
        partnerCurrentY += 12;
      }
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
          idr(line.unitPrice),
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
            idr(line.totalAmount),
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
          .text(idr(amount), totalsX + 80, currentY, {
            align: 'right',
            width: 125,
          });
        currentY += 14;
      };

      renderTotalLine('Subtotal:', docData.subtotal);
      if (docData.discountTotal > 0) {
        renderTotalLine('Total Diskon:', docData.discountTotal);
      }
      for (const row of docData.taxRows ?? []) {
        renderTotalLine(row.label, row.amount);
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
        // Footers sit inside the bottom margin; without this pdfkit starts a new (empty) page for them
        const bottomMargin = doc.page.margins.bottom;
        doc.page.margins.bottom = 0;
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
        doc.page.margins.bottom = bottomMargin;
      }

      doc.end();
    });
  }
}
