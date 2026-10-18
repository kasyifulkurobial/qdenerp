---
name: nusa-verification
description: >-
  Procedures for validating code changes, running linters, verifying TypeScript types,
  building monorepo artifacts, and checking runtime health endpoints in Nusa ERP.
---

# Nusa ERP — Verification Skill

Use this skill to verify code changes, perform regression checks, and ensure deployment readiness.

## Verification Checklist

### 1. Type Checking
Execute TypeScript compiler checks across all apps and packages in the workspace:
```bash
pnpm typecheck
```
Ensure zero type errors exist in `@nusa-erp/core-manifest`, `@nusa-erp/api`, and `@nusa-erp/web`.

### 2. Linting
Run workspace linter checks:
```bash
pnpm lint
```

### 3. Production Build Validation
Verify that all packages and applications compile into production bundles without errors:
```bash
pnpm build
```

### 4. Health Check Verification
Verify that the backend core API responds:
- Endpoint: `GET http://localhost:4000/api/v1/health`
- Expected: JSON with `status: "ok"` (or `"degraded"` if database is currently offline), `uptime`, `service: "Nusa ERP Core API"`.
- Endpoint: `GET http://localhost:4000/api/v1/health/modules`
- Expected: List of registered module manifests.
