# Security and Tenant Isolation Rules

## 1. Multi-Tenant First
- Nusa ERP must support both Cloud SaaS (multiple tenants on shared infrastructure) and Self-Hosted (single tenant on dedicated infrastructure).
- Every persistent model storing business data MUST have a `tenantId` field indexed for fast filtering.

## 2. Company Context Isolation
- Indonesian businesses often operate multiple companies or legal entities under a single tenant.
- A user can only view and mutate records associated with companies they are authorized to access.
- Company switcher in the UI must immediately filter contextual data.

## 3. Data Leak Prevention
- Never write database queries without tenant filtering.
- Middleware and NestJS guards must extract and validate `TenantContext` on every incoming API request.
- Return HTTP 403 Forbidden if a request attempts to access an entity belonging to a different tenant.

## 4. Audit Logging
- Core operations (user creation, module installation, configuration changes) must generate an immutable audit log record in `core_audit_logs`.
