---
name: nusa-erp-design-quality
description: Design-quality gate for every Nusa ERP frontend change (Vue 3 + Vuetify, apps/web). Use before creating or changing any page, shared component, shell element, table, form or style in apps/web — including small tweaks — and when reviewing UI. Enforces the Sage & Ivory Business Desktop system, strict left-aligned tables, workflow-specific layouts, anti-AI-slop rules and screenshot-based verification.
---

# Nusa ERP — Design Quality

The standard lives in the repository; this skill tells you how to apply and verify it. Read before editing:

1. `docs/ui-overhaul-design-system.md` — tokens, type scale, tables, forms, shell, tabs, Smart Buttons, checklist (the contract).
2. `DESIGN.md` and `.agents/rules/ui-ux.md` — brand and project UI rules.
3. `.agents/skills/impeccable/reference/operate.md` and `craft-floor.md` — Operate-mode craft floor.
4. `.agents/skills/avoid-ai-design/SKILL.md` (profile `inside-design-system`) and `.claude/skills/anti-ai-slop/SKILL.md` —
   generic-pattern checks. The official `frontend-design` plugin applies too, but the pinned brand always wins.

Precedence when sources disagree: the user's brief → `docs/ui-overhaul-design-system.md` → `DESIGN.md` → the generic skills.

## Rules you must not break

- **Tokens only.** Colours, radii, type sizes and table/control metrics come from `styles/tokens.css` / the Vuetify theme in
  `plugins/vuetify.ts`. No new hex values, shadows or font families in feature components.
- **Contrast.** Primary Sage `#79A88B` is a brand/indicator colour, never text on white and never behind white text; filled
  actions use `--erp-action`, links `--erp-link`. Status text uses the darkened `--erp-status-*`.
- **Tables.** All header and body text left-aligned (numbers and money too, with `.wp-num` for tabular figures). One `<table>`
  per grid; prefer `DataTable`; otherwise `wp-table`. Never re-introduce `align: 'right'`, `text-right`, `text-center`.
- **Structure.** No fabricated metrics or placeholder copy. No card grids as page scaffolding, no box inside a box, no shadow on
  in-flow surfaces, no tracked uppercase labels, no letter-spaced buttons, no decorative gradients or illustrations.
- **Workflow-specific layouts.** CRM pipeline, accounting ledger/reports, POS register, restaurant floor/kitchen, garment matrix,
  inventory operations and document forms each keep the layout their task needs; do not apply the list template everywhere.
- **Shell.** One contextual topbar row and one workspace-tab row; no sidebar, no second breadcrumb. Primary create/edit forms are
  full pages in workspace tabs; dialogs only confirm.
- **Accessibility.** Keyboard reachable rows, tabs, cards and menus; visible focus; names on icon-only buttons (tooltip +
  `aria-label`); status never by colour alone; dialogs trap focus (Vuetify `v-dialog`).
- **Data flow.** page → composable/store → `features/<module>` service → `apiClient`. UI work does not change business logic.

## Mandatory verification (evidence, not assertion)

1. Run an isolated stack (test database API, e.g. `PORT=4100`, and `VITE_API_BASE_URL=<that API> npx vite --port 3105`).
2. Capture the changed routes with `node tools/ui-qa/shot.mjs <plan.json>` (env `QA_WEB`, `QA_API`) at **1440×900, 1280×800,
   820×1100 and 390×844**, with `"probe": "all"` (table alignment + overflow) and `"probe": "tabs"` where tabs matter.
3. Look at every screenshot. Fix what you see, then capture again and compare. Do not accept the first render.
4. Gates (any failure blocks completion): probe reports `nonLeft` or `drift` entries; page/main horizontal overflow > 0; clipped
   labels; truncated tab without tooltip; ambiguous primary action or status; console errors; a broken existing interaction.
5. Run `node .agents/skills/avoid-ai-design/scripts/detect.mjs <changed files>`, `pnpm typecheck`, `pnpm build`.
6. Report what was verified visually and what was not. Never claim visual verification without screenshots you inspected.
