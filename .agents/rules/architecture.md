# Architecture Rules

## 1. Modular Monolith Standard
- The application is structured as a **Modular Monolith** within a PNPM workspace.
- Do NOT introduce microservices or distributed network RPC layers between modules.
- Do NOT build a custom ORM or query builder; use Prisma ORM with standard schemas.

## 2. Core Independence
- **ERP Core** (`apps/api/src/core`) must remain strictly independent of business domain logic (Sales, Inventory, Invoicing, etc.).
- Core provides foundational services:
  - Tenant and multi-company context management
  - Manifest registry and permission verification
  - Database connectivity (Prisma)
  - Security, auditing, and health checks

## 3. Business Module Boundaries
- Every business module must define a clear boundary.
- Modules must interact with other modules through exported interfaces or core events, never through direct database joins or mutating another module's database tables.

## 4. Shared Contracts
- Always define shared types, contracts, and manifest interfaces in `packages/core-manifest` so both frontend and backend maintain 100% type safety and synchronized contracts.
