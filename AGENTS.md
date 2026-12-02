# Nusa ERP — Antigravity Agent Guidelines

Welcome to Nusa ERP! This repository is built completely from scratch using Google Antigravity as the sole AI development environment.

## Product Vision & Principles
- **Product**: Independent modular ERP platform tailored for Indonesian businesses (starting with SMEs/UMKM).
- **Architecture**: Modular Monolith with strict separation between ERP Core and Business Modules.
- **Functional Standard**: Strictly mirror the features, business workflows, and navigation hierarchies of Odoo 19 (`E:\Document\Project\Odoo\Odoo 19\odoo\addons\<module>`), while keeping our codebase a clean, independent modern TypeScript modular monolith (do not copy Odoo's internal Python/XML framework code).
- **Navigation & Filtering**: Topbar menus represent destinations; in-page table filters belong strictly on the page toolbar, never duplicated in the navbar.
- **Editions**: Community and Enterprise share the exact same module manifest contract.
- **UI/UX Direction**: Professional Business Operating System utilizing:
  1. Contextual Topbar Navigation
  2. Business Desktop Workspace Tabs
  3. Dynamic App Launcher
  4. Command Palette
  *Strict Rule: Do NOT use a permanent traditional sidebar.*

## Technology Stack
- **Frontend**: Vue 3 + TypeScript + Vite + Vuetify 3 + Pinia + @mdi/font
- **Backend**: NestJS + TypeScript + Prisma ORM + Helmet + Throttler
- **Database**: PostgreSQL 16
- **Package Manager**: PNPM Workspace
- **Containerization**: Docker Compose

## Repository Navigation
- `apps/web`: Vue 3 + Vuetify 3 frontend application.
  - `src/lib/api-client.ts`: Centralized HTTP client (HttpOnly credentials, error normalization).
  - `src/features/<module>/`: Feature API services and domain composables.
  - `src/components/common/`: Reusable production components (`DataTable`, `ConfirmDialog`, `EmptyState`, `LoadingState`).
  - `src/components/fragments/`: Composable UI fragments (`SearchField`, `FilterToolbar`, `PaginationControl`).
  - `src/stores/`: Lean Pinia client UI state stores.
- `apps/api`: NestJS backend API core.
  - `src/common/filters/`: Uniform exception filters (`HttpExceptionFilter`).
  - `src/common/interceptors/`: Tracing (`CorrelationIdInterceptor`) and structured duration logging (`LoggingInterceptor`).
  - `src/modules/<module>/`: Feature modules split into Controller, Service, and Repository layers.
- `packages/core-manifest`: Shared TypeScript contracts for module manifests, navigation, tenant context, permissions, and DTOs.
- `docs/`: System documentation and architecture guides.
- `.agents/rules/`: Detailed Antigravity workspace rules.
- `.agents/skills/`: Specialized task runbooks and workflows.

## Golden Engineering Rules
1. **No Untrusted Runtime Plugin Loading**: Modules must be statically registered via manifests.
2. **Pragmatic Layered Backend Architecture**:
   - **Controller**: Routing, DTO validation triggers, calling application services.
   - **Service**: Business rules, tenant/module activation assertions, multi-company isolation, audit logging.
   - **Repository**: Encapsulates Prisma queries, pagination, relation projections, and database transactions.
3. **No Direct Cross-Module Database Joins**: Modules communicate via Core services.
4. **Multi-Tenant First**: Always include `tenantId` in persistent records and check tenant/company context.
5. **Security & Production Hardening**:
   - Use Helmet security headers and strict CORS origin whitelisting.
   - Set Express trusted proxy for accurate client IP rate limiting.
   - Trace requests via `X-Correlation-Id`.
   - Protect session tokens in HttpOnly cookies with SHA-256 lookup hashes.
6. **Frontend Component Reusability**:
   - Reusable `DataTable`, `SearchField`, `FilterToolbar`, and `PaginationControl` must be reused across all master data list views.
   - Do not duplicate raw tables, search inputs, or pagination controls in business pages.
   - API calls must go through `apiClient` and feature API services; never invoke raw `fetch` in views.
7. **KISS & YAGNI**: Reject premature abstractions. Do not implement microservices, custom ORMs, or unrequested modules.
