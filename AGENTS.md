# Nusa ERP — Antigravity Agent Guidelines

Welcome to Nusa ERP! This repository is built completely from scratch using Google Antigravity as the sole AI development environment.

## Product Vision & Principles
- **Product**: Independent modular ERP platform tailored for Indonesian businesses (starting with SMEs/UMKM).
- **Architecture**: Modular Monolith with strict separation between ERP Core and Business Modules.
- **Independence**: Never copy Odoo's code, framework, or UI.
- **Editions**: Community and Enterprise share the exact same module manifest contract.
- **UI/UX Direction**: Professional Business Operating System utilizing:
  1. Contextual Topbar Navigation
  2. Business Desktop Workspace Tabs
  3. Dynamic App Launcher
  4. Command Palette
  *Strict Rule: Do NOT use a permanent traditional sidebar.*

## Technology Stack
- **Frontend**: Vue 3 + TypeScript + Vite + Vuetify 3 + Pinia + @mdi/font
- **Backend**: NestJS + TypeScript + Prisma ORM
- **Database**: PostgreSQL 16
- **Package Manager**: PNPM Workspace
- **Containerization**: Docker Compose

## Repository Navigation
- `apps/web`: Vue 3 + Vuetify 3 frontend application.
- `apps/api`: NestJS backend API core.
- `packages/core-manifest`: Shared TypeScript contracts for module manifests, navigation, tenant context, and permissions.
- `docs/`: System documentation and architecture guides.
- `.agents/rules/`: Detailed Antigravity workspace rules.
- `.agents/skills/`: Specialized task runbooks and workflows.

## Golden Engineering Rules
1. **No Untrusted Runtime Plugin Loading**: Modules must be statically registered via manifests.
2. **No Direct Cross-Module Database Joins**: Modules communicate via Core services.
3. **Multi-Tenant First**: Always include `tenantId` in persistent records and check tenant context.
4. **KISS & YAGNI**: Reject premature abstractions. Do not implement microservices, custom ORMs, or unrequested modules.
