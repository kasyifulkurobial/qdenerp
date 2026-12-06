# Nusa ERP — Design System (UI overhaul standard)

Direction: **Business Desktop** — a calm, dense, precise work surface. Azure & Navy identity (one action colour for every module, like Odoo), one sans family, borders instead of
shadows, colour reserved for state and action. Source of truth: `apps/web/src/styles/tokens.css` (CSS variables) and
`apps/web/src/plugins/vuetify.ts` (Vuetify theme and component defaults). Page classes: `styles/workspace-pages.css` (`wp-*`).
Project skill: `.claude/skills/nusa-erp-design-quality/SKILL.md`.

## Colour

Palette: Azure `#1664C0` is the only action colour; neutrals are cool slate on a white surface; Navy `#0E1B33` is the ink. Every module
uses the same colours (no per-module hues). Info status is neutral slate so it never competes with the action colour.

| Token | Value | Use |
|---|---|---|
| `--erp-primary` / `--erp-action` | `#1664C0` Azure | brand mark, filled primary buttons (white text 5.8:1), active indicators, Vuetify `primary` |
| `--erp-action-hover` | `#0F4F9C` | hover and pressed states |
| `--erp-link` | `#1664C0` | links and text buttons (5.8:1 on white, 5.4:1 on the canvas) |
| `--erp-focus-ring` | `#3D8BE0` | focus outlines (3.5:1) |
| `--erp-primary-soft` | `#E4EEFA` Azure tint | selected rows/tabs, active menu item background |
| `--erp-background` | `#F5F7FB` cool canvas | app background |
| `--erp-surface` / `-raised` | `#FFFFFF` / `#EEF2F8` | content surfaces / toolbars and table headers |
| `--erp-border` / `-strong` / divider | `#DDE3EE` / `#BFC9DA` / `#E8EDF5` | borders and row dividers |
| `--erp-text-primary` | `#0E1B33` Navy | body text, titles (≥14:1) |
| `--erp-text-secondary` | `#3D4B66` | labels, secondary text (7.6:1) |
| `--erp-text-muted` | `#5B6985` | metadata, placeholders (5.2:1 on the canvas) |
| `--erp-status-{success,warning,error,info}` | `#1B7048`, `#8A5A00`, `#B3261E`, `#475569` | status text/icons on their `-bg` tints (≥ 4.5:1) |

Status is never colour alone: chips carry a text label (and, in status bars, a step icon). Use secondary text, not muted, on tinted backgrounds.

## Typography (Inter, existing stack)

| Role | Size / weight |
|---|---|
| Page title | 22px / 600, letter-spacing −0.01em |
| Section heading | 15px / 600 |
| Body, form values | 14px / 400 |
| Table cells | 13px / 400, header 12px / 600 secondary colour |
| Field labels | 13px / 500 |
| Metadata, hints | 12px / 400 |

Sentence case everywhere; no tracked uppercase labels; numbers use `font-variant-numeric: tabular-nums` (`.wp-num`). Monospace only
for codes users copy (deployment id, license text), never for e-mail, phone or names.

## Space, radius, elevation

Spacing steps 4 · 8 · 12 · 16 · 20 · 24 · 32. Page padding `--erp-page-pad` 20px (12px below 600px). Radius: 4 (chips, inputs
inner), 6 (buttons, inputs), 8 (surfaces). Surfaces are separated by a 1px border **or** whitespace, not both plus shadow; shadows
only on overlays (menus, dialogs, popovers). Do not nest bordered boxes.

## Controls

Buttons 36px (default), 30px (`size="small"`), letter-spacing 0, sentence case, icon optional. One filled primary action per
header; secondary actions outlined/tonal; destructive actions text-red and always confirmed. Fields: outlined, `comfortable`
density (48px) in forms, `compact` (40px) in toolbars. Required fields marked with `*` in the label; errors under the field.

## Tables (strict)

- **All header and body text is left-aligned, in every table**, including numbers and money (enforced globally in `tokens.css`).
- One `<table>` per grid (header and body share columns). Header 36px, rows ≥ 40px, cell padding 8px 12px, 13px text.
- Header background raised surface, 1px row dividers, hover tint on clickable rows, rows focusable with Enter to open.
- Sortable headers are buttons with an arrow indicator; page sizes 10 / 20 / 50; result count beside pagination.
- Long text truncates with ellipsis inside a column with a set width; document numbers never truncate.
- Row actions: at most two visible (icon + tooltip + `aria-label`); more go into a `mdi-dots-vertical` menu.

## Layout

- **List page:** `PageHeader` (title, one-line purpose, primary action) → toolbar (filters, search, view switcher) → DataTable.
- **Document / record page:** `components/common/RecordHeader.vue` → main facts (definition grid, no box per section) →
  lines table → totals aligned under the amount column → audit metadata. RecordHeader rows:
  1. breadcrumb (when the tab drilled here) above the title; title + status chip; Smart Buttons on the right;
  2. control bar: action buttons on the left (the next workflow step is the one filled `primary` button, at most two),
     stage bar on the right (clickable when the record can move, e.g. CRM stages). Destructive and rare actions go to
     "More" (`danger` / `secondary`). Below 960px only primary actions stay visible and the stage bar becomes one
     current-stage control (a menu when stages are clickable).
- **Form page:** full page in a workspace tab, grouped fields in a two-column grid on desktop, Save/Discard in the header.
- **Operational screens** (POS, kitchen, floor, kanban, size matrix) use their own layouts; do not force the list template.

## Shell

Row 1 — contextual topbar (48px): launcher button (brand mark), current app name, app menu (overflow "More" when it does
not fit), company selector, search/command palette (Ctrl+K), account menu. Row 2 — workspace tabs (36px). No sidebar. The only
breadcrumb is the active tab's trail, rendered by `PageHeader` above the page title.

The app in the topbar belongs to the **tab**, not to the URL: a quotation opened from a CRM opportunity stays in the CRM app,
with the CRM menu item it started from highlighted. The launcher and Ctrl+K search the menus of every installed app
("warehouse" → Inventory / Warehouses) and open the match like a menu click.

## Workspace tabs

- Tab width 120–220px; the strip scrolls horizontally, the active tab is scrolled into view, scroll buttons appear on overflow.
- A truncated title shows a tooltip with the **full original title** on hover and keyboard focus (only when truncated;
  re-measured on resize and when tabs change); the close button sits outside the tooltip activator.
- Overflow menu lists all tabs with complete titles (touch alternative) plus "Close other tabs" / "Close all tabs".
- Keyboard: ←/→ move between tabs, Home/End, Enter opens, Delete closes. Closing the active tab selects its right neighbour, else left.
- **Menus open tabs; pages drill inside the tab.** A menu item, the launcher, Ctrl+K or a direct URL opens (or focuses) a tab
  (`openTab(…, { root: true })`). Everything opened from inside a page — a record from a list or kanban, a Smart Button, New,
  Edit — moves the active tab there (`openTab` default) and adds the previous page to the tab's breadcrumb. Navigating to a
  page already in the trail returns to it; leaving a create/edit form replaces it instead of stacking it; browser back pops
  one step. Forms leave with `useTabBack()`; view modes of one menu (kanban ↔ list) switch in place with `useViewModeSwitch()`.
- Persisted per user in `sessionStorage` (app and breadcrumb paths included); record titles are not stored.

## Smart Buttons

Height 44px (36px one-line `compact` variant in RecordHeader), icon 18px, count + label, 1px border, hover tint, focus ring.
A button exists only when there is something behind it: hidden while its count is unknown, when the count is 0, when the
module is not installed or not permitted (e.g. no Delivery button before a sales order is confirmed, no Quotations button
on an opportunity without quotations). One related document opens its form directly; several open the list filtered to
this record. Both drill inside the current tab, so the user stays in the same app.

## Responsive

Desktop (≥1280) is primary. 960–1279: module menu collapses into overflow earlier, two-column forms stay. 600–959: single-column
forms, tables scroll horizontally inside their container. <600: topbar shows launcher, module and account only; tabs remain
scrollable; page padding 12px. Never horizontal page overflow.

## Anti-AI-slop checklist

No fabricated metrics · no decorative gradients, glows, blobs or illustrations · no identical card grids as page structure ·
no nested boxes · no shadow on in-flow surfaces · no tracked uppercase eyebrows · no centred/right-aligned table text · no icon-only
action without a name · no placeholder copy ("modul mendatang") · no letter-spaced buttons · CRM, ledger, POS, document forms and
inventory operations keep workflow-specific layouts.
