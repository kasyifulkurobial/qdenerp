# Phase 12 — Accounting, General Ledger & Bill Matching Plan

Prerequisites: [phase-11-invoicing-plan.md](./phase-11-invoicing-plan.md) (ledger foundation), [phase-10-inventory-plan.md](./phase-10-inventory-plan.md) (receipts).

## 1. Existing financial architecture (verified 2026-10-21)

| Capability | State | Evidence |
|---|---|---|
| `FinancialAccount` (code, type, role), `FinancialJournal` (SALES/PURCHASE/CASH/BANK/GENERAL type exists, but no GENERAL journal is seeded) | ✔ | schema, `LedgerService.ensureDefaults` |
| `JournalEntry` + lines: insert-only, balanced, unique `sourceKey`, company-scoped accounts/journals, mirror reversals | ✔ tested | invoicing e2e 04/05/10/18 |
| Invoice/bill/credit note/payment posting, allocations, `amountPaid` under row locks | ✔ tested | invoicing e2e |
| PO line → receipt line (`StockOperationLine.purchaseOrderLineId`) → bill line (`InvoiceLine.purchaseOrderLineId`) | ✔ stored | schema |
| Accounting periods / posting locks | ✘ | none |
| Manual journal entries | ✘ | none |
| Chart of accounts management (parent, classification, reconcilable, archive) | ✘ (rename only) | `renameAccount` |
| GL / Trial Balance / P&L / Balance Sheet | ✘ (account balance column only) | |
| Bank statements & reconciliation | ✘ (payments say "not reconciled") | |
| Three-way matching | ✘ | |

**Gaps fixed first (prerequisites):**
1. `ensureDefaults` skipped any company that already had ≥ 4 journals, so new default journals or accounts could never be added. It now creates whatever is missing, by code or role.
2. Period locks are enforced **inside the single `LedgerService.post`**, so every posting path (invoices, bills, payments, reversals, manual entries) respects them. There is no second ledger.

## 2. Module boundaries

- `accounting` depends on `invoicing`, which owns the ledger. Accounting **imports** `InvoicingModule` exports (`LedgerService`, `OrderQuantitiesService`); Invoicing never imports Accounting.
- **Bill posting hook**: a core `PostingHooksService` (registry of synchronous, in-transaction checks). Invoicing runs `vendor-bill.before-post` inside its posting transaction. Accounting registers the three-way-match check when installed, so it adds no compile-time cycle.
- Inventory, Sales and Purchase are read-only sources for matching. Nothing in them is modified.

## 3. Data model changes (additive, `prisma db push`)

| Change | Notes |
|---|---|
| `FinancialAccount` + `parentId?`, `reconcilable`, `reportGroup?` | Same table, no duplicate account model |
| `AccountingPeriod` | `startDate`, `endDate`, `status` OPEN/LOCKED, lock actor and time. Periods may not overlap |
| `ManualEntry` + `ManualEntryLine` | Draft document. Posting creates the real `JournalEntry` through `LedgerService` (`sourceKey manual:<id>:post`), and reversal uses `LedgerService.reverseEntries`. The ledger remains the only source of balances |
| `BankStatementLine` | Signed `amount` (**positive = money in, negative = money out**), optional `externalId` (unique per journal), stored `reconciledAmount` and status |
| `BankReconciliationMatch` | Statement line ↔ journal entry line, positive amount, ACTIVE/REVERSED, with actors |
| `BillMatchPolicy` (one per company) | Tolerances (default **0 %**), `blockPosting` (default **true**), `requirePurchaseOrder` (default false) |
| `BillMatchApproval` | Approved exception per bill line plus a **fingerprint** of the evaluated situation, reviewer and reason. `@@unique([invoiceLineId, fingerprint])` |

## 4. Accounting policies and assumptions

- **Sign convention**: account balance = Σ debit − Σ credit. Reports show balances on their natural side (debit for asset/expense, credit for liability/equity/income).
- **Trial balance**: each account's net opening, period and closing amounts are shown in the debit or credit column by sign. Totals must be equal (guaranteed by balanced entries, and asserted by tests).
- **P&L**: income = credit − debit of INCOME accounts in the range; expense = debit − credit of EXPENSE accounts; net = income − expense. Revenue comes only from posted entries, never from orders.
- **Balance sheet (as of date)**: assets, liabilities and equity. Because there is no year-end close yet, cumulative income − expense is shown as **"Laba (rugi) berjalan belum ditutup"** within equity. The equation is checked, and a non-zero difference is shown as a blocker, not hidden.
- **Control accounts**: manual entries may not post to Receivable, Payable or Customer-Down-Payment accounts. Those balances must stay equal to the invoice subledger.
- **Account immutability**: the type cannot change, and the code cannot change, once an account has posted lines. Accounts are archived, never deleted; archived accounts reject new postings and still appear in reports.
- **Starter chart**: an explicit, permission-gated action that only **adds missing codes**. It never overwrites or seeds automatically. It is Indonesian-oriented and makes **no compliance claim** (PSAK/SAK EMKM).
- **Periods**: posting is rejected when the entry date falls inside a LOCKED period. Unlocking needs `accounting.periods.manage` and a reason, and is audited. Year-end closing is deferred.
- **Bank reconciliation**: matches statement lines to posted entry lines on the journal's bank/cash account, with the same direction. Partial matches are allowed. No match may exceed the remaining amount of either side (checked under `FOR UPDATE` on both rows). Lines of entries that were reversed, or are reversals, are not candidates. Unmatching marks the match REVERSED. Invoice amounts are never modified.
- **Statement dedup**: an `externalId` (bank reference) is unique per journal. Lines without one may be identical (two equal transfers on the same day are legitimate). The API returns a `possibleDuplicate` warning but does not reject them.

## 5. Three-way matching rules (deterministic, evaluated per vendor-bill product line)

Precedence (first hit wins):

| Class | Rule |
|---|---|
| `MISSING_PURCHASE_ORDER` | Line has no PO line (manual bill or free-text line) |
| `REVIEW_REQUIRED` | Vendor differs from the PO vendor, the UoM differs from the PO line, the currency differs, or the PO is not CONFIRMED |
| `MISSING_RECEIPT` | GOODS line, Inventory installed, received quantity = 0 |
| `QUANTITY_MISMATCH` | Cumulative billed (other posted bills net of credit notes + this bill) > cap × (1 + qty tolerance). Cap = received for GOODS when Inventory is installed, otherwise ordered |
| `PRICE_MISMATCH` | \|bill price − PO price\| > PO price × price tolerance, or the discount differs |
| `MATCHED` | none of the above |

The bill's overall status is its worst line. Blocking classes are everything except MATCHED, and MISSING_PURCHASE_ORDER is blocking only when `requirePurchaseOrder` is set. With `blockPosting` on, a vendor bill cannot be posted while a blocking line lacks a valid approval.

An approval is valid only while the line's **fingerprint** (class, billed quantity, price, received quantity, other billed) is unchanged. Editing the bill or receiving more goods invalidates stale approvals automatically.

For bills that were already posted, matching is review-only (approval with a reason). Posted history is never edited.

## 6. API (`/api/v1/accounting`, Auth → Permissions → AccountingActiveGuard)

- **Accounts**: `GET/POST /accounts`, `GET/PUT /accounts/:id`, `POST /accounts/starter-chart` (`accounting.accounts.manage`)
- **Journals**: `GET /journals`, `PUT /journals/:id` (`accounting.journals.manage`: name, active, default account with type validation)
- **Manual entries**: `GET/POST /entries`, `GET/PUT /entries/:id`, `POST /entries/:id/post` · `/reverse` · `/cancel`
- **Ledger and reports**: `GET /ledger` (account, date range, journal; opening/period/closing plus a paginated running balance), `GET /reports/trial-balance`, `/reports/profit-loss`, `/reports/balance-sheet`, `GET /overview`
- **Periods**: `GET/POST /periods`, `POST /periods/:id/lock` · `/unlock`
- **Bank**: `GET/POST /bank/statement-lines`, `DELETE /bank/statement-lines/:id` (only if unmatched), `GET /bank/statement-lines/:id/candidates`, `POST /bank/matches`, `POST /bank/matches/:id/unmatch`
- **Matching**: `GET /matching/policy`, `PUT /matching/policy`, `GET /matching/bills`, `GET /matching/bills/:id`, `POST /matching/approvals`, `GET /matching/purchase-orders/:id`

## 7. UI architecture

Pages in `views/accounting/` with `meta.tab` routes (Phase 10 pattern), the shared `PageHeader`, `DataTable`, `FilterToolbar`, `SearchField`, `RecordSmartButtons`, `RecordStatusBar`, `ConfirmDialog` and `useRequest`. Dense tables, no Kanban. Full-page forms for accounts and manual entries; statement lines are typed into an inline grid on the Bank & Cash page (several rows per save). Shared page styles live in `styles/workspace-pages.css` (`wp-*` classes; moved there from the Accounting feature in Phase 13 when POS reused them) instead of being repeated in each scoped view. Small dialogs only for post/reverse/lock/approve/match confirmations.

Smart Buttons:
- PO: Matching status.
- Vendor bill: Receipts, Matching.
- Stock receipt: Vendor Bills.

Skills: `impeccable` (operational-screen mode, craft floor), `avoid-ai-design` (scanner, inside-design-system profile).

## 8. Testing

`apps/api/test/accounting.e2e.mjs` on `nusa_erp_test` covers brief §31 items 1–29:
- CoA uniqueness and immutability
- manual entry balanced/unbalanced, duplicate post, reversal and concurrent reversal
- period lock affecting invoices too
- GL running balance, TB equality, P&L and BS equation computed independently from journal lines
- AR/AP integration
- reconciliation (exact, partial, over-match, double-match race, unmatch)
- three-way matching (partial receipt, partial bills, quantity/price mismatch, missing receipt, approval and fingerprint invalidation, posting block)
- isolation, RBAC, disabled module, audit

All existing suites are rerun for regression, followed by typecheck and build. No browser tooling is available, so the UI is verified by typecheck, build and the design scanner only.

## 9. Sequence

Plan → schema → ledger prerequisites (defaults, period lock, posting hooks) → accounts/journals → manual entries → reports → periods → bank reconciliation → matching (+ bill hook) → tests → frontend → Smart Buttons → regression → docs.

## 10. Status (2026-10-21)

**Implemented**
- Schema (additive): account hierarchy/report group/reconcilable flag, periods, manual entries, bank statement lines and matches, match policy and approvals. Pushed to `nusa_erp_test` and, after all suites passed, to the dev DB `nusa_erp` (row counts of every existing table unchanged; 7 new empty tables).
- Ledger prerequisites: per-item `ensureDefaults` (adds `MISC` journal and report groups without overwriting), period lock inside `LedgerService.post`, `PostingHooksService` with the `vendor-bill.before-post` hook.
- Accounting API (§6) and frontend: overview, chart of accounts (list/form/detail), manual entries (list/form/detail with post/reverse/cancel), general ledger, trial balance / P&L / balance sheet, bank & cash statement lines, reconciliation workspace, bill matching workspace, periods, configuration.
- Smart Buttons: PO → matching status; vendor bill → receipts and matching; stock receipt → vendor bills.

**Verified**
- `accounting.e2e.mjs`: 18/18 subtests on `nusa_erp_test` in four consecutive runs.
- Regression on the same test API: inventory 20/20, invoicing 20/20, contacts 19/19, modules 12/12, auth-rbac 12/12, modules-dependency 8/8, products 21/21, crm 19/19, sales 19/19, purchase 13/13.
- `pnpm typecheck` and `pnpm build`: pass. avoid-ai-design scanner: 0 findings on `views/accounting` and `features/accounting`.

**Fixed during verification**
- Raw-SQL date comparisons were shifted by the database session timezone (Asia/Bangkok), so entries on a period's first day counted as opening balance and posted bills were re-judged against later receipts. All accounting raw SQL now binds dates through `utcTimestamp()`; test 07 asserts both boundaries.
- `invoicing.e2e` and `contacts.e2e` now disable Accounting before disabling the modules it depends on, and re-enable it afterwards.

**Not verified**
- No browser tooling was available, so the pages were not rendered or clicked through. Use `docs/manual-testing-guide-phase-12.md`.

**Deferred (out of scope per brief)**
Fiscal year closing entries, FX revaluation, inventory valuation, tax automation and DJP/Coretax, bank feeds or statement file import, consolidation, payroll.
