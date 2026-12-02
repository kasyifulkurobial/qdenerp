# Phase 10 — Inventory & Warehouse Management Plan

Prerequisite review: [claude-handover-phase-1-to-9.md](./claude-handover-phase-1-to-9.md).

## 1. Domain model

### Stock policy (the single source of truth)
- **`StockMovement` is the ledger.** A movement moves `baseQuantity` (product base UoM) of one product from a source location to a destination location. Movements are insert-only. No API updates or deletes them, and corrections are new movements (adjustments or reverse transfers).
- **Stock On Hand** for (product, location) = Σ incoming − Σ outgoing posted movements. It is always computed with PostgreSQL aggregation. There is no stock column on `Product` and no cached balance table.
- **Owned stock** = locations of type `INTERNAL` or `TRANSIT`. `SUPPLIER`, `CUSTOMER` and `INVENTORY_ADJUSTMENT` are virtual counterpart locations, and their balances never appear in On Hand.
  - Warehouse stock = owned stock in locations whose `warehouseId` is that warehouse.
  - Company stock = owned stock across all of the company's locations.
  - Stock is held at the exact location. Parent locations do not aggregate children for availability checks.
- **Reserved** = Σ `ACTIVE` `StockReservation.baseQuantity` for (product, location). **Available = On Hand − Reserved.**
- Only `GOODS` products can be stocked. `SERVICE` lines are skipped when generating operations from orders and rejected on manual lines.
- Precision: entered quantities are `Decimal(15,4)`. `baseQuantity = qty × lineUom.factor ÷ baseUom.factor`, rounded half-up to 6 dp (`Decimal(20,6)`). All checks compare base quantities with `Prisma.Decimal`, never JS floats.

### Entities (all with `tenantId` + `companyId`)

| Model | Key fields | Constraints |
|---|---|---|
| `Warehouse` | `name`, `code` (≤10, upper), `address?`, `isActive`, `stockLocationId?` (default internal location) | `@@unique([companyId, code])` |
| `StockLocation` | `warehouseId?`, `parentId?`, `name`, `code` (full path e.g. `WH/STOCK`), `type`, `isSystem`, `isActive` | `@@unique([companyId, code])`; parent must be in the same company and warehouse, with no cycles; virtual types never have a warehouse |
| `StockOperation` | `documentNumber`, `type` (RECEIPT · DELIVERY · INTERNAL_TRANSFER · ADJUSTMENT), `status` (DRAFT · READY · DONE · CANCELLED), `sourceLocationId`, `destinationLocationId`, `warehouseId?`, `partnerId?` (Contact), `purchaseOrderId?`, `salesOrderId?`, `backorderOfId?`, `adjustmentReason?`, `scheduledDate`, `validatedAt?`, `validatedById?`, `cancelledAt?`, `cancelReason?`, `notes?`, `version` | `@@unique([companyId, documentNumber])` |
| `StockOperationLine` | `productId`, `uomId`, `plannedQuantity`, `doneQuantity`, `countedQuantity?` (adjustments), `purchaseOrderLineId?`, `salesOrderLineId?` | FKs to order lines (explicit, server-validated) |
| `StockMovement` | `operationId`, `operationLineId`, `productId`, `sourceLocationId`, `destinationLocationId`, `quantity`, `uomId`, `baseQuantity`, `effectiveAt`, `createdById` | **`@@unique([operationLineId])`**, so a line can be posted at most once |
| `StockReservation` | `operationLineId` (unique), `productId`, `locationId`, `baseQuantity`, `status` (ACTIVE · RELEASED · CONSUMED) | |

Status flow: `DRAFT → READY → DONE`, with `DRAFT | READY → CANCELLED`. `READY` means "checked and held". For deliveries, transfers and stock-decreasing adjustments, moving to READY creates reservations (all-or-nothing). For receipts, READY is only a marker. Validation is allowed from DRAFT or READY.

`IN_PROGRESS` from the brief is intentionally omitted. There is no picking/packing step in the MVP, and done quantities are entered on the operation itself.

## 2. Workflows

| Workflow | Source → Destination | Notes |
|---|---|---|
| Receipt | `SUPPLIER` (virtual) → warehouse internal location | Manual, or generated from a confirmed PO |
| Delivery | warehouse internal → `CUSTOMER` (virtual) | Manual, or generated from a confirmed SO; availability enforced |
| Internal transfer | owned → owned (different locations) | Availability enforced; company stock total is unchanged |
| Adjustment | `INVENTORY_ADJUSTMENT` ↔ internal | User enters the **counted** quantity. The server computes `counted − onHand` **at validation time, under lock**, and posts the difference in the correct direction. A reason is required, and the UI asks for explicit confirmation |

**Validation (posting)** runs in one transaction:
1. `SELECT … FOR UPDATE` on the operation. Re-check status is DRAFT/READY and the version matches.
2. If the operation is linked to a PO/SO, `SELECT … FOR UPDATE` on that order to serialize the outstanding-quantity checks.
3. `pg_advisory_xact_lock` per (company, product) in sorted order, so concurrent deductions of the same product serialize without deadlocks.
4. Recompute base quantities, and check the outstanding quantity (no over-receipt / over-delivery) and availability (`onHand − reservedByOthers ≥ qty`). Negative stock is always rejected.
5. Insert movements (the unique key per line is the second line of defense), consume or release reservations, set `DONE` and bump the version.
6. If any line has done < planned, a **backorder** (new DRAFT operation linked through `backorderOfId` and the same order lines) is created with the remainder, unless the user chooses `createBackorder=false`.
7. Write an audit log entry after commit.

Draft creation never touches stock.

## 3. Sales / Purchase integration

- Core gains `DomainEventsService` (in-process, awaited, handler errors logged and isolated).
- `SalesService.confirmOrder` / `cancelOrder` and `PurchaseService.confirmOrder` / `cancelOrder` emit events after their own commit. Sales/Purchase do not import Inventory.
- Inventory subscribes. If the tenant has Inventory installed, it runs `ensureOperationForOrder`:
  - **Idempotent policy**: under `FOR UPDATE` on the order, if an open (DRAFT/READY) operation already exists for the order, return it. Otherwise compute the outstanding base quantity per GOODS line (ordered − done). If nothing is outstanding, do nothing; otherwise create one DRAFT operation.
  - Repeated confirmations, retried events and the manual "Create receipt/delivery" button all go through the same function, so duplicates cannot be created.
- Cancelling an order cancels its open operations and releases their reservations. Completed operations stay (returns are out of scope).
- Source/destination defaults: the first active warehouse's default stock location, and the company's virtual supplier/customer location. If no warehouse exists, nothing is generated and the manual button reports "create a warehouse first".

## 4. Smart Buttons

| Where | Button | Data |
|---|---|---|
| Sales Order detail | **Pengiriman** (count + done/open breakdown) | `GET /inventory/integrations/sales-orders/:id` |
| Purchase Order detail | **Penerimaan** (count) | `GET /inventory/integrations/purchase-orders/:id` |
| Product detail (GOODS) | **On Hand** (qty + UoM), **Mutasi Stok** (count) | `GET /inventory/products/:id/stock-summary` |

All use the existing `RecordSmartButtons` with `module: 'inventory'` and `permission: 'inventory.read'`, so they are hidden when Inventory is not installed or the user lacks permission. One linked record opens its detail; several open a filtered list in a workspace tab.

## 5. Database migration plan

The project uses `prisma db push` with no migration history. Phase 10 changes are **additive only**: new enums, new tables and new back-relation fields. No existing column changes. The sequence:
1. `prisma db push` against the isolated `nusa_erp_test` database, then run all tests there.
2. Then apply to the dev DB `nusa_erp` with `pnpm db:push`. The push is additive, so existing records are untouched.

Indexes: movements `(companyId, productId, destinationLocationId)`, `(companyId, productId, sourceLocationId)`, `(companyId, effectiveAt)`, `(operationId)`; operations `(tenantId, companyId, type, status)`, `(salesOrderId)`, `(purchaseOrderId)`; reservations `(companyId, productId, locationId, status)`; locations `(companyId, type)`.

## 6. Backend API (`/api/v1/inventory`, guarded by Auth + Permissions + Inventory-installed guard)

| Method | Path | Permission |
|---|---|---|
| GET | `/overview` | `inventory.read` |
| GET/POST | `/warehouses` | read / `inventory.warehouses.manage` |
| GET/PUT | `/warehouses/:id` | read / `inventory.warehouses.manage` |
| GET/POST | `/locations` | read / `inventory.warehouses.manage` |
| GET/PUT | `/locations/:id` | read / `inventory.warehouses.manage` |
| GET/POST | `/operations` (`?type&status&search&salesOrderId&purchaseOrderId&productId`) | read / per-type create permission |
| GET/PUT | `/operations/:id` | read / per-type create permission (DRAFT only) |
| POST | `/operations/:id/ready` · `/unreserve` · `/validate` · `/cancel` | per type (see §7) / `inventory.manage` for cancel |
| GET | `/movements` (`?productId&locationId&warehouseId&dateFrom&dateTo&page`) | `inventory.read` |
| GET | `/stock` (`?groupBy=product|warehouse|location&productId&warehouseId&locationId&search`) | `inventory.reports.read` |
| GET | `/products/:id/stock-summary` | `inventory.read` |
| GET | `/integrations/sales-orders/:id` · `/integrations/purchase-orders/:id` | `inventory.read` |
| POST | `/integrations/sales-orders/:id/delivery` · `/integrations/purchase-orders/:id/receipt` | deliveries / receipts create |

## 7. Permissions

`inventory.read`, `inventory.manage`, `inventory.receipts.create`, `inventory.deliveries.create`, `inventory.transfers.create`, `inventory.transfers.validate`, `inventory.adjustments.manage`, `inventory.warehouses.manage`, `inventory.reports.read`.

| Action | RECEIPT | DELIVERY | INTERNAL_TRANSFER | ADJUSTMENT |
|---|---|---|---|---|
| create / edit / ready / unreserve | receipts.create | deliveries.create | transfers.create | adjustments.manage |
| validate | receipts.create | deliveries.create | **transfers.validate** | adjustments.manage |
| cancel | inventory.manage | inventory.manage | inventory.manage | inventory.manage |

Roles: company-admin gets all of them. Employee gets read, receipts.create, deliveries.create and transfers.create (no validate-transfer, adjustments or cancel).

## 8. Frontend plan

Skills applied: `nusa-feature-implementation` (workflow), `impeccable` Operate mode + craft floor (states, density, consistency, modal only for confirmation), `avoid-ai-design` inside-design-system profile (surgical, Sage & Ivory tokens, no new palette). Landing-page skills are not applicable.

- `features/inventory/api/inventory.service.ts` (all HTTP through `apiClient`) and `features/inventory/composables/` (list/detail loading state).
- Pages in `views/inventory/`: Overview, Operations list (`/inventory/operations`, shared by Receipts/Deliveries/Transfers/Adjustments through the route's `type` meta; List + Kanban via `ViewSwitcher`), Operation detail, Operation form (full page, `isDirty` discard guard), Warehouses list/form/detail, Locations list (indented hierarchy)/form, Stock Movements (read-only, filters, pagination), Reporting (on hand by product / warehouse / location).
- Reused: `DataTable`, `SearchField`, `FilterToolbar`, `PaginationControl` (via DataTable), `ViewSwitcher`, `RecordSmartButtons`, `RecordStatusBar`, `ConfirmDialog`, `EmptyState`, `LoadingState`.
- Router: new routes declare `meta.tab`, and one generic branch in `afterEach` opens their tab, so no new `if/else` entries are needed.
- Removed: `modules/inventory-demo` (hardcoded fake stock figures).

## 9. Testing strategy

- `apps/api/test/inventory.e2e.mjs` (node:test, same style as the existing suites) runs against an API process started with `DATABASE_URL=…/nusa_erp_test` on port 4100. That database is created and seeded by the normal bootstrap, so the dev DB is never touched.
- Coverage maps to brief §27: warehouse/location validation, hierarchy cycles, cross-company rejection, receipt/partial/backorder, duplicate generation, delivery/over-delivery/insufficient stock, transfer, negative stock, adjustment math, service product rejection, UoM conversion and decimal precision, company/tenant isolation, staff permission denials, disabled-module 403, **parallel validation race** (only one succeeds; stock never negative), reservation conflicts, aggregation correctness, audit rows, and Sales/Purchase event integration.
- Regression: rerun the existing Sales and Purchase e2e suites against the test API, then `pnpm typecheck` and `pnpm build`.
- Fresh test database: suites leave rows behind (products, documents, BOMs, ...), and a long-lived `nusa_erp_test` collects thousands of them, which makes list-based assertions flaky. Start over with `DATABASE_URL=…/nusa_erp_test prisma db push --force-reset --skip-generate` (only ever on the test database), start the API on it, then run `node apps/api/test/_baseline.mjs` (idempotent: it installs the modules the suites use and creates what an empty installation only creates on first use: the operational accounts and journals, a default warehouse and the operation types) and the suites. The whole regression passes from an empty database.
- Browser check of the main flows (if browser automation is available in the session).

## 10. Implementation sequence

1. Handover + plan (this document) and `CLAUDE.md`.
2. Core fixes: `AuthGuard.userId`, `DomainEventsService`.
3. Schema + manifest + permissions + bootstrap.
4. Inventory backend: locations/warehouses → operations → posting engine → reservations/adjustments → reports → integrations.
5. Sales/Purchase event emission.
6. Frontend service/composables → pages → Smart Buttons.
7. Tests on the isolated DB, regression suites, typecheck, build.
8. Docs and final report.

## 11. Out of scope (deliberately not implemented)

Invoicing/bills, payments, accounting journals, valuation/costing (FIFO/AVCO), lots/serials/expiry, manufacturing, barcode hardware, routes/multi-step pick-pack-ship, intercompany transfers, customer returns/reverse pickings (corrections go through adjustments or transfers).

## 12. Implementation status (2026-10-20)

| Area | Status |
|---|---|
| Schema (6 tables, 5 enums), manifest, permissions, roles | Implemented and verified (test DB + dev DB `db push`, additive only) |
| Warehouses, locations, hierarchy/cycle/company rules, archive guards | Implemented and verified (e2e 03–05, 18) |
| Receipts / deliveries / transfers / adjustments, backorders, reservations | Implemented and verified (e2e 07–12) |
| Concurrency (parallel deduction, double posting) | Verified (e2e 09) |
| Sales/Purchase integration, idempotent generation, cancellation cascade | Verified (e2e 13, 14, 19) |
| Isolation, permissions, disabled module, audit actor | Verified (e2e 15–17, 19) |
| Frontend pages, Smart Buttons (SO, PO, Product) | Implemented; typecheck + production build pass. **Not browser-verified** (no browser tooling was available in the session) |

Deviations from the brief: no `IN_PROGRESS` status (DRAFT → READY → DONE); source/destination locations are per operation, not per line; no separate "Configuration" nav item (Warehouses and Locations are the configuration); the warehouse report is grouped by warehouse × product, so different units are never summed together.

Out-of-band fixes: `AuthGuard` now exposes `userId` (§11.1 of the handover). The layout keys only `meta.tab` routes by full path, so tabs that reuse a route component get their own instance.
