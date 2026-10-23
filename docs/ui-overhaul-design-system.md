# Nusa ERP — Design System (UI overhaul standard)

Direction: **Business Desktop** — a calm, dense, precise work surface. Sage & Ivory identity, one sans family, borders instead of
shadows, colour reserved for state and action. Source of truth: `apps/web/src/styles/tokens.css` (CSS variables) and
`apps/web/src/plugins/vuetify.ts` (Vuetify theme and component defaults). Page classes: `styles/workspace-pages.css` (`wp-*`).
Project skill: `.claude/skills/nusa-erp-design-quality/SKILL.md`.

## Colour

| Token | Value | Use |
|---|---|---|
| `--erp-primary` | `#79A88B` Primary Sage | brand mark, selected/active indicators, focus ring, progress — never as text on white |
| `--erp-action` | `#50785F` | filled primary buttons (white text 5.0:1), Vuetify `primary` |
| `--erp-link` | `#4A7359` | links and text buttons (5.4:1 on white) |
| `--erp-primary-soft` | `#EAF3EB` Soft Sage | selected rows/tabs, active menu item background |
| `--erp-background` | `#FAFAF6` Ivory | app background, toolbars, table headers |
| `--erp-surface` | `#FFFFFF` | content surfaces |
| `--erp-text-primary` | `#344C40` Deep Sage | body text, titles (9.3:1) |
| `--erp-text-secondary` | `#536659` | labels, secondary text (≥5.9:1) |
| `--erp-text-muted` | `#63776B` | metadata, placeholders (≥4.5:1 on ivory) |
| `--erp-status-{success,warning,error,info}` | `#2F7050`, `#8A6420`, `#A84848`, `#3A6E8C` | status text/icons on their `-bg` tints (≥4.98:1) |

Status is never colour alone: chips carry a text label (and, in status bars, a step icon). Muted text is not placed on Soft Sage
(4.23:1); use secondary text there.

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
- Header background ivory, 1px row dividers, hover tint on clickable rows, rows focusable with Enter to open.
- Sortable headers are buttons with an arrow indicator; page sizes 10 / 20 / 50; result count beside pagination.
- Long text truncates with ellipsis inside a column with a set width; document numbers never truncate.
- Row actions: at most two visible (icon + tooltip + `aria-label`); more go into a `mdi-dots-vertical` menu.

## Layout

- **List page:** `PageHeader` (title, one-line purpose, primary action) → toolbar (filters, search, view switcher) → DataTable.
- **Document page:** title + status bar → workflow actions → Smart Buttons → main facts (definition grid, no box per section) →
  lines table → totals aligned under the amount column → audit metadata.
- **Form page:** full page in a workspace tab, grouped fields in a two-column grid on desktop, Save/Discard in the header.
- **Operational screens** (POS, kitchen, floor, kanban, size matrix) use their own layouts; do not force the list template.

## Shell

Row 1 — contextual topbar (48px): launcher button (brand mark), current module name, module menu (overflow "Lainnya" when it does
not fit), company selector, search/command palette (Ctrl+K), account menu. Row 2 — workspace tabs (36px). No sidebar, no second
breadcrumb, no page-level repetition of the module name.

## Workspace tabs

- Tab width 120–220px; the strip scrolls horizontally, the active tab is scrolled into view, scroll buttons appear on overflow.
- A truncated title shows a tooltip with the **full original title** on hover and keyboard focus (only when truncated;
  re-measured on resize and when tabs change); the close button sits outside the tooltip activator.
- Overflow menu lists all tabs with complete titles (touch alternative) plus "Tutup tab lain" / "Tutup semua".
- Keyboard: ←/→ move between tabs, Home/End, Enter opens, Delete closes. Closing the active tab selects its right neighbour, else left.
- Opening an existing record focuses its tab; each record has its own tab. Persisted per user in `sessionStorage`; record tabs are
  stored without their titles.

## Smart Buttons

Height 44px, icon 18px, count on top (tabular), label below, 1px border, hover tint, focus ring; count `…` while loading,
never a fabricated number; hidden when the module is not installed or not permitted.

## Responsive

Desktop (≥1280) is primary. 960–1279: module menu collapses into overflow earlier, two-column forms stay. 600–959: single-column
forms, tables scroll horizontally inside their container. <600: topbar shows launcher, module and account only; tabs remain
scrollable; page padding 12px. Never horizontal page overflow.

## Anti-AI-slop checklist

No fabricated metrics · no decorative gradients, glows, blobs or illustrations · no identical card grids as page structure ·
no nested boxes · no shadow on in-flow surfaces · no tracked uppercase eyebrows · no centred/right-aligned table text · no icon-only
action without a name · no placeholder copy ("modul mendatang") · no letter-spaced buttons · CRM, ledger, POS, document forms and
inventory operations keep workflow-specific layouts.
