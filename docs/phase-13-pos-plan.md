# Phase 13 — Point of Sale (POS): Plan

Status: delivered 2026-10-21; see §16. Written after reviewing the repository.

## 1. Existing architecture findings (verified in code)

| Area | What exists | POS reuse |
|---|---|---|
| Module registry | Static manifests in `core/modules/manifests`, dependency check on enable/disable, per-tenant `ModuleInstallation`, `*ActiveGuard` per module | `pos` manifest, `PosActiveGuard` |
| RBAC | `CORE_PERMISSIONS` + manifest permissions, roles seeded in `BootstrapService` (company-admin, employee) | `pos.*` permissions |
| Products & UoM | `Product` with `salePrice`, `internalReference` (SKU, unique per company), `barcode` (unique per company, enforced by `ProductsService`), `productType` GOODS/SERVICE, `ProductCategory`, `Uom.conversionFactor` within a UoM category | catalog lookup by name/SKU/barcode within the company only; price converted by UoM factor |
| Inventory (Phase 10) | `StockOperation` → `StockOperationLine` → one `StockMovement` per line (unique), on-hand = Σ movements, reservations, per-(company, product) advisory locks (`StockLedgerRepository.lockProducts`), availability check (on-hand − other reservations) | new public `StockOperationsService.postImmediate(tx, …)`: a DONE DELIVERY/RECEIPT created inside the caller's transaction with the same locks and checks. No direct stock writes in POS |
| Ledger (Phase 11) | `LedgerService.post(tx, req)`: balanced, insert-only, `sourceKey` unique per company, period lock inside; `reverseEntries` | one entry per completed order (`pos:order:<id>`), per refund (`pos:refund:<id>`), per cash difference (`pos:session:<id>:difference`) |
| Accounting (Phase 12) | Chart of accounts, journals (CASH/BANK with default account), periods, reconciliation over posted lines of the bank account | POS cash/bank lines appear in GL, TB, P&L, BS and as reconciliation candidates without extra code |
| PDF | `PdfService.generateCommercialDocumentPdf` (pdfkit, A4) | A4 receipt PDF; thermal 58/80 mm via browser print CSS (no second PDF engine) |
| Frontend | `meta.tab` routes, `PageHeader`, `DataTable`, `FilterToolbar`, `SearchField`, `RecordSmartButtons`, `RecordStatusBar`, `ConfirmDialog`, `useRequest`; App.vue switches layout on `meta.layout` (only `auth` today) | `meta.layout: 'focus'` for the register screen (no topbar/tabs, explicit way back) |

Not available: Antigravity conversation exports are not in the repository. History comes from `docs/claude-handover-phase-1-to-9.md`, the phase plans and git history (5 commits; Phases 10–12 are uncommitted working-tree changes). Tax (PPN) and inventory valuation/COGS are not implemented anywhere and are not fabricated here.

## 2. Skills and rules applied

`.agents/rules/*` (architecture, code-quality, module-development, security-multitenancy, ui-ux); `.agents/skills/nusa-feature-implementation`, `nusa-repo-context`, `nusa-verification`; `impeccable` (`reference/mode-operate.md`, `operate.md`, `craft-floor.md`: operational screen, standard controls, every state, no decorative motion); `avoid-ai-design` scanner (inside-design-system). `hallmark` and `design-taste-frontend` target landing pages and are not applied. No browser tooling is available in this environment: UI verification is typecheck, build and scanner, plus a manual guide.

## 3. Module boundaries

`pos` depends on `products`, `inventory`, `accounting` (which brings `invoicing`, the ledger owner). Contacts is used optionally for the customer. POS owns registers, payment methods, sessions, orders, payments and refunds. It never writes stock or journal tables directly: it calls Inventory's `postImmediate` and Invoicing's `LedgerService` inside its own transaction (same pattern as Phase 12 calling the ledger). Inventory and Accounting do not reference POS tables; POS stores the ids it received (`stockOperationId`, `journalEntryId`).

No invoice is created for POS sales (a receipt is not a tax invoice); the "Invoice" smart button is therefore not shown.

## 4. Data model (additive, `prisma db push`, tables `mod_pos_*`)

- `PosRegister`: company, code (unique per company), name, warehouse, stock location (INTERNAL, same warehouse), cash journal (type CASH with default account), optional default customer, optional cash-difference account, `maxDiscountPercent`, active flag.
- `PosPaymentMethod`: company, name, type `CASH | BANK_TRANSFER | QRIS`, journal (required for non-cash, BANK/CASH type), active, sequence. Defaults (Tunai, Transfer Bank, QRIS) are created on first configuration read only when missing.
- `PosSession`: register, number, `OPEN | CLOSING | CLOSED`, `activeRegisterKey` (unique; equals registerId while not CLOSED, so a second active session is rejected by the database), opening cash, expected/counted cash, difference and reason, difference journal entry, opened/closed by, version.
- `PosOrder`: session, register, number (assigned on completion), `idempotencyKey` + `requestHash` (unique per company), optional customer, `DRAFT | COMPLETED | CANCELLED | PARTIALLY_REFUNDED | REFUNDED`, subtotal, discount, total, paid, change, refunded, stock operation id, journal entry id, timestamps, version.
- `PosOrderLine`: product/SKU/UoM snapshots, product type, quantity (15,4), unit price, discount %, subtotal, discount amount, total, refunded quantity, stock operation line id.
- `PosPayment`: method + type snapshot, applied amount, tendered amount and change (cash), reference, `PENDING | VERIFIED`, verified by/at.
- `PosRefund` / `PosRefundLine`: original order, session (cash leaves this drawer), number, idempotency key, method, amount, reason, reference, confirmed by, per line quantity/amount/restock flag, stock operation and journal entry ids.

Money is `Decimal(15,2)`, quantities `Decimal(15,4)`, computed with `Prisma.Decimal` server-side only.

## 5. Cashier session workflow

1. **Open**: `pos.sessions.open`. The register must be active and complete. The opening cash is recorded with no journal, because the cash is already in the drawer under Kas. The unique `activeRegisterKey` guarantees one active session per register.
2. **Sell**: only in an OPEN session. Only the opener, or a user with `pos.sessions.manage`, may sell or close in it.
3. **Start closing** (`CLOSING`): new sales are blocked and the server returns the summary. **Resume** returns the session to OPEN.
4. **Close** (`pos.sessions.close`), in one transaction:
   - lock the session row and re-check its status and version;
   - reject while DRAFT orders (payments awaiting verification) remain;
   - recompute expected cash from the database as opening + verified cash payments (net of change) − cash refunds paid from this session;
   - store counted cash and the difference. A non-zero difference requires a reason and the register's difference account; it is posted as a balanced entry between the cash journal account and the difference account. Nothing is ever balanced by inventing payments.
   - mark the session CLOSED and clear `activeRegisterKey`. A repeated close fails on status and version.

## 6. Checkout, payments and idempotency

- The client sends product ids, quantities, UoM, discount %, optional customer, payment lines and an `idempotencyKey` (UUID generated once per checkout attempt).
- The server loads prices from the product master (converted by UoM factor) and rejects discounts above the register's limit. Totals are computed server-side; client totals are never accepted.
- Payment rules:
  - At most one cash line; its amount is the tendered cash, and change = tendered − (total − non-cash), which can never be negative.
  - Non-cash lines (transfer, QRIS) need a reference and an explicit "funds checked" confirmation by the cashier (`pos.payments.verify`). This is labelled **manual confirmation**: there is no gateway and no dynamic QR generation, and scanning a QR code never proves payment.
  - If every payment is verified, the order completes in the same transaction. If a non-cash line is unconfirmed, the order is saved as **DRAFT · awaiting verification** with no stock or ledger effect. It is completed later through `POST /pos/orders/:id/payments/:paymentId/verify` or cancelled.
- **Idempotency**:
  - Same key and same request hash returns the stored order.
  - Same key with a different payload returns 409.
  - A concurrent duplicate hits the unique key, rolls back, and the existing result is returned.
  - After a lost response, the client calls `GET /pos/orders/by-key/:key`.

## 7. Completion effects (one database transaction, all or nothing)

Lock order: session row → order row → product advisory locks (taken inside Inventory) → ledger sequence rows.
1. Assign the order number from the company document sequence.
2. Goods lines → `postImmediate` DELIVERY from the register location to the virtual Customer location, which re-checks availability under the product locks. Concurrent checkouts are serialised per product, so overselling is impossible. Service lines create no movement.
3. Ledger entry in the register's cash journal:
   - debit each payment method's journal account (cash = the register's cash journal account) with the applied amount;
   - credit the `SALES_REVENUE` account for the total, with the customer as partner when given;
   - sourceKey `pos:order:<id>`, dated on the local (Asia/Jakarta) business day.
4. Order → COMPLETED, payments VERIFIED.

If any step fails (stock, period lock, inactive account), the whole transaction rolls back and the order is not COMPLETED: a new checkout returns the error, and a draft stays DRAFT.

No COGS or inventory valuation entry is posted (valuation is not implemented in Inventory), and no tax line.

## 8. Refunds and returns

`pos.orders.refund`, on COMPLETED or PARTIALLY_REFUNDED orders. The order row is locked, and the requested quantities plus those already refunded may not exceed the sold quantity. The amount is computed server-side pro rata from each line's net total.

The refund method is cash, paid out of an OPEN session, or a non-cash method, which needs a reference and an explicit confirmation that the transfer was sent. The refund is recorded only when confirmed; nothing is claimed about the customer's bank.

**Effects**:
- Lines marked "return to stock" go through a RECEIPT from Customer back to the register location. Damaged goods are not restocked: no movement.
- Ledger: debit `SALES_REVENUE`, credit the refund method's account.
- Line refunded quantities and the order status are updated (PARTIALLY_REFUNDED or REFUNDED). The original order, payments and entries are never edited or deleted.

**Duplicate protection**: an idempotency key per refund, plus the row lock and quantity check.

## 9. Receipts

- **Thermal (58/80 mm)**: a browser-print receipt component with `@page` size CSS, printed from the order screen after checkout.
- **A4**: `GET /pos/orders/:id/pdf` through the existing `PdfService`.

Receipt content: company, register, cashier, number, local date/time, lines, discounts, total, payments, tendered and change, and the statement "Bukan faktur pajak". No fiscal or hardware certification is claimed.

## 10. Security

Every endpoint uses `AuthGuard → PermissionsGuard → PosActiveGuard`. Company is always taken from the session. Every referenced id (register, warehouse, location, journal, account, method, customer, product, UoM, session, order) is checked against the tenant and company. DTOs are validated with whitelisting. The server ignores client totals and payment status. Discounts are capped per register. Every state change is audit logged. Errors go through the global `HttpExceptionFilter`, so no raw Prisma errors are exposed.

## 11. Concurrency

The following protections are used, with Prisma 5.22 interactive transactions (`$transaction(fn, { timeout, maxWait })`) at the default READ COMMITTED isolation:
- Unique keys:
  - session `activeRegisterKey`;
  - order and refund `(companyId, idempotencyKey)`;
  - document numbers;
  - ledger `sourceKey`;
  - one stock movement per operation line.
- `SELECT … FOR UPDATE` on session and order rows.
- Inventory's per-product advisory locks.
- Conditional `updateMany` with `version` for state transitions.

## 12. Frontend

Routes in `views/pos/` use `meta.tab`, except the register screen.

- **Register screen** (`meta.layout: 'focus'`):
  - Product area on the left: search by name, SKU or barcode; scanner input is keyboard input followed by Enter; category filter; availability at the register location.
  - Cart on the right: quantity, discount, customer, totals preview.
  - The payment panel is a dialog.
  - The receipt is printed after checkout.
  - An online/offline indicator disables checkout while offline. The non-sensitive cart is kept in sessionStorage per register. A pending checkout key is kept so the outcome can be resolved after an interrupted request.
  - On narrow screens the cart becomes a bottom panel with the checkout button always visible.
- **ERP pages**: Overview, Registers (list + full-page form), Sessions (list + detail with close form), Orders (list + detail with refund form), Payments, Reporting, Configuration (payment methods).
- **Smart Buttons**:
  - On the POS order: customer, inventory operation, refunds; the journal is shown inline.
  - On the product and contact pages: POS orders.

## 13. Reporting

Server-side aggregates over COMPLETED, PARTIALLY_REFUNDED and REFUNDED orders, grouped by the local business day (completedAt converted from UTC to Asia/Jakarta):
- **Totals**: gross (before discount), discounts, net sales, refunds, net after refunds, order count.
- **Breakdowns**: by day, register, cashier, product (net quantity and amount) and payment method (verified applied amounts).
- **Session cash differences**.

These are sales figures, not bank-settled funds.

## 14. Implementation sequence

Plan → schema → Inventory `postImmediate` → POS config (registers, methods) → sessions → catalog → checkout and completion → verification/cancel → refunds → reports/integrations → e2e tests → frontend → smart buttons → regression → docs.

## 15. Testing

`apps/api/test/pos.e2e.mjs` runs on `nusa_erp_test` and covers brief §27 items 1–26: registers, sessions (duplicate open, race), close with difference, product and UoM validation, decimal totals, discount cap, cash with change, transfer/QRIS pending → verify, duplicate key replay and conflict, a concurrent identical checkout, concurrent oversell of the last units, insufficient stock, stock movement exactly once, a service line without movement, a balanced ledger entry and idempotent posting, partial and over refund, a refund race, restock vs damaged, cross-company denial, RBAC, a disabled module, recovery by key, and report sums equal to independently summed rows.

All existing suites are re-run, followed by typecheck, build and the design scanner.

## 16. Status (2026-10-21)

**Implemented**
- **Schema** (additive): 8 tables `mod_pos_*` (registers, payment methods, sessions, orders, order lines, payments, refunds, refund lines) plus back-relations. Pushed to `nusa_erp_test` and, after all suites passed, to the dev DB `nusa_erp`. Row counts of every existing table were unchanged.
- **Inventory contract**: `StockOperationsService.postImmediate` (DONE DELIVERY/RECEIPT inside the caller's transaction, same locks and availability check as `validate`). `InventoryModule` now exports `StockOperationsService` and `StockLedgerRepository`.
- **POS API** under `/api/v1/pos`:
  - registers and payment methods;
  - sessions: open, start closing, resume, close with cash difference entry;
  - catalog with availability, and barcode/SKU lookup;
  - idempotent checkout;
  - manual verification of transfer/QRIS payments, and cancellation of drafts;
  - refunds (restock or damaged; cash from a session or transfer);
  - payments list, reports, Smart Button counts, A4 receipt PDF.
- **Frontend**:
  - The register screen uses the focus layout: search/scan, categories, availability, cart with quantity and discount, payment dialog with split and manual confirmation, a receipt for 58/80 mm browser printing plus A4 PDF, online/offline indicator, and cart and pending checkout kept in sessionStorage with recovery by key. On narrow screens the cart becomes a bottom panel; shortcuts are F2/F9/Esc.
  - ERP pages: overview, register launcher, orders list/detail, refund form, sessions list/detail with the closing flow, payments, reporting, configuration, register form.
- **Smart Buttons**:
  - POS order: session, customer, stock operations, refunds (journal shown inline).
  - Product and contact pages: POS orders.
- **Shared promotions**: `styles/workspace-pages.css` (`wp-*`, previously `features/accounting/accounting.css`), `components/common/ToneChip.vue`. `SearchField` gained `submit` and `focus()`; App.vue gained `meta.layout: 'focus'`.

**Verified**
- `pos.e2e.mjs`: 22 subtests, pass 23 / fail 0 including the parent test, on `nusa_erp_test` in five consecutive runs. Coverage:
  - registers and validation;
  - one active session per register, with a 4-way concurrent open;
  - catalog lookups;
  - server-side totals, decimals, discount cap;
  - cash change;
  - stock out exactly once;
  - balanced entry with net proceeds;
  - idempotent replay, conflicting key reuse, 5 concurrent duplicates;
  - service lines without movements;
  - transfer pending → verify → complete once;
  - QRIS reference rule and split payment;
  - insufficient stock with full rollback;
  - 6 concurrent checkouts for 3 units, of which exactly 3 succeed;
  - draft cancel;
  - partial refund, restock vs damaged, over-refund, duplicate and concurrent refunds;
  - closing: drafts block it, sales are blocked while closing, expected cash is recomputed, the difference is posted, and a concurrent double close lets one win;
  - cross-company isolation;
  - cashier-role RBAC and session ownership;
  - disabled module and dependency enforcement;
  - recovery by key;
  - report totals equal to independently summed rows;
  - audit trail;
  - one revenue entry per completed order.
- **Regression** on the same test API (`node --test` pass/fail): accounting 19/0, invoicing 20/0, inventory 20/0, contacts 19/0, modules 12/0, auth-rbac 12/0, modules-dependency 8/0, products 21/0, crm 19/0, sales 19/0, purchase 13/0. The suites that disable Accounting, Inventory or Contacts now disable POS first and re-enable it.
- `pnpm typecheck` and `pnpm build` pass. avoid-ai-design scanner: 0 findings on `views/pos`, `features/pos`, `views/accounting` and `styles`.

**Not verified**
- No browser tooling was available. The register screen, printing and responsive layout were never rendered: use `docs/manual-testing-guide-phase-13.md`.
- Thermal printing is plain browser printing. No printer model is certified.

**Known limitations**
- No COGS or inventory valuation entry, and no tax (PPN), because neither exists in the ERP.
- Refunds credit the sales revenue account directly; there is no separate sales-returns account.
- Prices come from the product master's sale price (no pricelists).
- The catalog shows at most 60 products per search.
- One session per register.
- No cash in/out movements other than sales and refunds.
- Transfer/QRIS confirmation is a recorded cashier assertion, not bank evidence.

**Deferred**
- Offline selling with synchronisation.
- Dynamic QRIS and payment gateway or EDC integration.
- Automated refunds through providers.
- Loyalty, promotions engine, pricelists.
- Kitchen or restaurant flows.
- Customer display, cash drawer kick, certified printer drivers.
- Fiscal or e-invoice compliance.
