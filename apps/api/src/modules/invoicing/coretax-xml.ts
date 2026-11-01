/**
 * Coretax "Faktur Pajak Keluaran" import file (TaxInvoiceBulk), element order as in the DJP sample
 * (template v1.4). Pure: the caller validates the data first (EfakturService).
 */

export interface CoretaxGoodService {
  /** A = goods (barang), B = services (jasa) */
  opt: 'A' | 'B';
  code: string;
  name: string;
  unit: string;
  price: string;
  qty: string;
  totalDiscount: string;
  /** Harga jual / penggantian (untaxed) */
  taxBase: string;
  /** DPP nilai lain */
  otherTaxBase: string;
  vatRate: string;
  vat: string;
}

export interface CoretaxTaxInvoice {
  date: string;
  trxCode: string;
  refDesc: string;
  sellerIdtku: string;
  buyerTin: string;
  buyerDocument: 'TIN' | 'National ID' | 'Passport' | 'Other ID';
  buyerCountry: string;
  buyerDocumentNumber: string;
  buyerName: string;
  buyerAddress: string;
  buyerEmail: string;
  buyerIdtku: string;
  lines: CoretaxGoodService[];
}

const escapeXml = (v: string) =>
  v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

/** `<Tag>value</Tag>`, or `<Tag/>` when empty (as the DJP sample writes optional elements). */
const el = (tag: string, value: string, indent: string) => (value === '' ? `${indent}<${tag}/>` : `${indent}<${tag}>${escapeXml(value)}</${tag}>`);

/** Decimal string without trailing zeros ("4000.50" → "4000.5", "12.00" → "12"). */
export function xmlNumber(value: string): string {
  return value.includes('.') ? value.replace(/0+$/, '').replace(/\.$/, '') : value;
}

export function buildTaxInvoiceBulk(sellerTin: string, invoices: CoretaxTaxInvoice[]): string {
  const t = '\t';
  const out = [
    '<?xml version="1.0" encoding="utf-8" ?>',
    '<TaxInvoiceBulk xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="TaxInvoice.xsd">',
    el('TIN', sellerTin, t),
    `${t}<ListOfTaxInvoice>`,
  ];
  for (const inv of invoices) {
    const i = t.repeat(3);
    out.push(
      `${t}${t}<TaxInvoice>`,
      el('TaxInvoiceDate', inv.date, i),
      el('TaxInvoiceOpt', 'Normal', i),
      el('TrxCode', inv.trxCode, i),
      el('AddInfo', '', i),
      el('CustomDoc', '', i),
      el('CustomDocMonthYear', '', i),
      el('RefDesc', inv.refDesc, i),
      el('FacilityStamp', '', i),
      el('SellerIDTKU', inv.sellerIdtku, i),
      el('BuyerTin', inv.buyerTin, i),
      el('BuyerDocument', inv.buyerDocument, i),
      el('BuyerCountry', inv.buyerCountry, i),
      el('BuyerDocumentNumber', inv.buyerDocumentNumber, i),
      el('BuyerName', inv.buyerName, i),
      // "Adress" is the element name DJP uses
      el('BuyerAdress', inv.buyerAddress, i),
      el('BuyerEmail', inv.buyerEmail, i),
      el('BuyerIDTKU', inv.buyerIdtku, i),
      `${i}<ListOfGoodService>`,
    );
    const g = t.repeat(5);
    for (const l of inv.lines) {
      out.push(
        `${t.repeat(4)}<GoodService>`,
        el('Opt', l.opt, g),
        el('Code', l.code, g),
        el('Name', l.name, g),
        el('Unit', l.unit, g),
        el('Price', xmlNumber(l.price), g),
        el('Qty', xmlNumber(l.qty), g),
        el('TotalDiscount', xmlNumber(l.totalDiscount), g),
        el('TaxBase', xmlNumber(l.taxBase), g),
        el('OtherTaxBase', xmlNumber(l.otherTaxBase), g),
        el('VATRate', xmlNumber(l.vatRate), g),
        el('VAT', xmlNumber(l.vat), g),
        el('STLGRate', '0', g),
        el('STLG', '0', g),
        `${t.repeat(4)}</GoodService>`,
      );
    }
    out.push(`${i}</ListOfGoodService>`, `${t}${t}</TaxInvoice>`);
  }
  out.push(`${t}</ListOfTaxInvoice>`, '</TaxInvoiceBulk>', '');
  return out.join('\n');
}
