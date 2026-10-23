# Nusa ERP — Claude Code Handover Report (Phases 1–9)

Prepared at the start of Phase 10 (2026-10-20), when development moved from Google Antigravity to Claude Code.
Everything below comes from evidence that could actually be read. Where a historical claim conflicts with the code, the code wins.

---

## 1. Historical sources that were accessible

| Source | Location | What it contributed |
|---|---|---|
| Git history (8 commits, `ecae431` → `a80f17b`) | repository | Phase boundaries: Phase 1 foundation, Phase 2 shell, Phase 3 core, then two large commits covering Phases 4–9 |
| `AGENTS.md`, `DESIGN.md`, `Run.md` | repository root | Product rules, Sage & Ivory tokens, run/test commands |
| `.agents/rules/*.md` (5 files) | repository | Architecture, code quality, module, security, UI rules |
| `.agents/skills/*/SKILL.md` (7 skills) | repository | See §8 |
| `docs/*.md` (9 files) | repository | Architecture overview, manifest contract, tenant isolation, UI system, Phase 7/8/9 plans, manual test guide 1–8 |
| Antigravity planning artifacts | `~/.gemini/antigravity-ide/brain/d0525df6-…/` | `phase1_plan.md`, `phase1_summary.md`, `phase2_summary.md`, `phase_9_completion_report.md`, screenshots |
| Antigravity conversation transcript (plain JSONL) | `…/d0525df6-…/.system_generated/logs/transcript.jsonl` and `transcript_full.jsonl` | All 30 user prompts for Phases 1–9 (including the full Phase 6.5 standard) and the agent's replies, 2026-10-18 → 2026-10-20 |
| Current source code, Prisma schema, e2e tests | `apps/`, `packages/` | Primary truth |

## 2. Historical sources that were not available

- **Binary Antigravity conversation stores** (`~/.gemini/antigravity*/conversations/*.pb`, `agyhub_summaries_proto.pb`). These are protobuf files and were not decoded. The JSONL transcript already covered the same project conversation.
- **Other Antigravity brain folders** in `~/.gemini/antigravity/brain/` (Feb–Jun 2026). None of them mention Nusa ERP, so they belong to unrelated work.
- **Prisma migration history**: none exists. The schema is applied with `prisma db push` (`pnpm db:push`), so there is no versioned migration trail.
- **`CLAUDE.md` / project `GEMINI.md`**: neither existed. `~/.gemini/GEMINI.md` exists but is empty.

## 3. Architecture summary (verified in code)

- **Monorepo**: PNPM workspace with `apps/api` (NestJS 10 + Prisma 5), `apps/web` (Vue 3.5 + Vuetify 3 + Pinia), and `packages/core-manifest` (shared TS contracts, built with `tsc -b`).
- **Modular monolith**: business modules live in `apps/api/src/modules/<module>` with controller/service/repository/DTO files. Core lives in `apps/api/src/core` (auth, users, companies, roles, audit, modules registry, bootstrap, prisma).
- **Module registry**: static manifests in `apps/api/src/core/modules/manifests/*.manifest.ts`, validated at boot by `DependencyResolver` (duplicates, cycles). Installation state is stored per tenant in `core_module_installations`. Navigation is filtered by installed modules and permissions (`GET /modules/navigation`).
- **Database**: PostgreSQL (local 18.6 on this machine; Docker Compose specifies 16). Every business table carries `tenantId` and `companyId`. Table prefixes are `core_*` and `mod_*`. Column names are the camelCase Prisma field names (no `@map` on fields).
- **Document numbering**: `core_document_sequences` row upsert-increment per `(companyId, type, year)` inside the creating transaction.

## 4. Implemented module inventory

| Module | Backend | Frontend | Notes |
|---|---|---|---|
| Core (auth, users, companies, roles, audit) | ✔ | ✔ | Session cookie `nusa_session`, SHA-256 token hash lookup |
| Module registry | ✔ install/disable/enable with dependency plan | ✔ Apps Catalog | Reverse-dependency protection on disable |
| Contacts | ✔ CRUD, archive, hierarchy | ✔ list/detail/full-page form | `assertModuleActive` in service |
| Products / Categories / UoM | ✔ incl. UoM conversion endpoint | ✔ | `ProductType` = GOODS / SERVICE |
| CRM | ✔ leads, opportunities, stages, activities, kanban | ✔ | Optimistic locking (`version`) |
| Sales | ✔ quotations → orders, PDF | ✔ list/detail/form | Optimistic locking on confirm; audit events |
| Purchase | ✔ RFQ → PO, vendor price lists, alternatives, comparison, PDF | ✔ | See §11 gaps |
| Inventory | **Placeholder only**: a manifest with 2 permissions and nav ids `inv-*`; the frontend page (`modules/inventory-demo`) showed hardcoded numbers | — | Phase 10 scope |
| Analytics | Manifest only (enterprise) | Demo page | Not in scope |

## 5. Frontend conventions (verified)

- Pages live in `apps/web/src/views/<module>/`. Feature HTTP services live in `features/<module>/api/<module>.service.ts` and always call `apiClient` (`src/lib/api-client.ts`, `credentials: 'include'`, normalized `ApiError`).
- Server state is held in Pinia stores (`stores/purchase.ts`, `stores/sales.ts`, …). Phase 6.5 recommended TanStack Vue Query and VeeValidate + Zod, but **neither was adopted** (neither is in `package.json`).
- Workspace tabs: `useWorkspaceStore().openTab({ moduleId, viewId, recordId, title, icon, path })`. `router.afterEach` contains a long `if/else` chain that opens a tab per route name.
- Contextual navigation only matches manifest nav items whose `id` starts with `${moduleId}-`.
- Full-page create/edit forms exist for Contacts, Products, CRM and Purchase. Unsaved-change protection is an `isDirty` flag plus a `ConfirmDialog` on discard.
- UI copy is Indonesian, module nav labels are mostly English, and tokens live in `src/styles/tokens.css`.

## 6. Backend conventions (verified)

- Controllers: `@UseGuards(AuthGuard, PermissionsGuard)` plus `@RequirePermissions(...)`. Company is taken from `user.activeCompanyId`. `system-admin` bypasses permission checks.
- Services: business rules, `assertModuleActive(tenantId)` (Contacts, Products, CRM, Sales), audit via `AuditService.log` (best-effort, never throws), Decimal math via `Prisma.Decimal`.
- Repositories: Prisma queries, pagination, DTO mapping (`Decimal.toFixed`).
- Global: `ValidationPipe({ whitelist, forbidNonWhitelisted, transform })`, `HttpExceptionFilter`, correlation-id and logging interceptors, Helmet, CORS allowlist, `trust proxy`, Throttler (300 req/min).

## 7. Security boundaries

- Tenant comes from the session user. Company is the session's active company, validated against active memberships in `AuthGuard`, and is never accepted from the client.
- Permissions are resolved per active-company membership roles.
- Module activation is checked in services (not a guard). **Purchase has no module-activation check** (§11).

## 8. UI skills in `.agents/skills`

| Skill | Relevance to ERP UI |
|---|---|
| `nusa-feature-implementation` | **Primary.** Manifest → backend → views → `pnpm typecheck` / `pnpm build` |
| `nusa-repo-context` | Orientation. Some file links are stale (e.g. `components/ContextualTopbar.vue` is now `components/shell/GlobalTopbar.vue`) |
| `nusa-verification` | typecheck, lint, build, health endpoints |
| `impeccable` | Applicable in **Operate** mode (`reference/operate.md`, `reference/craft-floor.md`). Its launcher binary (`scripts/`) is **missing**, so project context is read directly |
| `avoid-ai-design` | Applicable as the `inside-design-system` profile (surgical, respect tokens). `scripts/detect.mjs` is available |
| `hallmark`, `design-taste-frontend` | Landing-page / marketing skills. `design-taste-frontend` explicitly says "Not for dashboards or app screens", so neither applies to ERP screens |

## 9. Reusable components

`components/common`: `DataTable`, `ConfirmDialog`, `EmptyState`, `LoadingState`, `RecordSmartButtons` (filters by `module` installed and `permission`), `RecordStatusBar`, `ViewSwitcher` (prop `availableViews`).
`components/fragments`: `SearchField`, `FilterToolbar`, `PaginationControl`. `components/erp/ErpStatusChip`. `composables/useDebounce`, `usePagination`.

## 10. Database relationships relevant to Inventory

- `Product` (company-scoped) → `baseUom` (tenant-scoped `Uom` → `UomCategory`; `conversionFactor` is relative to the category's base unit) and optional `purchaseUom`. `productType` GOODS/SERVICE.
- `SalesOrder` 1–n `SalesOrderLine` (`productId?`, `quantity Decimal(15,4)`, `uomId`). Status DRAFT/SENT/CONFIRMED/CANCELLED. Lines are frozen once the order is confirmed (only DRAFT/SENT can be edited).
- `PurchaseOrder` 1–n `PurchaseOrderLine`, same shape. Status DRAFT/RFQ_SENT/CONFIRMED/CANCELLED. Only DRAFT/RFQ_SENT can be edited; editing replaces all lines.
- Modules already reference each other through FKs (e.g. `SalesOrder → Contact`, `SalesOrderLine → Product`). "No cross-module joins" is applied in practice as "do not mutate another module's tables".

## 11. Missing or incomplete features (found in code)

1. **`user.userId` is undefined everywhere.** `AuthGuard` sets `request.user.id`, but every controller passes `user.userId` (typed `TenantContext`). As a result, `createdById` / `updatedById` / audit `userId` have been stored as `NULL` in Contacts, Products, CRM, Sales, Purchase and module install logs. *Fixed in Phase 10 by also exposing `userId` from `AuthGuard` (one line, no contract change).*
2. **Purchase has no module-activation check and no audit logging**, despite the Phase 9 report claiming "Comprehensive Audit Logging for every transition". `confirmOrder` has no optimistic-version check.
3. The Purchase list frontend sends `status=DRAFT,RFQ_SENT` and `sortBy`. The backend passes the comma string straight to a Prisma enum filter (which fails) and ignores `sortBy`. The RFQ filter preset is therefore unreliable.
4. Smart Buttons are partly fake: the Purchase "Alternatif RFQ" count is hardcoded to `2`, the Receipts/Bills buttons are disabled placeholders, and the Product detail buttons have no counts and open unfiltered lists. Sales Order detail has no Smart Buttons.
5. The Phase 9 completion report does **not match the code**: it lists permission codes `purchase.order.*` (the code uses `purchase.read` etc.), schema fields `taxRate`/`originRfqId` (absent), and guards `JwtAuthGuard`/`RolesGuard` (absent). Treat the Antigravity reports as intent, not fact.
6. `RecordStatusBar` reads `steps.length` in its template, which breaks if callers use the `stages` alias. `PurchaseOrdersListView` passes `available-modes` (an unknown prop) to `ViewSwitcher`, so it silently falls back to the defaults.
7. No Prisma migrations exist (only `db push`).
8. E2E tests (`apps/api/test/*.e2e.mjs`) run against the **running dev server and the dev database** (`nusa_erp`) and create/delete records there. There is no isolated test database setup.
9. TanStack Query, VeeValidate/Zod and the `elements/` + `layouts/` component tiers from Phase 6.5 were not implemented.

## 12. Risks affecting Inventory development

| Risk | Mitigation in Phase 10 |
|---|---|
| Sales/Purchase must work without Inventory, but Inventory must react to their confirmations | Small in-process `DomainEventsService` in core. Sales/Purchase emit `*.order.confirmed` / `*.order.cancelled`, and Inventory subscribes when it is installed. No compile-time dependency from Sales/Purchase on Inventory |
| No migration history; `db push` on a populated dev DB | Inventory only **adds** tables, enums and nullable relations. Verified on an isolated `nusa_erp_test` database first |
| Concurrency (double posting, overselling) | Row locks (`FOR UPDATE`) on the operation and source order, `pg_advisory_xact_lock` per (company, product), a unique movement per operation line, and server-side recomputation of every quantity |
| Null user attribution (§11.1) | Fixed in `AuthGuard` |
| Tests touching the dev DB | Inventory e2e tests run against a separately started API pointed at `nusa_erp_test` |
| Inaccurate historical reports | All claims here were re-verified in code |
