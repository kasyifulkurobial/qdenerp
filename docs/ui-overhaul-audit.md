# UI/UX Overhaul — Audit (before changes)

Evidence: headless-Chrome screenshots of the running app (test database, admin session) at 1440×900, 820×1100 and 390×844, a DOM
probe for table alignment, `grep` over `apps/web/src`, and contrast ratios computed from the tokens. Antigravity conversation exports
are not in the repository; history comes from `docs/claude-handover-phase-1-to-9.md`, phase plans 7–15 and git.

## 1. Inventory

**Routes:** 141 route records in `router/index.ts` (126 view components) across Workspace/admin (home, apps, users, companies, license),
Contacts (5), Products incl. categories, UoM, templates, attributes (9), CRM (14), Sales (8), Purchase (11), Inventory (21),
Invoicing (14), Accounting (21), POS (14), Retail (5), Restaurant (8), Garment (7), Service Projects (9), Analytics (3), system health.
Modules really implemented: all of the above; Analytics is Enterprise-licensed.

**Shared components** (`components/`): `common/` ConfirmDialog, DataTable, EmptyState, KanbanBoard, LoadingState, PageHeader,
RecordSmartButtons, RecordStatusBar, ToneChip, ViewSwitcher; `fragments/` FilterToolbar, PaginationControl, SearchField;
`erp/` ErpStatusChip; `shell/` GlobalTopbar, ContextualNav, WorkspaceTabs, AppLauncher, CommandPalette. There is no
`elements/` folder and no AppButton/AppInput/AppSelect/FormField/StatusIndicator/DocumentPageLayout/FormPageLayout component:
pages use Vuetify controls directly. Page styles: `styles/tokens.css`, `styles/workspace-pages.css` (`wp-*`, Phases 10–15).

**Dead code:** `src/modules/{contacts,crm,purchase,sales}-demo/*` (Phase 2 mockups with invented data) are not referenced anywhere.

## 2. Findings

### Shell
- Three stacked navigation rows (breadcrumb "Module › View", module pill menu, workspace tabs) plus a 64px header: ~230px before
  content at 900px height; the app also sits inside an inset rounded frame with a shadow (12px margin lost on every side).
- Module title repeated: header says "ERP Workspace" on every module, breadcrumb repeats the module, page header repeats it again.
- **Bug:** module navigation (`/modules/navigation`) is fetched only when the App Launcher or Apps Catalog is opened. After a reload or
  deep link, modules without a hardcoded fallback (Accounting, Invoicing, POS, Phase 14 apps) show no menu and the breadcrumb falls
  back to the literal "Orders".
- Notification bell has no behaviour (no notification feature exists).
- Workspace tabs: chips 36px high, squeezed to 3–4 characters when many are open ("Se…", "Pes…"), overflow runs off-screen without
  scroll affordance, no tooltip for truncated titles, no overflow list, no close-others action, no arrow-key navigation.
- Tab titles containing record names/numbers are persisted in `localStorage` (not per user).
- App Launcher: 660px dialog of two-column cards, only 4 modules visible without scrolling, no grouping, no keyboard selection.

### Tables
- DataTable aligns per column (`align: 'right'|'center'`, 97 column definitions); bespoke tables in 31 files plus 10 Vuetify tables
  add ~100 more `text-align`/`text-right`/`text-center` overrides. UoM: headers centred over left-aligned cells (visible drift).
- DataTable: rows and sortable headers not keyboard reachable; 12px vertical padding (45–57px rows) is sparse for ERP lists.

### Typography, colour, controls
- Contrast failures (WCAG AA 4.5:1): white on Primary Sage buttons 2.70; muted text `#819187` 3.32; status texts on their tints
  2.99–3.71 (warning 3.00, error 3.59, success 3.71, info 3.49); sage link text `#608D71` 3.79; CRM stage names near-invisible.
- Vuetify default button letter-spacing (0.089em) on every button; 56px default field height in forms.
- Page titles vary 18–22px with different weights; several pages add all-caps labels (Sales order detail "NAMA PELANGGAN"),
  monospace used for e-mails/phones (Contact detail).
- Badges clipped (CRM priority "MEDIU", "HIGI"); colourful role badges on UoM.

### Pages
- Workspace home: **fabricated figures** ("3 Modul — Sales, Inventory, CRM", "128 Pesanan", "450 SKU Produk", "35 Peluang") while
  eight modules are installed; large welcome banner; four identical module cards; "Modular Monolith Kontrak v1" jargon.
- Apps Catalog: large two-column cards with generous padding; spinner instead of skeleton; edition pill separated from filters.
- Contact detail: filler card "Pedoman Relasi Bisnis" describing "modul mendatang"; Smart Buttons show "—" while counts load.
- Sales/Purchase/Invoice detail: three to five bordered boxes per page, totals right-aligned in a separate box, uppercase labels.
- CRM pipeline: dashed drop placeholder, title in sage text, stage header text unreadable.
- Lists from Phases 5–9 (Contacts, Products, Sales, Purchase, CRM) use their own headers, letter-spaced buttons and pill filters
  that differ from the Phase 10–15 `PageHeader`/`wp-*` lists.

### Accessibility
- Global `:focus-visible` exists; clickable table rows and kanban cards rely on mouse; status chips are colour + text (acceptable),
  some icon-only row actions have no accessible name (Contacts edit/archive).

## 3. Screens that need their own layout (not the list template)
POS register (focus layout, cashier speed), restaurant floor and kitchen board (live grids), CRM pipeline and project tasks (kanban),
garment size matrix (keyboard grid), accounting reports and ledger (dense statements), document detail pages (status bar + lines +
totals), Apps Catalog (catalog), workspace home (work entry, not a dashboard).

## 4. Planned component changes
Shell: one contextual topbar row (launcher, module name, module menu with overflow, company, search, account) + one tab strip;
navigation loaded at startup. Tabs: compact strip with scroll buttons, overflow list, truncation tooltips, keyboard support,
close-others, per-user session storage without record titles. Launcher: grouped compact list with search and arrow keys.
Tokens: accessible text/status/action colours, type scale, table and control metrics in `tokens.css`; Vuetify defaults (button
letter-spacing, field density). Tables: one global left-alignment and metric standard (DataTable + `wp-table` + Vuetify tables),
DataTable keyboard rows and sort buttons, page sizes 10/20/50. PageHeader, FilterToolbar, RecordSmartButtons, RecordStatusBar,
ToneChip/ErpStatusChip aligned to the tokens. Pages: home (real data only), Apps Catalog, Contacts, Products/UoM, CRM pipeline,
document details; remove dead demo code.

## 5. Results (after Waves 1–8)

Verified with `tools/ui-qa/shot.mjs` (headless Chrome, test database) unless marked otherwise.

| Area | Before | After |
|---|---|---|
| Shell height before content | ~230px (3 nav rows + inset frame) | 86px (48px topbar + 38px tabs), full-bleed |
| Module menu after reload | missing for Accounting, Invoicing, POS, Phase 14 apps | loaded at startup; overflow "Lainnya"; current page in the menu on narrow screens |
| Table alignment probe | UoM drift 23–111px, Sales lines 9–45px, non-left cells on every sampled page | 0 non-left cells and 0 drift on 30+ routes at 1440/1280/820/390 |
| Horizontal overflow | not measured | 0 on all sampled routes after fixing the form header (was 94px at 390px) |
| Truncated tab tooltip | none | full title on hover and keyboard focus (verified with real pointer/keyboard input), only when truncated, re-measured on rename/resize; overflow list with full titles |
| Tab keyboard | Enter only | ←/→/Home/End/Enter/Delete, roving focus |
| Closing a tab with unsaved edits | edits lost (no guard on Contacts/Products/CRM/Purchase forms; strip closed before navigating) | confirmation shown, tab kept on cancel, tab closed after confirming discard (verified) |
| Tab storage | titles incl. record names in localStorage, not per user, not cleared on logout (wrong key) | per-user sessionStorage, record titles not stored, cleared on logout |
| Contrast | buttons 2.70, muted 3.32, status 3.0–3.7 | all text tokens ≥ 4.5:1 (computed) |
| Workspace home | fabricated figures | installed apps and real menus, permitted create actions, live status |
| Status chips | English uppercase codes, ad-hoc colours | `ErpStatusChip` / `ToneChip`, Indonesian labels, token colours |
| Form modals for primary records | CRM overview created leads/opportunities in modals; 4 dead modal forms | full-page forms only; dead modals removed |
| Scanner (avoid-ai-design) | — | 0 P0, 0 P1; 2 P2 (middle-dot metadata in two Phase 14 pages, existing convention) |

Follow-up pass (second round):
- Product detail and CRM record detail: one surface per column, sections divided by rules, label/value read left to right, no
  grey boxes inside boxes, raw codes ("OPPORTUNITY") and English "Edit" labels replaced.
- Vendor price list: create/edit moved from a modal to a full-page form (`/purchase/pricelists/new`, `/:id/edit`) with the
  unsaved-changes guard. Functional test found and fixed a pre-existing bug: editing sent `vendorId`/`productId`, which the update
  API rejects (400), so price edits had never saved; the form now sends only the editable terms (verified: edit, save, list updated, reverted).
- `features/**/components` (line editors, journal panel) were outside the first codemods: numeric cells there were still right-
  aligned (Invoice, Inventory operation, Payment pages drifted up to 51px). Fixed at source together with page-scoped `.num`,
  `.wp-num`, numeric inputs, financial-statement indents and the retail price-list editor padding. Probe: 0 non-left cells and
  0 drift on all 55 routes checked, 0 overflow at 390–1440px.
- Middle-dot separators replaced by commas in 38 files; content area background unified to Ivory; CRM pages' inline
  full-viewport backgrounds removed; avoid-ai-design scanner: 0 findings (P0/P1/P2) across components, layouts, views, features.

Third pass:
- CRM activities: create/edit moved from a modal to a full page (`/crm/activities/new`, `/:id/edit`) with a server-side
  lead/opportunity picker and the unsaved-changes guard. Pre-existing bug fixed: "new activity" from the activity list sent an
  empty `crmRecordId` (the API requires it), so it always failed. Verified: create from the list (search, pick, save, listed),
  create from an opportunity (record preset), test record removed afterwards. No form modals for records remain.
- Module menus, router tab titles and the fallback menu in Indonesian (61 manifest labels, 47 tab titles); English page titles in
  CRM and Analytics translated; English "Edit" buttons renamed. Module (app) names such as "Accounting" stay as product names.
  `modules`, `crm` and `auth-rbac` e2e suites pass against the rebuilt API (12/19/12, 0 failures).

Fourth pass (full route sweep):
- The ~68 routes not inspected before (admin, product categories/templates/attributes, sales customers/reports/edit, CRM lead
  forms/reporting/stages/activities, purchase overview/RFQs/vendors/comparison, all inventory operation lists and warehouse/location
  forms, invoicing and accounting lists/forms/reports/configuration, POS, retail, restaurant, garment, service projects, analytics,
  license, login) were screenshotted and probed at 1440 and 390px. Together with the earlier passes every routed page has now been
  checked. Probe: 0 non-left cells and 0 header/body drift on all of them.
- Pre-existing bug fixed: the RFQ list (`/purchase/rfqs`) sent `status=DRAFT,RFQ_SENT`, which the API rejects with 500, so the
  list never loaded; it now uses the API's `isRfq=true` filter.
- Pre-existing bug fixed: the sales order edit form showed the customer and line products as raw IDs when they were outside the
  first 100 loaded contacts/products; the order's own customer and the line snapshots are now added to the options.
- CRM Reporting had no tab metadata, so the topbar fell back to "Nusa ERP" and its module menu; it now opens as a CRM tab.
- 390px overflow fixed at the source: `FilterToolbar` wraps (the status filter was squeezed into a narrow column beside the search
  on every list using it), full-page form action rows wrap, and the RFQ list uses the shared `PageHeader`.
- Remaining English "Edit …" titles in tabs and form headers renamed "Ubah …".

Fifth pass (structural rebuild of the Phase 5–9 pages):
- Rebuilt on `PageHeader` + `FilterToolbar`/`SearchField` + `DataTable` (lists), one `wp-card` with sections (forms, details) and
  `wp-facts` (overviews, real figures only): Contacts (list, form, detail), Products (list, form, detail, categories, UoM), CRM
  (overview/reporting, leads, opportunities, activities, stages, record form and detail; pipeline stays a kanban), Sales
  (overview, quotations, orders, reports, form, lines, detail), Purchase (overview, list, form, lines, detail, price comparison),
  Admin users and companies, system status.
- Last record form modals moved to full pages with the unsaved-changes guard: `/admin/users/new`, `/admin/companies/new`,
  `/products/categories/new|:id/edit`, `/products/uom/new|:id/edit`, `/crm/stages/new|:id/edit`; `PipelineStageModal` deleted.
  Remaining dialogs are confirmations or single actions (archive, cancel, convert lead, lost reason, register payment, POS payment).
- Pre-existing bugs fixed on the way: contact form sent type `INDIVIDUAL` (the API accepts `PERSON`/`COMPANY`), so individual
  contacts could not be created; parent-company options never loaded; CRM detail tab rename used a wrong tab id; Purchase list
  view switcher prop was misspelled.
- Shared fixes: `sr-only` labels inside line-editor tables escaped their scroll container and widened the page at 390px
  (`wp-table-scroll`, invoice and stock line editors now positioned); `FilterToolbar` wraps only below 720px; form grid row gap
  12px so hints no longer touch the next label; `ViewSwitcher` and `KanbanBoard` tokens only.
- Verified: 45 rebuilt routes at 1440 and 390px plus 10 at 1280/820, probe 0 non-left/0 drift/0 overflow, screenshots inspected;
  56 Phase 10–15 routes re-probed after the shared changes; new forms tested in the browser (category, UoM, stage, user created;
  company validation; individual contact created as `PERSON`), test records removed or deactivated afterwards.

Intentionally unchanged: POS register inputs and the garment size matrix keep their own alignment (operational grids, not tables).
