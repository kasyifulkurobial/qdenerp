# Phase 14 — UMKM Business Applications (Retail, Restaurant, Garment, Service Projects): Plan

Status: implementation plan, written 2026-10-21 after reviewing the repository. §14 records the delivered state.

## 1. Existing architecture findings (verified in code)

| Area | What exists | Phase 14 use |
|---|---|---|
| Module registry | Static manifests, dependency check on enable/disable, per-tenant installation, `*ActiveGuard` per module | four new optional modules, **not** installed by bootstrap |
| Products (Phase 6) | `Product` is the single stock/sale/purchase unit (SKU and barcode unique per company), `ProductCategory`, `Uom` with conversion factors | variants are real `Product` rows linked to a new `ProductTemplate`: Inventory, Sales, Purchase, POS, Invoicing keep working unchanged |
| Inventory (Phase 10) | movements per product/location, `postImmediate` (Phase 13) | stock shown per variant; no new stock counters |
| Sales (Phase 8) | `SalesService.createSalesOrder` (exported), line prices supplied by the caller | the garment size matrix creates quotations through this service with server-computed prices |
| POS (Phase 13) | idempotent `PosOrdersService.checkout`, catalog, lookup, server pricing from `Product.salePrice` | restaurant pays through `checkout`; retail price lists reach POS through a core hook (POS does not import Retail) |
| Core hooks | `PostingHooksService` (in-transaction vetoes), `DomainEventsService` (post-commit) | new `PriceResolverService` registry in `core/events` |
| Frontend | `DataTable`, `ViewSwitcher` (list/kanban/grid), `FilterToolbar`, `SearchField`, `RecordSmartButtons`, `RecordStatusBar`, `ConfirmDialog`, `PageHeader`, `ToneChip`, `workspace-pages.css`, `meta.tab` routes, `meta.layout: 'focus'` | reused everywhere |

**Not present.** The brief names `FormField`, `DocumentPageLayout` and a shared Kanban component; none of these exist. The Kanban is implemented inside the CRM view with HTML5 drag-and-drop. Phase 14 follows that pattern inside each feature and does not create a generic framework.

**History sources.** Antigravity conversation exports are not in the repository. The handover doc, the phase plans and git history (5 commits; Phases 10–13 uncommitted) were used instead.

## 2. Skills and rules applied

- `.agents/rules/*`.
- `nusa-feature-implementation`, `nusa-repo-context`, `nusa-verification`.
- `impeccable` (operate mode, craft floor): standard controls, every state, no decorative motion.
- `avoid-ai-design` scanner.

No browser tooling is available, so UI verification is typecheck, build and scanner, plus a manual guide.

## 3. Module boundaries and dependencies

| Module | Depends on | Owns | Never duplicates |
|---|---|---|---|
| (Products extension) | — | attributes, values, templates, variant links | the Product master: variants are Products |
| `retail` | products, inventory, pos | price lists; retail catalog/availability views | stock, POS orders |
| `restaurant` | pos, products | dining areas, tables, restaurant orders, kitchen tickets | payments, stock (POS does both) |
| `garment` | products, sales, inventory | garment models, matrix orders (links to Sales Orders), production work orders | sales orders, stock |
| `service-projects` | contacts | projects, milestones, tasks, time entries | sales orders, invoices (linked, read-only) |

## 4. Data model (additive, `prisma db push`)

**Products extension**
- `ProductAttribute` (name unique per company).
- `ProductAttributeValue` (name unique per attribute, optional code).
- `ProductTemplate`: name, product type, base UoM, category, default prices, SKU prefix.
- `ProductTemplateAttribute`: ordered.
- `Product.templateId` and `Product.variantKey`, with `@@unique([templateId, variantKey])`. The key is the sorted value ids, so the same combination can never be created twice.
- `ProductVariantValue`: links a variant to its attribute values.

Existing products keep `templateId = null` and behave exactly as before.

**Retail**
- `PriceList`: name, currency, start/end date, priority, optional register scope, active.
- `PriceListItem`: exactly one of product or template; exactly one of fixed price or discount %; unique per list and target.

**Restaurant**
- `DiningArea`.
- `RestaurantTable`: capacity, active, `activeOrderId` unique.
- `RestaurantOrder`: number, type DINE_IN/TAKEAWAY, table, register/session, `OPEN | PAID | CANCELLED`, payment idempotency key, POS order id.
- `RestaurantOrderLine`: product, quantity, sent quantity, note.
- `KitchenTicket` (number, QUEUED→PREPARING→READY→SERVED or CANCELLED, version) and `KitchenTicketLine`.

**Garment**
- `GarmentModel`: template, size attribute, color attribute.
- `GarmentMatrixOrder`: model ↔ Sales Order link.
- `GarmentWorkOrder`: number, model, optional Sales Order, `DRAFT | PLANNED | IN_PROGRESS | COMPLETED | CANCELLED`, responsible user, due date, version.
- `GarmentWorkOrderLine`: variant, planned, completed.
- `GarmentWorkOrderLog`: notes and progress deltas.

**Service projects**
- `Project`: number, customer, title, description, status, dates, owner, optional Sales Order, version.
- `ProjectMilestone`.
- `ProjectTask`: status TODO/IN_PROGRESS/REVIEW/DONE, priority, assignee, due date, milestone, sort order, version.
- `ProjectTimeEntry`: user, task, date, minutes, billable, `DRAFT | SUBMITTED | APPROVED | REJECTED`, idempotency key.

## 5. Key rules

**Variant generation**
- The server computes the combinations of the **explicitly selected** values, capped at 100 per request and 500 per template.
- Duplicates are skipped by the unique key and reported.
- Generated SKUs are `PREFIX-VALUECODES`; a collision with an existing SKU is rejected and nothing is created.

**Price precedence (deterministic)**
1. Only active lists in effect on the business day (WIB) are considered.
2. A list scoped to the register beats a company-wide list; within the same scope, the higher priority wins.
3. Two active lists with the same scope and priority and overlapping dates are rejected when saved, so the rule is never ambiguous.
4. Inside a list, a product item beats a template item.
5. Fixed prices are used as is; discounts are taken off the master sale price, rounded to 2 decimals half-up.
6. If nothing matches, the master price applies.

POS asks the resolver at catalog, lookup and checkout time. The resolver is the authority; client prices are ignored. The order line snapshots the price list name.

**Tables**
- A table is assigned to an order by a conditional update of `activeOrderId` from null, so a concurrent second assignment fails.
- The table is released when the order is paid or cancelled.

**Kitchen tickets**
- "Send to kitchen" locks the order row and sends only the quantities not yet sent, under an idempotency key. A retry or double click cannot create a second ticket for the same quantities.
- Status moves one step forward at a time, guarded by version; it can be cancelled until served.
- A ticket never marks an order paid and never moves stock.

**Restaurant payment**
- Payment goes through `PosOrdersService.checkout` with the order's lines and a stored idempotency key, so retries return the same POS order.
- The order becomes PAID only when the POS order is COMPLETED. A pending transfer/QRIS leaves it OPEN, linked to the POS order, and a later "check payment" settles it.
- Stock moves only through POS, for GOODS menu items. Ingredient-level consumption (recipes/BOM) is deferred.

**Garment**
- Matrix cells must be variants of the model's template; quantities are ≥ 0 with at least one > 0.
- A per-size unit price override must be ≥ 0; otherwise the variant's sale price is used.
- A DRAFT Sales Order (quotation) is created through `SalesService` and linked.
- Work order progress is locked and cannot exceed the planned quantity. Completion is a conditional status update, so a double completion fails.
- Production is **operational tracking only**: no material consumption or finished-goods receipt is posted (there is no production location or valuation).

**Projects**
- Tasks change status by drag-and-drop or a status menu (the accessible alternative), persisted with version checks.
- Time entries: 1–1440 minutes; a user's daily total may not exceed 24 h. An idempotency key prevents double submission. Only the owner or a manager approves, and approved entries are read-only.
- Related quotations/invoices come only from the linked Sales Order (real relationships). There is no invoicing from timesheets.

## 6. API (all under `AuthGuard → PermissionsGuard → <Module>ActiveGuard`)

- **Products**:
  - `GET/POST /products/attributes`, `POST /products/attributes/:id/values`
  - `GET/POST /products/templates`, `GET /products/templates/:id`, `POST /products/templates/:id/variants`
- **Retail**:
  - `GET /retail/catalog` (templates and simple products with stock and price)
  - `GET /retail/lookup?code=`
  - `GET/POST /retail/price-lists`, `GET/PUT /retail/price-lists/:id`
  - `GET /retail/price-preview?productId=&registerId=`
- **Restaurant**:
  - `GET/POST /restaurant/areas`; `GET/POST /restaurant/tables`, `PUT /restaurant/tables/:id`
  - `GET /restaurant/floor`
  - `GET/POST /restaurant/orders`, `GET /restaurant/orders/:id`, `PUT /restaurant/orders/:id/lines`
  - `POST /restaurant/orders/:id/send`, `POST /restaurant/orders/:id/pay`, `POST /restaurant/orders/:id/settle`, `POST /restaurant/orders/:id/cancel`
  - `GET /restaurant/kitchen`, `POST /restaurant/tickets/:id/status`
- **Garment**:
  - `GET/POST /garment/models`, `GET /garment/models/:id` (with matrix)
  - `POST /garment/models/:id/sales-orders`
  - `GET/POST /garment/work-orders`, `GET /garment/work-orders/:id`
  - `POST /garment/work-orders/:id/status`, `POST /garment/work-orders/:id/progress`
  - `GET /garment/integrations/sales-orders/:id`
- **Projects**:
  - `GET/POST /projects`, `GET/PUT /projects/:id`
  - `POST /projects/:id/milestones`, `PUT /projects/milestones/:id`
  - `GET/POST /projects/:id/tasks`, `PUT /projects/tasks/:id`, `POST /projects/tasks/:id/move`
  - `GET/POST /projects/:id/time-entries`, `POST /projects/time-entries/:id/status`
  - `GET /projects/integrations/contacts/:id`

## 7. UI

Pages in `views/<module>/` use `meta.tab` routes and full-page create/edit.

**Products**: an attributes page; template list/form/detail with an explicit variant generator (pick values, preview the count, then generate).

**Retail**:
- Catalog (list/grid via `ViewSwitcher`) with stock and resolved price.
- Price lists: list, full-page form with an item grid, detail.

**Restaurant**:
- Floor (table grid by area).
- Orders list and order workspace (lines, send to kitchen, pay through a POS session).
- Kitchen board (column per status, polling every 10 s).
- Areas and tables configuration.

**Garment**:
- Model list/form.
- Size-matrix workspace: a colour × size grid, keyboard navigation with arrows and Enter, per-size price row, totals.
- Work orders: list/kanban/form/detail with progress.

**Projects**:
- Project list, form and detail.
- Task list/kanban (HTML5 drag and drop plus a status select per card), task form.
- Milestones, timesheet form and list.

**Smart Buttons** use real counts and respect module and RBAC:
- Product → variants, POS orders.
- Template → variants and stock.
- Restaurant order → POS order, kitchen tickets.
- Work order → Sales Order.
- Sales Order → production orders, matrix model.
- Project → customer, Sales Order, invoices, tasks, timesheets.
- Contact → projects.

## 8. Security

- Company is always taken from the session; every referenced id is checked against tenant and company.
- DTO whitelisting; prices, totals and quantities are always computed server-side.
- Version checks for lost updates; conditional updates for status transitions.
- Unique keys: variant combination, price list item target, table assignment, kitchen send key, work order number, time entry key.
- Audit logs on every state change.

## 9. Migration

Additive only.

- `Product` gains two nullable columns. No backfill: existing products stay simple.
- New tables are pushed to `nusa_erp_test` first, then to `nusa_erp` after all suites pass, with a before/after row-count check.

## 10. Tests

`apps/api/test/umkm.e2e.mjs` runs on `nusa_erp_test` and covers brief §28:
- **Variants**: creation, attribute validation, uniqueness and limits, existing product compatibility.
- **Price lists**: rule selection and precedence, ambiguity rejection, POS checkout using list prices.
- **Restaurant**: table assignment and a concurrent allocation race, kitchen ticket creation, duplicate send under concurrency, the status workflow, payment via POS with stock and ledger, table release.
- **Garment**: matrix validation and totals, Sales Order link, work order lifecycle, progress limits, double-completion race, no stock movement.
- **Projects**: CRUD, task move persistence and version conflict, timesheet validation and the 24 h limit, duplicate submit, approval, assignment of company users only, related Sales Order and invoices.
- **Cross-cutting**: RBAC (employee), module activation and dependencies, company isolation, audit.

All existing suites are re-run, followed by typecheck, build and the scanner.

## 11. Milestones

Plan → schema → products variants → core price resolver + retail → POS hook wiring → restaurant → garment → projects → tests → frontend → smart buttons → regression → docs.

## 14. Status (2026-10-21)

**Implemented**
- **Schema** (additive): 22 new tables, plus `Product.templateId` and `Product.variantKey` (nullable, unique together) and `PosOrderLine.priceListName`.
  - Pushed to `nusa_erp_test`, then to `nusa_erp` after all suites passed. No existing row count changed.
  - `--accept-data-loss` was needed only for the new unique index on the two new, all-null columns; PostgreSQL treats nulls as distinct, so no existing row could conflict.
- **Core**:
  - `PriceResolverService` (pricing hook);
  - `ModuleActiveGuard`/`moduleActor` (guard factory for new modules);
  - `assertCompanyUser`/`companyUsers`;
  - Inventory `onHandTotals` (batch stock);
  - `PosOrdersService` exported for Restaurant.
- **Products extension**: attributes, templates, bounded explicit variant generation (100 per run, 500 per template), variant info. Routes are under `/product-variants`, because `/products/:id` is taken.
- **Retail**: price lists with deterministic precedence and ambiguity rejection (advisory lock per company), price preview, catalog with stock and resolved price, barcode/SKU lookup. POS catalog, lookup and checkout charge resolved prices, and each order line snapshots the price list name.
- **Restaurant**:
  - areas and tables; table seating by conditional assignment;
  - orders with lines, where sent quantities are protected;
  - kitchen tickets with a send key and row lock, one forward step at a time, version-checked;
  - kitchen board with 10 s polling;
  - payment through the POS checkout with a per-order key, settle for pending transfer/QRIS, cancel rules.
- **Garment**:
  - models restricted to size (× colour) templates;
  - size matrix with server pricing and per-size overrides, creating a DRAFT Sales quotation through `SalesService` (the key is claimed first);
  - work orders with lifecycle, locked progress capped at planned, conditional completion, logs.
  - Production is operational tracking only: no stock movements.
- **Service projects**:
  - projects (version-checked), milestones;
  - tasks with list/kanban, a move endpoint, and an assignee/manager rule;
  - timesheets with an idempotency key, a per user-day advisory lock and 24 h cap, no future dates, approvals by another user only;
  - links to the Sales Order and its invoices.
- **Frontend**: 26 pages, all create/edit as full pages.
  - Product variants: attributes, templates, template form, template detail with generator.
  - Retail: catalog (list/grid), price lists, price list form.
  - Restaurant: floor, orders, order workspace (reuses `PosPaymentDialog`), kitchen board, configuration, table form.
  - Garment: models, model form, matrix workspace (keyboard grid), production list/kanban, work order form/detail.
  - Projects: list, form, detail (list/kanban), task form, my tasks, timesheets, time entry form.
- **Smart Buttons**:
  - Product → variants.
  - Template → Retail stock and price, Garment.
  - Sales Order → production orders, matrix model.
  - Contact → projects.
  - POS order → restaurant order, kitchen tickets.
  - Restaurant order → POS order, tickets.
  - Work order → Sales Order, model.
  - Project → customer, Sales Order, invoices, tasks, timesheet.
- **Shared**: `KanbanBoard`, `useTabNavigation`, `useRelatedButtons`.

**Verified**
- `umkm.e2e.mjs`: 10 subtests, `node --test` pass 11 / fail 0, in three consecutive runs. Coverage:
  - attributes, templates and variants: uniqueness, generation limits, a concurrent generation race, existing simple products untouched;
  - price lists: precedence, ambiguity checks, POS pricing;
  - restaurant: concurrent table seating, duplicate and concurrent kitchen sends, ticket workflow, payment via POS (stock moved once, table released), pending transfer settlement;
  - garment: matrix validation and totals, idempotent and concurrent quotation creation, production lifecycle and double completion, no stock movement;
  - projects: CRUD and lost update, task kanban persistence, timesheet idempotency, 24 h cap, self-approval ban, employee RBAC;
  - company isolation, module dependencies (POS and Sales cannot be disabled under their dependents), price fallback when Retail is off, audit trail.
- **Regression** on the same API: pos 23/0, accounting 19/0, invoicing 20/0, inventory 20/0, contacts 19/0, modules 12/0, auth-rbac 12/0, products 21/0, crm 19/0, sales 19/0, purchase 13/0, modules-dependency 8/0.
- `pnpm typecheck` and `pnpm build` pass. avoid-ai-design: 0 P0/P1. The two P2 findings flag middle-dot metadata separators, the established convention of earlier pages.

**Fixed during verification**
- **Bank reconciliation candidates** (Phase 12): exact-amount matches are now ranked inside the SQL limit. Previously a busy bank account could push the exact match out of the candidate list.
- **Accounting test 12**: uses a run-unique amount; the shared test DB accumulates same-day bank lines.
- **UMKM suite**: removes its JKT01 fixtures (the contacts suite expects that company to start without contacts).

**Not verified**
- No browser tooling. Nothing was rendered or interacted with: drag-and-drop, the matrix keyboard grid, kitchen polling, the responsive layouts. See `docs/manual-testing-guide-phase-14.md`.

**Known limitations**
- Variant prices start from the template price. Per-variant prices, barcodes and archiving are edited on the product page.
- Price-list product pickers show the first 100 active products.
- Restaurant: no recipe/ingredient consumption, no split bills, no table transfer or merge. The menu is the product catalog. Stock moves only for GOODS menu items, through POS at payment.
- Garment: no material requirements, no finished-goods receipt from production, no per-colour prices.
- Projects: no calendar view, no invoicing from timesheets, no project-level cost/budget.

**Deferred (out of scope)**: MRP/BOM, recipe costing, delivery marketplaces, reservations, payroll, promotion engine, licensing/SaaS billing, AI agents, consolidation.
