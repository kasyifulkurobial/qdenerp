---
name: nusa-feature-implementation
description: >-
  Step-by-step workflow for implementing features and new business modules in Nusa ERP
  following the modular monolith manifest contracts and UI/UX standards.
---

# Nusa ERP — Feature Implementation Skill

Use this skill when developing a new feature or adding a new business module to Nusa ERP.

## Module Implementation Workflow

### Step 1: Define Module Manifest
Every business module must declare a manifest conforming to `@nusa-erp/core-manifest`:
- Unique `id` (e.g., `trade.sales`)
- `edition`: `'community' | 'enterprise'`
- `permissions`: All required action permissions
- `navigation`: Navigation items with icons and paths
- `dependencies`: Any prerequisite module IDs

### Step 2: Backend Logic
1. Place the module in `apps/api/src/modules/<module-name>/`.
2. Add models to `apps/api/prisma/schema.prisma` if persistent storage is required, always including `tenantId`.
3. Create controller, service, and module classes.
4. Register the module's manifest with `ModuleManifestService`.

### Step 3: Frontend Views
1. Build the module views in `apps/web/src/views/<module-name>/`.
2. Use Vuetify 3 components styled according to the Business OS design system.
3. Support opening views in desktop workspace tabs via `useWorkspaceStore().openTab()`.
4. Ensure no permanent sidebar is introduced.

### Step 4: Verification
- Run `pnpm typecheck` to verify TypeScript contracts across the workspace.
- Run `pnpm build` to ensure bundles compile cleanly.
