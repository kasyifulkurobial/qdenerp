---
name: nusa-repo-context
description: >-
  Provides a fast orientation and structural reference for the Nusa ERP monorepo,
  including apps, shared packages, module manifest systems, and architecture rules.
---

# Nusa ERP — Repository Context Skill

Use this skill when exploring the codebase, onboarding new tasks, or inspecting module boundaries.

## Monorepo Layout
- `apps/web`: Frontend application (Vue 3, Vuetify 3, Pinia, TypeScript, Vite).
- `apps/api`: Backend application (NestJS 10, Prisma, PostgreSQL 16).
- `packages/core-manifest`: Shared TypeScript contracts for module manifests, navigation, tenant context, and permissions.
- `docs/`: Architecture specifications and guides.
- `.agents/rules/`: Antigravity workspace rules.

## Core Architectural Boundaries
1. **ERP Core** (`apps/api/src/core`): Houses tenancy, authentication, manifest registry, and Prisma database lifecycle.
2. **Business Modules** (`apps/api/src/modules`): Domain-specific logic registering via `ModuleManifest`.
3. **No Direct Joins**: Modules communicate with other modules via exported services, not raw cross-module database joins.

## Essential Files
- [Root package.json](file:///e:/Document/Project/Nusa%20ERP/package.json)
- [Prisma Schema](file:///e:/Document/Project/Nusa%20ERP/apps/api/prisma/schema.prisma)
- [Module Manifest Service](file:///e:/Document/Project/Nusa%20ERP/apps/api/src/core/manifest/module-manifest.service.ts)
- [Business Desktop Layout](file:///e:/Document/Project/Nusa%20ERP/apps/web/src/layouts/BusinessDesktopLayout.vue)
- [Contextual Topbar](file:///e:/Document/Project/Nusa%20ERP/apps/web/src/components/ContextualTopbar.vue)
- [Workspace Tabs](file:///e:/Document/Project/Nusa%20ERP/apps/web/src/components/WorkspaceTabs.vue)
- [App Launcher](file:///e:/Document/Project/Nusa%20ERP/apps/web/src/components/AppLauncher.vue)
- [Command Palette](file:///e:/Document/Project/Nusa%20ERP/apps/web/src/components/CommandPalette.vue)
