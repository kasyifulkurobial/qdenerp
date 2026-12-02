# Nusa ERP — Claude Code Instructions

Read `AGENTS.md` first; it is the product and architecture contract. This file only adds Claude Code working practice.

## Before implementing
- Read the docs relevant to the task: `docs/architecture-overview.md`, `docs/module-manifest-contract.md`, `docs/tenant-isolation.md`, `docs/ui-ux-design-system.md`, `DESIGN.md`, and the latest phase plan/handover (`docs/claude-handover-phase-1-to-9.md`, `docs/phase-10-inventory-plan.md`, `docs/phase-11-invoicing-plan.md`, `docs/phase-12-accounting-plan.md`, `docs/phase-13-pos-plan.md`, `docs/phase-14-umkm-applications-plan.md`).
- Follow `.agents/rules/*.md` (architecture, code quality, module development, security/multi-tenancy, UI/UX, odoo-19-parity).
- Follow `.agents/skills/odoo-19-parity`: every module's navigation menus, views, filters, and business workflows must strictly mirror local Odoo 19 (`E:\Document\Project\Odoo\Odoo 19\odoo\addons\<module>`). Never duplicate in-page table filters into top-level navigation bars. Cross-module references (e.g. Sales Customers, Purchase Vendors) must remain in the contextual module (`/sales/customers`).
- **Before any frontend work**, read the applicable `.agents/skills`:
  - `nusa-feature-implementation`, `nusa-repo-context`, `nusa-verification` (project workflow)
  - `impeccable` (Operate mode: `reference/operate.md`, `reference/craft-floor.md`; its launcher script is missing, so read context files directly)
  - `avoid-ai-design` (use the `inside-design-system` profile; `node .agents/skills/avoid-ai-design/scripts/detect.mjs <files>`)
  - `hallmark` and `design-taste-frontend` target landing pages, not ERP screens.
  - **`.claude/skills/nusa-erp-design-quality`** is the project gate for all UI work: it points to the standard
    (`docs/ui-overhaul-design-system.md`) and requires screenshot verification with `tools/ui-qa/shot.mjs`.
    `.claude/skills/anti-ai-slop` is a pinned third-party reference used through it. Do not add other competing design-system skills.

## Working rules
- Reuse existing architecture: controller → service → repository on the API; page → composable/store → `features/<module>/api` service → `apiClient` on the web.
- Preserve module manifest contracts, tenant/company isolation (company always from the session, never from the client), RBAC and audit logging.
- Reuse `components/common` and `components/fragments` (DataTable, SearchField, FilterToolbar, ViewSwitcher, RecordSmartButtons, RecordStatusBar, ConfirmDialog…). Primary create/edit forms are full pages in workspace tabs; modals are for confirmations only.
- KISS, DRY, YAGNI. Do not modify unrelated business modules. No microservices, no new state/data libraries without a justified need.
- Financial changes must go through `LedgerService` (balanced, insert-only entries; corrections by reversal). Never edit journal entries or `Invoice.amountPaid` outside the allocation code paths.
- Cross-module checks inside a posting transaction go through `core/events/PostingHooksService` (e.g. Accounting's `vendor-bill.before-post`); post-commit notifications through `DomainEventsService`. Never import a dependent module from its dependency.
- Raw SQL: Prisma stores `DateTime` as UTC in `timestamp` columns and the DB session timezone is not UTC. Bind Date parameters with `utcTimestamp()` (`common/sql/utc-timestamp.ts`), never as a bare `${date}`.
- Other modules move stock only through `StockOperationsService.postImmediate(tx, …)` (exported by InventoryModule) and money only through `LedgerService.post(tx, …)`, both inside the caller's transaction.
- Shared UI building blocks promoted on reuse: `components/common/PageHeader.vue`, `components/common/ToneChip.vue`, `composables/useRequest.ts`, `styles/workspace-pages.css` (`wp-*` page classes, imported once in `main.ts`). `SearchField` emits `submit` on Enter and exposes `focus()` (barcode scanners).
- `meta.layout: 'focus'` renders a route without the ERP shell (POS register); such a screen must provide its own way back.
- Product variants are ordinary `Product` rows linked to a `ProductTemplate` (`templateId`, unique `variantKey`); never add a separate variant stock or sales path.
- Selling modules get prices only through `core/events/PriceResolverService` (Retail registers the resolver); a module never imports the module that depends on it.
- New optional modules use `ModuleActiveGuard(moduleId, label)` / `moduleActor()` from `core/modules/module-active.guard.ts` and `assertCompanyUser` from `core/modules/company-users.ts`.
- Phase 14 apps (retail, restaurant, garment, service-projects) are not installed by bootstrap; `umkm.e2e.mjs` installs them for its run and disables them afterwards.
- More shared building blocks: `components/common/KanbanBoard.vue` (drag-and-drop plus a slot for a non-drag control), `composables/useTabNavigation.ts`, `composables/useRelatedButtons.ts` (cross-module Smart Buttons).
- UI overhaul conventions (`docs/ui-overhaul-design-system.md`): tokens in `styles/tokens.css` (`--erp-action` for filled buttons, `--erp-link` for links; palette from Qdencraft: Charcoal #1F2926, Sage #8FAF9D, Soft Sage #C6D8CB, Off-White #F5F7F3; brand Sage is not text), Vuetify theme `primary` = action sage; every table is left-aligned by a global rule (never add `align`/`text-right` to tables); document status via `components/erp/ErpStatusChip.vue` or `ToneChip`; forms with unsaved state use `composables/useLeaveGuard.ts`; truncation tooltips via `composables/useTruncation.ts`; verify UI with `tools/ui-qa/shot.mjs` (probes `tables`, `overflow`, `tabs`).
- PPN reporting and POS (Phase 17.2b–c): turnover/revenue figures exclude PPN. POS cash rounding (`PosRegister.cashRoundingStep`, `cashRoundingOf`) applies only to all-cash payments and posts to the `CASH_ROUNDING` account (4910).
- Navigation (docs/ui-overhaul-design-system.md, Shell / Workspace tabs): menus, launcher, Ctrl+K and URLs open tabs (`workspace.openTab(…, { root: true })`); everything opened from inside a page drills inside the active tab (`openTab` default), keeps the tab's app in the topbar and adds a breadcrumb (`PageHeader` renders it). Forms leave with `useTabBack()`, view modes switch with `useViewModeSwitch()`. Record pages use `components/common/RecordHeader.vue` (actions with one `primary`, `danger` in More, stage bar). Smart buttons appear only when their count is known and > 0; one document opens its form, several the filtered list.
- UI language is English (web and API messages; glossary `docs/ui-language-glossary.md`); printed documents (PDF, receipts) stay Indonesian.
- Licensing (Phase 15, `core/licensing`): `EntitlementsService` is the only authority for edition, module/feature entitlement and usage limits; it reads the verified signed license only. Never read `Tenant.edition` (deprecated) or add env/flag overrides. Enterprise modules use `ModuleActiveGuard` (entitlement-aware) plus `assertModuleEntitlement`/`assertFeatureEntitlement` inside their services; capacity-increasing writes call `assertWithinUsageLimit(tx, …)` in the same transaction. Feature keys and licensable modules are typed constants in `core-manifest/src/licensing.ts`.
- The license issuer (`tools/license-issuer`, `pnpm license …`) is vendor tooling: never import it from apps, never commit private keys (`*.pem` is git-ignored), tests generate ephemeral keys. Production public keys are added only to `trusted-keys.ts`.
- Indonesian tax identity (Phase 17, `docs/phase-17-indonesian-tax-plan.md`): NPWP/NIK/NITKU rules live once in
  `core-manifest/src/tax-identity.ts` (`validateTaxIdentity`), used by API and web. Document headers come only from
  `core/companies/CompanyProfileService.documentHeader()` (import `CompaniesModule`); never hard-code or invent company data on
  documents. Documents snapshot the partner tax identity (invoices freeze it at posting).
- PPN (Phase 17.2): line and document amounts come only from `computeTaxedLine`/`sumLineAmounts`
  (`core-manifest/src/tax-calc.ts`, also used by web previews). Tax codes live in `core/taxes` (`TaxesService.resolveForLines`
  enforces PKP, scope and active state); lines store a tax snapshot, documents `taxTotal`; untaxed = totalAmount minus the
  tax when the price includes it (`lineUntaxed`). Tax postings use account roles `VAT_OUTPUT` (2310) / `VAT_INPUT` (1410).
- e-Faktur (Phase 17.3, `modules/invoicing/efaktur.service.ts`, `coretax-xml.ts`): Nusa only builds the Coretax import XML (no DJP API); values come from the stored line snapshots, never recomputed. Reference codes (transaction codes 01–04, `UM.xxxx` units) live in `core-manifest/src/coretax.ts`; NSFP and export metadata never touch the ledger.
- Binary uploads: `apiClient.putBinary(...)`; the API parses `image/png|jpeg` bodies as a Buffer (main.ts) and checks size
  and file signature in the service. After changing `core-manifest`, restart Vite with `--force` (pre-bundled copy).
- Never claim functionality is complete unless it was verified. Report failures with their output.

## Commands
```bash
pnpm install && pnpm build:manifest   # shared contracts must be built before api/web typecheck
pnpm db:push && pnpm db:generate      # schema is managed with prisma db push (no migrations)
pnpm dev:api                          # http://localhost:4000/api/v1 (BootstrapService seeds dev data)
pnpm dev:web                          # http://localhost:3000
pnpm typecheck && pnpm build
node --test apps/api/test/<suite>.e2e.mjs   # e2e suites hit a running API (API_URL env, default :4000)
```
Run e2e suites against an isolated database (see `docs/phase-10-inventory-plan.md` §9). Never reset the populated dev database `nusa_erp`. The test database may be reset (`prisma db push --force-reset` on `nusa_erp_test` only) and rebuilt with `apps/api/test/_baseline.mjs` when it has collected too many leftovers.
Dev logins: `admin@nusa.erp / Admin123!` (system-admin, HQ + JKT01), `staff@nusa.erp / Staff123!` (employee, JKT01 only).
