# Phase 17 — Indonesian Tax Foundation

Phase 16 is reserved for Cloud SaaS (see `phase-15-enterprise-licensing-plan.md`). Phase 17 makes Nusa ERP usable by
PKP (VAT-registered) businesses. It is delivered in three steps; each step ships on its own.

| Step | Scope | Status |
|---|---|---|
| 17.1 | Tax identity (company and contacts), company profile on documents | done (see Results) |
| 17.2 | PPN engine: tax codes, tax-included/excluded prices, tax lines and ledger postings, Rupiah rounding | done (17.2a–c) |
| 17.3 | e-Faktur Coretax export (XML), transaction codes, buyer document types | done (see 17.3 Results) |

## 17.1 Tax identity and company profile

### Why
- Every Faktur Pajak needs the seller's NPWP/NITKU and the buyer's tax identity; 17.2 and 17.3 build on these fields.
- PDFs printed invented company data: sales and purchase PDFs hard-coded "Jl. Jenderal Sudirman Kav. 52-53" with fake
  phone/e-mail, invoices printed no address at all, and nothing showed a logo or NPWP.

### Rules (Indonesian tax identity, 2024+)
- **NPWP** is 16 digits. A legacy 15-digit NPWP becomes `0` + the 15 digits (DJP conversion rule); punctuation
  (`01.234.567.8-901.000`) is accepted on input and stored as digits only.
- **NIK** is 16 digits (individuals; it also serves as the individual's NPWP since 2024).
- **NITKU** is 22 digits: the 16-digit NPWP followed by a 6-digit place-of-business suffix (`000000` = head office).
  When both are present, the NITKU must start with the NPWP. Nusa never invents a NITKU.
- **PKP** status requires an NPWP (companies) or NPWP/NIK (contacts).
- One shared, pure implementation in `packages/core-manifest/src/tax-identity.ts` is used by the API (validation and
  normalisation, authoritative) and the web (inline feedback).

### Data model
- `Company`: `legalName`, `npwp`, `nitku`, `isPkp`, `pkpSince`, address (`street`, `street2`, `city`, `province`,
  `postalCode`), `phone`, `email`, `website`, `receiptHeader`, `receiptFooter`.
- `CompanyLogo` (1:1, separate table so company lists never load image bytes): `data` (PNG/JPEG, ≤ 256 KB, type checked
  by file signature; SVG is rejected), `mimeType`, `updatedAt`.
- `Contact`: `taxIdType` (`NPWP | NIK | PASSPORT | OTHER`, the buyer document types Coretax uses), `taxIdNumber`,
  `nitku`, `isPkp`.
- `Invoice`: `partnerTaxIdTypeSnapshot`, `partnerTaxIdSnapshot`, `partnerNitkuSnapshot` — taken with the other partner
  snapshots and refreshed when the draft is posted (the legal moment), never changed afterwards.

### API
- `PATCH /companies/:id` accepts the profile fields (`companies.manage`); `GET /companies/:id` is limited to members of
  the company, system administrators and holders of `companies.manage` (`companies.read` alone does not lift the membership scope).
- `PUT /companies/:id/logo` (`{ dataUrl }`, `companies.manage`), `DELETE /companies/:id/logo`, `GET /companies/:id/logo`
  (members; `Cache-Control: private`).
- Contacts create/update accept the tax identity fields; list/detail return them.
- Audit: `COMPANY_UPDATED` (changed field names), `COMPANY_LOGO_UPDATED` / `COMPANY_LOGO_REMOVED`; contact audit
  unchanged (`updatedFields`).

### Documents
- One core `CompanyProfileService.documentHeader(tenantId, companyId)` feeds every PDF (sales, purchase, invoicing, POS):
  legal name, address, phone/e-mail, NPWP when present, logo when present. No invented fallbacks.
- Customer/vendor tax identity printed under the partner on invoices, bills and credit notes (from the snapshot).
- POS thermal receipt: company name, address, NPWP (PKP only), receipt header/footer.
- The "not a Faktur Pajak" footer stays until 17.2/17.3.

### Web
- Company form becomes create + edit (`/admin/companies/:id/edit`): identity, tax, address and contact, logo, receipt.
- Contact form: "Identitas pajak" section; contact detail shows it.

### Out of scope (17.1)
Tax computation, tax codes and ledger postings (17.2); Coretax XML and transaction codes (17.3); NPWP online
verification against DJP; multiple places of business (NITKU) per contact.

### Verification
- `apps/api/test/tax-identity.e2e.mjs`: normalisation (15→16 digits, punctuation), invalid NPWP/NIK/NITKU rejected,
  NITKU/NPWP mismatch rejected, PKP without NPWP rejected, logo PNG/JPEG accepted, SVG/oversized rejected, logo served
  with its type, staff cannot edit the profile, invoice snapshot taken and frozen after posting, PDFs still render.
- Existing suites (contacts, invoicing, sales, purchase, pos) re-run; UI checked with `tools/ui-qa/shot.mjs`.

### Results (17.1)
- Implemented as planned. `tax-identity.e2e.mjs` 11/11; contacts, invoicing, sales, purchase, pos, accounting, auth-rbac,
  modules, crm, inventory, products, umkm suites and the unit suites re-run green on `nusa_erp_test`.
- Browser QA (1440/390): profile form saved through the UI, inline NPWP error, logo upload and preview, contact form tax
  section and address validation; invoice PDF checked visually (logo, legal name, NPWP, address; buyer NPWP).
- Fixed on the way:
  - Sales/purchase PDFs no longer print the hard-coded "Jl. Jenderal Sudirman" address, phone and e-mail.
  - The contact form no longer writes "Jakarta" / "-" when the city or street is left empty; it asks for them instead.
  - Every PDF had an empty second page holding only the page footer (footer drawn inside the bottom margin).
  - Audit payloads of company/contact updates listed every DTO field, not the fields sent (`providedFields`).
- Notes: the logo is served with `Cross-Origin-Resource-Policy: same-site` so the web app can show it in `<img>`; the POS
  receipt shows the profile at print time (reprints follow later profile changes), invoices freeze the buyer identity.
- After pulling: `pnpm db:push` (additive columns, table `core_company_logos`, enum `TaxIdType`), rebuild
  `@nusa-erp/core-manifest`, and restart Vite with `--force` (its pre-bundled copy of core-manifest is cached).

## 17.2 PPN engine

### Rules
- **PMK 131/2024 (from 2025):** PPN is 12%. For goods and services other than luxury goods the base is the
  "DPP nilai lain" = 11/12 of the price, so the effective burden stays 11%. Luxury goods use the full price (DPP 1/1).
- A tax code carries `rate` (12.00), the DPP factor as `dppNumerator/dppDenominator` (11/12 or 1/1), the scope
  (`SALE` | `PURCHASE`) and whether prices include the tax. Lines keep a snapshot of these values; editing or archiving a
  code never changes an existing document.
- **Per-line computation, whole-Rupiah tax** (as e-Faktur/Coretax reports per line):
  - priced amount (`totalAmount`) = qty × price − discount, 2 decimals, half-up (unchanged)
  - price excludes tax: untaxed = priced; `taxBase` (DPP nilai lain) = round0(untaxed × N/D); `taxAmount` = round0(taxBase × rate)
  - price includes tax: `taxAmount` = round0(priced × rate·N / (100·D + rate·N)); untaxed = priced − tax;
    taxBase = round0(untaxed × N/D) (may differ by Rp1 from the excluded formula; stored values are reported as-is)
  - document: `taxTotal` = Σ line tax; `totalAmount` = Σ untaxed + taxTotal (the amount the partner owes)
- Only PKP companies may use tax codes (sale and purchase); non-PKP companies record gross prices as before.
- One implementation (`core-manifest/src/tax-calc.ts`, integer arithmetic) serves the API and the web previews.

### Ledger
- Accounts by role, created with the other operational accounts: `VAT_OUTPUT` 2310 PPN Keluaran (liability),
  `VAT_INPUT` 1410 PPN Masukan (asset). Not control accounts: the monthly PPN settlement is a manual entry.
- Invoice posting: revenue/expense lines post the untaxed amount, one line per tax account carries the tax, the partner
  line carries the total. Credit notes mirror it from the copied snapshots. Everything goes through `LedgerService`.

### Stages
| Stage | Scope |
|---|---|
| 17.2a | Core tax codes (`core/taxes`), defaults per company, Invoicing: manual and generated invoices/bills/credit notes with taxes, ledger, PDF tax rows, web editor + tax settings |
| 17.2b | Sales and purchase orders with taxes, product default taxes, tax carried from orders into invoices (incl. down payments) |
| 17.2c | POS with tax-included prices (receipt, ledger, refunds) and cash rounding |

### Results (17.2a)
- Implemented: `core/taxes` (codes, seeded defaults PPN12-K/-KT/-M/-MT, PKP-only use, amounts frozen once used),
  `core-manifest/src/tax-calc.ts`, taxed invoices/bills/credit notes (snapshot per line, `taxTotal` per document,
  untaxed derived so pre-17.2 rows need no migration), ledger postings to 2310/1410, PDF rows (harga jual tanpa PPN,
  DPP nilai lain, PPN), web: tax column with live preview, totals, invoice detail, tax settings + full-page tax form.
- Verified: `tax-calc.unit.mjs` 6/6 (incl. 5 000-case parity with the previous untaxed formula), `vat.e2e.mjs` 10/10;
  invoicing, accounting, sales, purchase, pos, inventory, tax-identity, umkm suites green; browser QA 1440/390 (create a tax
  code, taxed invoice preview = server totals, detail), probes clean.
- Fixed on the way: PDFs printed amounts rounded to whole Rupiah (Rp 2.601,80 showed as Rp 2.602); they now show cents
  when present. Linked lines (credit notes) keep an unchanged tax code's snapshot instead of re-validating it.
- Known: one accounting e2e run failed tests 06/18 right after midnight WIB and passed in three reruns; the period tests
  depend on the current date, cause not established.
- Limits until 17.2b: orders and down payments carry no tax yet; tax can be set on invoice lines generated from orders.

### Results (17.2b)
- Sales and purchase orders carry per-line tax snapshots and `taxTotal` (same calculator, `core/taxes/tax-amounts.ts`,
  moved to core so Sales/Purchase never import Invoicing); RFQ alternatives keep the source line's purchase tax.
- Product default taxes (`saleTaxCodeId`, `purchaseTaxCodeId`, scope-checked) prefill quotation, order, invoice and bill
  lines; the product form shows them for PKP companies.
- Invoices and bills generated from orders inherit each line's tax. **Down payments**: the order's single tax is applied
  to the paid amount (tax-inclusive), so the Faktur uang muka carries its PPN; the final invoice's deduction line reverses
  the same PPN and releases 2200. Orders whose lines carry different taxes are refused for down payments (clear message).
- Turnover figures exclude PPN: Sales dashboard (confirmed and sent amounts), Purchase KPI, Analytics revenue, top
  customers and forecast.
- Line editors search products on the server (they only knew the first 100 products before; new
  `features/products/useProductSearch.ts`). Shared `components/erp/LineTaxCell.vue`, `useCompanyTaxes().previewTotals()`.
- Verified: `vat-orders.e2e.mjs` 8/8; all 15 e2e suites and 3 unit suites green in one run; browser QA (product default
  tax, quotation and PO with search + default tax, preview = saved totals) at 1440/390, probes clean.
- Fixed on the way: purchase lines were stored unrounded (document totals could differ from the line sum by a cent).
- Known test-DB hygiene (pre-existing): `modules.e2e.mjs` deletes the CRM/Purchase/Inventory installations at start.

### Results (17.2c)
- POS lines take the product's default sales tax (PKP companies only; an archived or wrong-scope default blocks the sale
  with a clear message) and store the same snapshot as invoices; orders store `taxTotal`. Shelf prices may include PPN
  (PPN12-KT) or exclude it (PPN12-K, added on top).
- Ledger on completion: payments debit, revenue credit with the untaxed amount, 2310 PPN Keluaran credit with the tax,
  cash rounding to 4910 Selisih Pembulatan Kas (new role `CASH_ROUNDING`).
- Cash rounding per register (`cashRoundingStep` 0/50/100/200/500/1000), only when every payment is cash; the customer
  pays `totalAmount + roundingAmount` (`paidAmount`). Refunds return the paid amount per line with its proportional PPN
  (whole Rupiah, last return takes the remainder); a cash payout rounds with the refunding session's register.
- Receipt (screen and PDF): DPP (tanpa PPN), PPN, TOTAL, Pembulatan, DIBAYAR. Reports: net sales and refunds exclude PPN,
  new "PPN Keluaran" figure. Restaurant estimates include PPN.
- Verified: `vat-pos.e2e.mjs` 9/9 (included/excluded/untaxed lines, rounding −45, partial and final refunds, expected cash,
  report, archived code, non-PKP); all 16 e2e and 3 unit suites green in one run; browser QA of the register (cart, payment,
  receipt) at 1440 and 390 matches server totals; web typecheck and build pass.
- Limits: the restaurant estimate shows no cash rounding (applied at payment); the receipt is not a Faktur Pajak.

## 17.3 e-Faktur Coretax export

### Approach
- No DJP API: direct (host-to-host) Coretax integration is only open to registered PJAP providers. Nusa builds the
  official import file (Faktur Pajak Keluaran, `TaxInvoiceBulk` XML, DJP template v1.4 / converter v1.6); the user uploads
  it in Coretax (e-Faktur › Pajak Keluaran › Impor Data), signs it there and records the NSFP back on the invoice.
- Format source: the official DJP sample file (element order and spelling, e.g. `BuyerAdress`, `BuyerCountry` `IND`,
  empty optional elements as `<X/>`, dates `yyyy-MM-dd`). DJP publishes no XSD.

### Scope
- Posted customer invoices in IDR with PPN (`taxTotal > 0`) of the session's company; only taxed lines go into the file.
- Transaction codes 01–04 (`core-manifest/src/coretax.ts`). Default: 04 when every taxed line uses a DPP nilai lain,
  else 01; 02/03 (government and other VAT collectors) are chosen per invoice. Codes 05–10 need facility stamps or special
  bases and stay in Coretax.
- Buyer: NPWP and NIK are written as TIN with the NITKU snapshot (head office `+000000` when empty, shown as a warning);
  `OTHER` documents as "Other ID". Passport buyers are refused (code 06/foreign buyers are issued in Coretax).
- Lines: `Price × Qty − TotalDiscount = TaxBase` (untaxed). Tax-included lines are restated without the tax (price rounded
  up to the cent, the difference as discount). `OtherTaxBase`/`VAT` are the stored DPP nilai lain and PPN, so the file
  matches the ledger. `Opt` B for services, `Code` 000000 (optional in Coretax), `Unit` from `Uom.coretaxUnitCode`
  (seeded for the standard units, editable on the unit form; fallback UM.0033 Lainnya with a warning).

### Data and API
- `Invoice.taxTransactionCode`, `taxInvoiceNumber` (NSFP, 17 digits, unique per company), `efakturExportedAt`;
  `Uom.coretaxUnitCode`.
- `GET /invoicing/efaktur?from&to` (rows with state BLOCKED/READY/EXPORTED/NUMBERED and issues), `POST
  /invoicing/efaktur/export` (`invoicing.post`; refuses the whole file if any invoice has an error or an NSFP; marks the
  export time; audit `EFAKTUR_EXPORTED`), `PATCH /invoicing/invoices/:id/efaktur` (`invoicing.post`; code locked once the
  NSFP is recorded; audit `INVOICE_EFAKTUR_UPDATED`). The ledger is never touched.

### Results (17.3)
- Implemented as above; web: e-Faktur page (period, selection, issues, XML download), e-Faktur panel on the invoice detail
  (transaction code, NSFP), Coretax unit code on the unit form.
- Verified: `efaktur.e2e.mjs` 9/9 (XML layout and values incl. escaping, included-price restatement, NIK buyer, code
  rules, NSFP validation/uniqueness/lock, permissions, draft and company scope, non-PKP); full regression green; browser
  QA at 1440/1280/820/390 (probes clean) including the download and NSFP flow; web typecheck and build pass.
- Limits:
  - Not yet test-uploaded to a real Coretax account; do one upload with a few invoices before bulk use.
  - Final invoices after a down payment (deduction lines), foreign currency and passport buyers are refused with a
    message; issue those in Coretax.
  - Credit notes are not exported: in Coretax the buyer records the return (Retur Faktur Masukan) or the faktur is
    replaced. Cancelling an invoice that already has an NSFP must also be cancelled in Coretax.
  - Goods/services code is always 000000; a NIK not yet activated in Coretax ("National ID" path) is not modelled.
