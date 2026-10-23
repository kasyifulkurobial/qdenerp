# Phase 11 — Invoicing, Vendor Bills & Payments Plan

Prerequisites: [claude-handover-phase-1-to-9.md](./claude-handover-phase-1-to-9.md), [phase-10-inventory-plan.md](./phase-10-inventory-plan.md).

## 1. Repository audit findings (2026-10-21)

- Phases 1–10 are present. Phase 10 (Inventory) is complete in the working tree but **not yet committed**. Its e2e suite (20 subtests) and all 8 older suites pass on `nusa_erp_test`.
- History sources are the same as for the Phase 10 handover: the Antigravity JSONL transcript (Phases 1–9), the Phase 10 Claude Code docs, and git (8 commits). No new sources exist.
- **No finance code exists**: no invoice, bill, payment, journal or account models, services or views.
  - `packages/core-manifest/src/purchase.ts` contains an unused placeholder `FutureVendorBillContract` (with a `taxAmount` field that has no tax rules behind it). It is superseded by the Phase 11 contracts and left untouched.
  - The Purchase detail page shows a disabled "Tagihan Vendor" Smart Button placeholder.
- Reusable infrastructure:
  - `PdfService` (pdfkit, A4, pagination; currently 4 document types)
  - `CompanyDocumentSequence` numbering
  - `DomainEventsService` (Phase 10)
  - `AuditService`, `AuthGuard` / `PermissionsGuard`, the module-active guard pattern
  - Web: `RecordSmartButtons`, `RecordStatusBar`, `DataTable`, `FilterToolbar`, `SearchField`, `ViewSwitcher`, `ConfirmDialog`, `EmptyState`, `LoadingState`
  - Web, from Inventory: the feature-local `useRequest`, the page-header pattern, declarative `meta.tab` routes
- `Company` has **no logo or address fields**. PDFs show the company name and code only. The Purchase PDF hardcodes a fictitious address; Phase 11 does not copy that.
- The Phase 6.5 `elements/` and `layouts/` tiers, TanStack Query and VeeValidate were never adopted. Phase 11 follows the real conventions: feature api → composable → page.

## 2. Monetary policy

- **IDR, 2 decimals** (`Decimal(15,2)`, same as Sales/Purchase).
- Line amount = `round(qty × price × (1 − discount%), 2, HALF_UP)`.
- Document totals are sums of rounded line amounts, so a document can never be off by a cent against its lines.
- Quantities stay `Decimal(15,4)`. All arithmetic uses `Prisma.Decimal`.
- **No tax.** There are no validated tax rules, so `taxTotal` is not modelled and the PDF footer states that the document is not a tax invoice (Faktur Pajak).
- Single currency per company (IDR). Multi-currency is out of scope.

## 3. Financial data model (module `invoicing`)

| Model | Purpose / key constraints |
|---|---|
| `FinancialAccount` | `code`, `name`, `type` (ASSET/LIABILITY/EQUITY/INCOME/EXPENSE), `role` (system role, unique per company). `@@unique([companyId, code])` |
| `FinancialJournal` | `code`, `name`, `type` (SALES, PURCHASE, CASH, BANK, GENERAL), `defaultAccountId` (cash/bank journals). `@@unique([companyId, code])` |
| `JournalEntry` | `entryNumber`, `journalId`, `date`, `reference`, `sourceKey` **unique** (e.g. `invoice:<id>:post`), optional `invoiceId` / `paymentId` / `reversalOfId`, `totalDebit = totalCredit`. Insert-only |
| `JournalEntryLine` | `accountId`, `partnerId?`, `debit ≥ 0`, `credit ≥ 0` (exactly one > 0), `label` |
| `Invoice` | Unified document. `documentType` (CUSTOMER_INVOICE, CUSTOMER_CREDIT_NOTE, VENDOR_BILL, VENDOR_CREDIT_NOTE), `isDownPayment`, `status` (DRAFT/POSTED/CANCELLED), `paymentState` (NOT_PAID/PARTIAL/PAID), partner snapshots, `vendorReference`, dates, `subtotal`, `discountTotal`, `totalAmount`, `amountPaid`, `salesOrderId?`, `purchaseOrderId?`, `invoicingBasis`, `reversedInvoiceId?` (credit notes), `requestKey?` (idempotency), `version` |
| `InvoiceLine` | `lineKind` (PRODUCT, DOWN_PAYMENT, DOWN_PAYMENT_DEDUCTION), product/uom/description snapshots, `quantity`, `unitPrice`, `discountPercent`, amounts, `salesOrderLineId?`, `purchaseOrderLineId?`, `downPaymentInvoiceId?`, `accountId` (resolved at posting) |
| `Payment` | `paymentNumber`, `direction` (INBOUND/OUTBOUND), `partnerType` (CUSTOMER/VENDOR), `method` (CASH/BANK_TRANSFER/OTHER), `journalId`, `date`, `amount`, `reference`, `status` (POSTED/CANCELLED), `idempotencyKey` (unique per company) |
| `DocumentAllocation` | `invoiceId`, and either `paymentId` or `creditNoteId`; `amount > 0`; `status` (ACTIVE/REVERSED) |

`Invoice.amountPaid` is a **stored summary** of active allocations. It is only changed inside the allocation and reversal transactions, under a row lock on the invoice. Outstanding = `totalAmount − amountPaid`, and is never editable by clients. A test recomputes it from the allocations.

## 4. Accounts (seeded per company on first use) and posting policy

| Role | Code | Type | Meaning |
|---|---|---|---|
| RECEIVABLE | 1100 | ASSET | Piutang Usaha |
| CASH | 1010 | ASSET | Kas |
| BANK | 1020 | ASSET | Bank |
| STOCK_PURCHASE_CLEARING | 1300 | ASSET | Pembelian Persediaan (belum dinilai): GOODS purchased before inventory valuation exists. Phase 12 must reclassify it into Inventory |
| PAYABLE | 2100 | LIABILITY | Utang Usaha |
| CUSTOMER_DOWN_PAYMENT | 2200 | LIABILITY | Uang Muka Pelanggan |
| SALES_REVENUE | 4100 | INCOME | Pendapatan Penjualan |
| PURCHASE_EXPENSE | 5100 | EXPENSE | Beban Pembelian (services and non-catalog lines) |

| Document | Debit | Credit |
|---|---|---|
| Customer invoice | Receivable (total) · Down-payment liability (each deduction) | Revenue (product lines) |
| Down-payment invoice | Receivable | Customer down-payment liability (**not revenue**) |
| Customer credit note | Revenue (or DP liability for DP credit notes) | Receivable |
| Vendor bill | Purchase expense (services/free lines) · Stock purchase clearing (GOODS) | Payable |
| Vendor credit note | Payable | Expense / clearing |
| Inbound payment (customer) | Cash/Bank | Receivable |
| Outbound payment (vendor) | Payable | Cash/Bank |
| Outbound refund (customer credit note) | Receivable | Cash/Bank |
| Inbound refund (vendor credit note) | Cash/Bank | Payable |
| Cancellation (invoice or payment) | Exact mirror of the original entry (`reversalOfId`) | |

The posting service checks that **debits equal credits** (Decimal, exact), that every account and journal belongs to the company and is active, and that each line has exactly one positive side. The unique `sourceKey` makes duplicate posting physically impossible. Posted entries are never updated or deleted; corrections are reversal entries.

## 5. Lifecycles

- **Invoice**: `DRAFT → POSTED → (CANCELLED only through a reversal entry)`, or `DRAFT → CANCELLED`. Edits are allowed only in DRAFT, with an optimistic `version` check. Posting locks the invoice row and re-validates everything under that lock.
- A posted invoice can be cancelled only when it has **no active allocations** and (for down payments) is not deducted by an active invoice. Otherwise a credit note is the correction path.
- `paymentState` is derived after every allocation change. **No `IN_PAYMENT`** state, because there is no bank reconciliation.
- **Credit note**: created from a posted invoice. Lines are copied and editable in draft; the cumulative amount is limited to the original total minus earlier credit notes. On posting, its amount is automatically **applied** to the original invoice's outstanding balance (a `DocumentAllocation` with `creditNoteId`, no extra journal because both sides sit on the same receivable/payable account). Any remainder stays outstanding on the credit note and can be refunded with a payment.
- **Payment**: registered and posted in one transaction. Requirements:
  - The amount must equal the sum of its allocations. Unallocated advances are **deferred**.
  - Each allocation must not exceed the document's outstanding balance (re-read under `FOR UPDATE`).
  - Documents must belong to the same company and partner, be POSTED, and match the payment direction.
  - The client-generated `idempotencyKey` makes a retried request return the original payment.
- Cancelling a payment posts a reversal entry, marks its allocations REVERSED and restores the outstanding balances. Payments are labelled "Tercatat" (registered), never "bank-confirmed".

## 6. Down payments

- Allowed only on CONFIRMED Sales Orders, as a percentage (0 < p ≤ 100) or a fixed amount (> 0). Several are allowed.
- **Cap**: Σ active down payments + Σ regular invoiced product amounts ≤ order total.
- The request carries a `requestKey`, so a double click returns the same draft. The Sales Order row is locked during creation.
- A DP invoice is never treated as paid; payment is registered separately.
- **Deduction**: when a regular (final) invoice is generated, every **posted** DP of that order with a remaining undeducted amount becomes a negative `DOWN_PAYMENT_DEDUCTION` line. Deductions are capped so the invoice total stays ≥ 0, and partial deductions are allowed.
- Posting the final invoice debits the DP liability, so revenue is recognised **once** (in full on the final invoice) and the liability is cleared. Deduction validity is re-checked under lock at posting.

## 7. Sales / Purchase integration

- Invoicing reads Sales/Purchase order tables (read-only) and receives no compile-time dependency from them. Sales and Purchase pages get Smart Buttons through Invoicing-owned composables, which are hidden when Invoicing is not installed.
- **Invoicing basis** is chosen per request:
  - `ORDERED` (default): invoiceable = ordered − already invoiced (non-cancelled invoices minus posted credit notes).
  - `DELIVERED` / `RECEIVED` (only when Inventory is installed): invoiceable for GOODS = quantity posted by completed deliveries/receipts − invoiced; services fall back to ordered. Delivery is never assumed.
- If a regular draft already exists for the order, it is returned (idempotent).
- Quantities are re-checked at posting against the order (and against delivered/received quantities when that basis was used).
- **Vendor bill**: manual, or from a confirmed PO. Rules are symmetric to Sales.
  - The internal number (`BILL/2026/000001`) is separate from the vendor's reference.
  - A duplicate **vendor reference for the same vendor in the same company** is rejected with 409 on create/edit/post (cancelled bills excluded).
  - PO line and receipt relationships are kept (via `purchaseOrderLineId`) for Phase 12 three-way matching, which is not implemented.

## 8. Smart Buttons

| Page | Buttons (real counts) |
|---|---|
| Sales Order | Faktur, Uang Muka (+ existing Pengiriman) |
| Purchase Order | Tagihan Vendor (replaces the disabled placeholder; Penerimaan and alternatives kept) |
| Invoice / Bill | Sales/Purchase Order, Pembayaran, Nota Kredit, Dokumen Asal (for credit notes), Jurnal |
| Contact | Faktur Pelanggan, Tagihan Vendor, Pembayaran |

## 9. PDF

`PdfService` gains invoice, credit-note, bill and payment-receipt document types plus optional summary rows (paid, outstanding) and footer text. A4, multi-page, `id-ID` dates and IDR amounts, generated from stored snapshots. Served only through authenticated, permission-checked, module-gated endpoints (no static files). **No logo** (Company has no logo field; deferred). Not a tax document.

## 10. Migrations

Additive only, applied with `prisma db push`: 9 enums, 8 tables, back-relations on Tenant/Company/User/Contact/Product/Uom/SalesOrder(+Line)/PurchaseOrder(+Line). Applied to `nusa_erp_test` first, then `nusa_erp`.

## 11. Security

All routes run AuthGuard → PermissionsGuard → InvoicingActiveGuard. Company always comes from the session. Totals, balances, statuses and account choices are always computed on the server, and client-supplied amounts are only accepted as *requested* allocation or DP amounts, validated server-side. Every state change writes an audit log. Errors use the existing filter (no raw DB errors).

Permissions: `invoicing.read`, `.create`, `.update`, `.post`, `.cancel`, `.manage` (configuration), `.payments.register`, `.payments.read`, `.reports.read`. The employee role gets read, create, update and payments.read.

## 12. Testing

`apps/api/test/invoicing.e2e.mjs` runs on the isolated DB. It covers the cases in brief §18: posting, duplicates, immutability, snapshots, totals, credit notes, DP %/fixed/multiple/deduction/cap/idempotency, bills and PO billing with partial and duplicate-reference cases, full/partial/multiple/over/duplicate/concurrent payments, reversals, isolation, ledger balance per entry and per account, permissions, disabled module, and PDF responses. The suite is followed by regression runs of all existing suites, typecheck and build. No browser automation is available, so the frontend is verified by typecheck, build and the design-skill scanner only.

## 13. Implementation sequence

Plan → schema → accounts, journals and posting service → invoices (manual) → credit notes → payments → Sales/Purchase generation and DPs → PDF → API tests → frontend (service, composables, pages, Smart Buttons) → regression → docs.

## 14. Known architectural risks

- `amountPaid` is a denormalised summary. It is mitigated by single-path updates under row locks plus a consistency test, and it should get a periodic reconciliation job later.
- The GOODS purchase clearing account accumulates until inventory valuation exists (Phase 12).
- No unallocated payments or customer advances outside the down-payment flow.
- No logo or company address on PDFs until Company gains those fields.
- `db push` without migration history remains a deployment risk (carried over from earlier phases).

## 15. Implementation status (2026-10-21)

| Area | Status |
|---|---|
| Schema (9 enums, 8 tables), manifest, permissions, roles | Implemented and verified (test DB + dev DB `db push`, additive only; dev records unchanged) |
| Ledger: balanced, scoped, unique `sourceKey`, rollback, reversals | Verified (e2e 04, 05, 10, 18) |
| Customer invoices, credit notes and their application | Verified (e2e 03, 04, 07) |
| Down payments: %, fixed, cap, idempotency, deduction, single revenue recognition | Verified (e2e 12, 13) |
| Vendor bills: goods to clearing, services to expense, duplicate reference, PO billing by ordered/received | Verified (e2e 11, 15) |
| Delivery-based invoicing from real Inventory moves | Verified (e2e 14) |
| Payments: partial, multiple, over-allocation, idempotency, concurrency, cancellation | Verified (e2e 08–11) |
| Isolation, permissions, disabled module, PDFs, audit, Smart Button summaries | Verified (e2e 06, 16–19) |
| Frontend: 9 pages, dialogs, Smart Buttons on SO/PO/Contact/Invoice | Implemented; typecheck, build and design scanner pass. **Not browser-verified** |

Regression: all 10 API suites pass on `nusa_erp_test` (163 subtests). `contacts.e2e.mjs` was updated because Invoicing is a new dependent of Contacts.

Deferred: unallocated payments and customer advances, tax, multi-currency, bank reconciliation, three-way matching, inventory valuation (reclassification of account 1300), company logo/address on PDFs, Prisma migrations.
