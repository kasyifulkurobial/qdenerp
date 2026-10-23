# Phase 15 — Enterprise Licensing (Community / Enterprise, offline activation)

Status: implementation plan, written after reviewing the repository (see §1). Scope is self-hosted licensing only.
Cloud SaaS (tenant provisioning, subscriptions, billing, hosted activation, remote revocation) is Phase 16 and is not built here.

## 1. What exists today (reviewed)

Sources actually read: `AGENTS.md`, `CLAUDE.md`, `.agents/rules/*`, the `.agents/skills` used for UI work, `docs/*` (architecture, manifest
contract, tenant isolation, phase 7–14 plans and handover), git history (8 commits; Phases 10–14 are uncommitted working-tree changes),
the Prisma schema, all API/web sources involved and the e2e suites. Antigravity conversation exports are **not** in the repository and
were not available; Phase 1–9 knowledge comes from `docs/claude-handover-phase-1-to-9.md` and the code.

| Area | Current implementation | Licensing consequence |
|---|---|---|
| Edition metadata | `ModuleManifest.edition: 'community' \| 'enterprise'`. Only `analytics` is enterprise; every business module from Phases 5–14 is community. | Community stays the full product. No existing module becomes paid. |
| Tenant edition | `core_tenants.edition` string column, editable in the database, read by `ModulesController` and returned in the login session. | Not trustworthy as an authorization source. Phase 15 stops reading it; the effective edition comes from the verified license only. The column is kept (no destructive change) and marked deprecated. |
| Entitlement check | `core/modules/entitlement.service.ts` compares edition strings and has an `ALLOW_DEV_ENTERPRISE` env bypass. | Replaced by the central licensing entitlement service; the bypass is removed (an env flag must not grant Enterprise). |
| Module Registry | `ModulesService` install/enable checks entitlement only at install/enable time. Runtime module guards check `status === 'INSTALLED'` only. | Entitlement is also enforced at runtime through the shared `ModuleActiveGuard` and inside services. |
| Analytics module | Manifest only; the web page `modules/analytics-demo` shows hardcoded, fabricated figures; no backend. | The only Enterprise module has nothing to enforce. Phase 15 gives it a minimal real backend (confirmed-sales trend + linear projection) so module and feature entitlements protect real endpoints, and removes the fabricated figures. |
| RBAC | `AuthGuard` + `PermissionsGuard` (`system-admin` bypasses), `@RequirePermissions`. Permissions are seeded by `BootstrapService`. | New permissions `licensing.read`, `licensing.manage`; granted to `system-admin` only by default (deployment-wide operation). |
| Audit | `AuditLog` (tenant-scoped) via `AuditService`. | Reused for license history; successful activations are written inside the activation transaction. No separate audit table. |
| Users / companies | `UsersService.create/update`, `CompaniesService.create/update` (the only paths that create or reactivate). | Usage limits are enforced there, under an advisory lock. |
| Rate limiting | `ThrottlerModule` configured, guard not applied anywhere. | `ThrottlerGuard` applied to license verification/mutation endpoints. |
| Schema management | `prisma db push`, no migration history (project rule in `CLAUDE.md`). | The brief asks for Prisma migrations; the project's verified practice wins (§2 of the brief: implementation and rules outrank prompts). Changes are additive: two new tables and one relation field. |
| Tenancy | Tenants are created only by bootstrap (one per installation); tests create foreign tenants for isolation checks. | A self-hosted license covers the **deployment** (installation). Per-tenant licensing is a SaaS concern (Phase 16). |

## 2. Concepts (kept distinct)

- **Edition** — `COMMUNITY` or `ENTERPRISE`; the effective edition is `ENTERPRISE` only while a verified license grants entitlements.
- **License** — a signed artifact issued to one deployment (JWS, §3). Authoritative facts come only from the verified signed payload.
- **Entitlement** — what the license grants: Enterprise module ids, feature capability keys, usage limits.
- **License state** — derived, never stored: `COMMUNITY`, `ACTIVE`, `EXPIRING`, `GRACE_PERIOD`, `EXPIRED`, `INVALID`, `REVOKED`.

Community policy (central, `packages/core-manifest/src/licensing.ts`): every community-edition module; no feature entitlements; no usage
limits (no product policy defines any, so none are invented).

## 3. Signed license format

JWS Compact Serialization (RFC 7515) with EdDSA/Ed25519 (RFC 8037), produced and verified with `node:crypto` (no custom crypto, no new
dependency). The file may carry `-----BEGIN NUSA ERP LICENSE-----` armor lines; whitespace is ignored. Maximum 16 KB.

Protected header — exactly `{"alg":"EdDSA","typ":"nusa-license+jws","kid":"<keyId>"}`. Any other header member (`jwk`, `jku`, `x5u`,
`crit`, …) is rejected: verification keys never come from the artifact.

Payload (schemaVersion 1, unknown fields rejected; the issuer serializes it canonically: sorted keys, no whitespace):

| Field | Rule |
|---|---|
| `schemaVersion` | `1` (other values → unsupported) |
| `licenseId` | `^[A-Z0-9][A-Z0-9-]{2,63}$`, stable across renewals |
| `licensedOrganization` | 1–200 characters |
| `edition` | `ENTERPRISE` (Community needs no license) |
| `deploymentId` | the deployment id format (§5) |
| `issuedAt`, `validFrom`, `expiresAt` | ISO-8601 UTC with `Z`; `validFrom < expiresAt`; `issuedAt ≤ expiresAt`; term ≤ 10 years |
| `gracePeriodDays` | integer 0–90, set by the issuer; the verifier never adds grace |
| `entitlements` | `{ modules: string[], features: string[] }`, identifier syntax checked, ≤ 64 each, unique |
| `usageLimits` | `{ maxActiveUsers?, maxCompanies? }`, integers 1–1,000,000; absent = unlimited |
| `keyId` | must equal the header `kid` |

Verification order: armor/size → structure → header (alg, typ, kid, no extra members) → trusted key lookup → Ed25519 signature over the
exact `header.payload` bytes → JSON parse → schema version → schema → `keyId` match → key retirement (`issuedAt` after the key's
`retiredAfter`) → local revocation list → deployment binding → dates. Nothing in the payload is used before the signature verifies.

Identifiers that are syntactically valid but unknown to this version are kept, reported as "not recognized", and grant nothing.

## 4. Keys and the issuer

- **Trusted key registry**: `apps/api/src/core/licensing/trusted-keys.ts` — compiled-in production public keys (`keyId`, SPKI PEM,
  optional `retiredAfter`) and a local revoked-license list. It ships **empty**: the vendor generates the production key pair and adds
  the public key in a release. Until then Enterprise cannot be activated in production — by design, no key is fabricated.
- **Development/test keys**: `LICENSE_DEV_KEYS_DIR` points to a directory of `<keyId>.pub.pem`; ids must start with `dev-`; ignored
  (with a warning) when `NODE_ENV=production`. Tests generate ephemeral keys at runtime, so no private key is committed anywhere
  (`*.pem` is already git-ignored).
- **Rotation**: add the new key, issue with it, set `retiredAfter` on the old key (licenses it issued before that instant stay valid),
  remove a key only when every license it signed must stop verifying (compromise). Unknown `kid` → rejected.
- **Issuer CLI**: `tools/license-issuer/cli.mjs` (`pnpm license <command>`), outside `apps/`, never imported by the API or web build:
  `keygen`, `issue`, `renew`, `inspect`, `verify`, plus `request` parsing for activation requests. Private keys are read from a file
  (optionally passphrase-encrypted PKCS#8), never printed or logged; `keygen` refuses to write inside the repository.
  It shares the payload validator and canonical serializer from `@nusa-erp/core-manifest` so issuer and verifier agree.

## 5. Deployment identity

Singleton row `core_deployment` (`id = 'primary'`) created at startup with an upsert (race-safe), holding `deploymentId`
(`NUSA-XXXXXX-XXXXXX-XXXXXX-XXXXXX`, 120 random bits, Crockford base32), the pointer to the active license and the clock high-water mark.
It lives in PostgreSQL, so it survives container restarts and upgrades and travels with database backups. No hardware fingerprinting.

Rehosting: restoring the database on a new server keeps the deployment id and license (legitimate migration). A fresh install gets a new
id and needs a license issued for it; running two production copies of one database under one license is a license-terms matter, not
something an offline check can detect.

## 6. Activation, renewal, lifecycle

Offline flow: Settings → Lisensi → copy the activation request (deployment id, organization, current usage, version) → the vendor runs
`pnpm license issue --request …` → the administrator uploads or pastes the `.lic` → **Periksa** (server-side dry-run verify, details shown)
→ **Aktifkan** → result + audit entry. No network calls are made anywhere in licensing.

- `activate`: installs a license; if one is active it is a renewal (same `licenseId`) or a replacement (different `licenseId`).
- `renew`: requires an active verified license with the same `licenseId` and a later `expiresAt`.
- Both require: signature valid, deployment matches, `validFrom ≤ now < expiresAt`, `issuedAt` not more than 24 h in the future, and
  `issuedAt` strictly later than the current license's `issuedAt` (an older or identical artifact cannot replace newer data).
- Atomic: one transaction locks the deployment row, re-verifies the current artifact, inserts the activation, marks the previous one
  superseded, moves the pointer and writes the audit row. Any failure leaves the previous license in place.
- Stored artifacts are re-verified when loaded; denormalized columns are for display only.

States (`effectiveNow = max(system clock, high-water mark)`):

| State | Condition | Enterprise entitlements |
|---|---|---|
| `COMMUNITY` | no license installed | none |
| `ACTIVE` | `validFrom ≤ now < expiresAt − 30 days` | granted |
| `EXPIRING` | within 30 days of `expiresAt` | granted, warning |
| `GRACE_PERIOD` | `expiresAt ≤ now < expiresAt + gracePeriodDays` | granted, strong warning |
| `EXPIRED` | after grace | none (Community fallback) |
| `INVALID` | stored artifact fails verification (key removed, tampered, wrong deployment, not yet valid) | none |
| `REVOKED` | `licenseId` on the local revocation list | none |

Expiry never uninstalls modules, deletes data or blocks Community features. An Enterprise module that loses its entitlement stays
installed with its data; its endpoints answer 403 `LICENSE_REQUIRED` until a valid license returns.

Clock: the high-water mark is advanced at most once a minute; a system clock more than 5 minutes behind it is reported as rollback and
expiry is evaluated against the high-water mark. Self-hosted administrators control the clock, database and binaries (and Community is
open source), so this is a deterrent, not tamper-proof enforcement. Remote revocation is impossible offline; only the compiled-in local
revocation list exists.

## 7. Entitlement engine and enforcement

`EntitlementsService` (core/licensing) is the single authority: `getEffectiveEdition`, `hasModuleEntitlement`, `hasFeatureEntitlement`,
`getUsageLimit`, `assertModuleEntitlement`, `assertFeatureEntitlement`, `assertWithinUsageLimit(tx, key, additional)`.
The verified snapshot is cached for 30 s and invalidated on activation; state is recomputed from dates on every call, so an expired
license is never served from cache.

Checks, kept separate: authentication (`AuthGuard`) → tenant/company from the session → RBAC (`PermissionsGuard`) → module installed and
entitled (`ModuleActiveGuard`, now entitlement-aware for enterprise manifests) → feature (`FeatureEntitlementGuard`) → service-level
re-check (`assertModuleEntitlement` / `assertFeatureEntitlement` inside `AnalyticsService`, `assertWithinUsageLimit` inside
`UsersService`/`CompaniesService`).

Module Registry: install, enable and the installation plan refuse modules without entitlement; the catalog reports `isEntitled` per
module; navigation omits Enterprise modules without entitlement.

Real capabilities defined (typed constants in core-manifest): module `analytics`; feature `analytics.forecasts` (revenue projection).
Holding the module without the feature gives the overview but not the projection.

## 8. Usage limits

- **Active users**: `core_users.isActive = true`, counted once per user across the deployment (memberships are not counted).
- **Companies**: `core_companies.isActive = true` across the deployment.
- Checked when creating, or reactivating, a user/company, inside the same transaction, under `pg_advisory_xact_lock`, so concurrent
  requests cannot both take the last seat.
- A lower limit never deactivates or deletes anything: existing records stay, reads continue, only capacity-increasing operations are
  refused with a remediation message (403 `LICENSE_LIMIT_REACHED`). Under Community there are no limits.
- Counts are deployment totals, shown only to holders of `licensing.read`.

## 9. API (`/api/v1/licensing`)

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/entitlements` | authenticated | edition, state, entitled modules/features (no organization, limits or artifact) |
| GET | `/status` | `licensing.read` | full status, dates, days remaining, grace end, warnings, clock |
| GET | `/deployment` | `licensing.read` | deployment id and activation request text |
| GET | `/usage` | `licensing.read` | active users / companies vs limits |
| GET | `/history` | `licensing.read` | `LICENSE_*` audit events (paged, filter by action) |
| POST | `/verify` | `licensing.manage` | dry-run verification, no persistence (throttled) |
| POST | `/activate` | `licensing.manage` | activate / replace (throttled) |
| POST | `/renew` | `licensing.manage` | renew same license (throttled) |

The stored artifact is never returned by any endpoint.

Analytics (Enterprise): `GET /api/v1/analytics/overview` (module entitlement), `GET /api/v1/analytics/forecast` (+ `analytics.forecasts`).

## 10. UI

Inside the existing workspace (topbar, launcher, tabs; no sidebar, Sage & Ivory tokens):

- `/admin/license` — Lisensi: edition and state, organization, deployment id (copy), dates and days remaining, grace notice, Enterprise
  modules/features, usage vs limits, history table (DataTable + FilterToolbar + pagination).
- `/admin/license/activate` — full page: file upload or paste, **Periksa**, verified details, confirm **Aktifkan**, error states mapped
  from server codes (invalid signature, wrong deployment, expired, stale, permission).
- `/license-required` — shown when a route needs an Enterprise module/feature that is not entitled; names the entitlement, keeps the
  originating path, offers License settings to administrators.
- Apps Catalog uses `isEntitled` for the lock; a small notice in the workspace home for administrators when the license is expiring,
  in grace, expired or invalid. No upgrade popups, pricing or sales banners.

Data flow: page → `features/licensing` composable → `licensingApi` → `apiClient`; a Pinia store holds the resolved entitlements for menus.

## 11. Security risks and mitigations

| Risk | Mitigation |
|---|---|
| Forged or tampered license | Ed25519 signature over exact bytes; strict header; schema validated only after verification |
| Algorithm confusion / embedded keys | `alg` pinned to EdDSA; extra header members rejected; keys only from the registry |
| Unknown or retired key | rejected; `retiredAfter` per key |
| License for another installation | `deploymentId` binding at activation and on every load |
| Replay of an older artifact | `issuedAt` must increase |
| DB edit of license columns | artifact re-verified on load; columns are display-only |
| Unauthorized activation | `licensing.manage`, throttling, size limit, DTO validation, no file writes (stored in the DB) |
| Env override of edition | `ALLOW_DEV_ENTERPRISE` removed; `Tenant.edition` no longer read |
| Clock rollback | high-water mark; future `issuedAt` rejected; documented as best effort |
| Modified binaries / open-source Community | outside the threat model; documented, no DRM |

## 12. Tests

- `apps/api/test/licensing.unit.mjs` — verifier against ephemeral keys: valid, bad signature, tampered payload, unknown key, unsupported
  schema/alg, extra header members, wrong deployment, expired, not yet valid, grace boundaries, key retirement, revocation, rotation.
- `apps/api/test/licensing.e2e.mjs` — spawns its own API on the isolated test database with ephemeral dev keys and a network-blocking
  preload: Community without license, startup without license, activation, renewal, failed renewal keeps the old license, replacement,
  stale artifact, wrong deployment, module and feature enforcement (HTTP and service), install refusal, user/company limits with
  concurrent requests, unauthorized activation, tenant isolation of history, expiry keeps data and Community, restart persistence,
  offline operation (no outbound connection attempted).
- Existing suites re-run for compatibility; typecheck and build.

## 13. Sequence

1. Shared contracts + payload validator (core-manifest). 2. Verifier + key registry. 3. Issuer CLI. 4. Schema (deployment, activation).
5. LicensingService (identity, snapshot, activation, renewal, history, usage). 6. EntitlementsService + guards. 7. Module Registry,
users/companies, analytics integration. 8. UI. 9. Tests, regression, docs.

## 14. Status (end of Phase 15)

**Implemented**
- Shared contracts and validator (`packages/core-manifest/src/licensing.ts`, `analytics.ts`); permissions `licensing.read/manage`.
- `core/licensing`: verifier (JWS EdDSA), lifecycle, trust registry (production list empty, dev keys via `LICENSE_DEV_KEYS_DIR`),
  `LicensingService` (deployment identity, cached verified snapshot, clock high-water mark, activation/renewal/replacement in one
  locked transaction, status, usage, history), `EntitlementsService`, `FeatureEntitlementGuard`, `LicensingController`
  (throttled mutations).
- Schema: `core_deployment`, `core_license_activations` (+ `User.licenseActivations`); `Tenant.edition` marked deprecated, unread.
- Module Registry: install/enable/plan/catalog/navigation use entitlements; `isEntitled` on catalog items; `ALLOW_DEV_ENTERPRISE`
  and `ModulesController.getTenantEdition` removed; `DependencyResolver.resolveInstallationPlan` takes an entitlement predicate and
  checks every module in the plan. `ModuleActiveGuard` enforces enterprise entitlement at runtime. Session edition from the license.
- Usage limits in `UsersService.create/update` and `CompaniesService.create/update` (advisory lock, same transaction).
- Analytics (only Enterprise module): real backend `GET /analytics/overview`, `GET /analytics/forecast` replacing the fabricated demo
  page; manifest copy corrected (no "AI" claims).
- Issuer CLI `tools/license-issuer/cli.mjs` (`keygen`, `issue`, `renew`, `inspect`, `verify`), root script `pnpm license`.
- Web: `/admin/license`, `/admin/license/activate`, `/license-required`, `/analytics/overview`, `/analytics/forecasts`; license store;
  router entitlement guard (`meta.feature`); Apps Catalog lock from `isEntitled`; topbar and workspace navigation entries; admin
  notice on the workspace home. Vite processes the CommonJS contracts package so runtime constants can be imported.
- `utcTimestamp()` promoted to `common/sql/utc-timestamp.ts` (Accounting re-exports it).
- Docs: this plan, `docs/licensing-operations.md`, `docs/manual-testing-guide-phase-15.md`; CLAUDE.md, Run.md, `.env.example`.

**Verified**
- `licensing.unit.mjs` 26/26 and `licensing.e2e.mjs` 20/20 (three consecutive runs, isolated database). The e2e covers brief items
  1–17 and 19–30; item 18 (service-level enforcement) is covered by the unit suite, with fake persistence.
- Compatibility: auth-rbac 12, contacts 19, modules 12, products 21, crm 19, sales 19, purchase 13, inventory 20, invoicing 20,
  accounting 19, pos 23, umkm 11, modules-dependency 8 — all passing, no failures.
- `pnpm typecheck` and `pnpm build` pass; avoid-ai-design scanner: 0 findings on the new/changed views.
- CLI-issued artifacts verify with the API verifier; `keygen` refuses the repository; unknown entitlements refused by `issue`.
- Dev database: additive push, no existing row count changed.

**Found and fixed during verification**
- Writing the clock high-water mark with a raw `Date` parameter shifted it by the database session time zone (Asia/Bangkok, +7 h),
  making short licenses look expired. Now written through the typed Prisma API; the Analytics date filter uses `utcTimestamp()`.

**Not verified**
- No browser was available: the new pages were type-checked, built and served by the Vite dev server (module resolution checked), but
  not rendered or clicked. File upload, clipboard copy, confirm dialog, responsive layout and the router redirect need a manual pass
  (`docs/manual-testing-guide-phase-15.md`).

**Blocked (needs the vendor)**
- No production signing key exists, so production builds cannot activate Enterprise until a key is generated and added
  (`docs/licensing-operations.md` §1). This is intentional; no key was fabricated.

**Limitations**
- Self-hosted threat model: code, trusted-key list and clock are under the operator's control; the clock check is best effort.
- No remote revocation; only the compiled-in list. Licensing is deployment-wide (per-tenant licensing belongs to Phase 16).
- No "remove license" operation; an installation returns to Community by expiry, revocation, or a license that fails verification.
- Entitlement changes reach other API instances within the 30 s cache window.
- Schema via `prisma db push` (project rule), not migrations.

**Deferred**
- Phase 16 SaaS (tenant provisioning, subscriptions, billing, hosted activation, remote revocation, usage metering).
- Further Enterprise modules/features: each needs a manifest with `edition: 'enterprise'`, an entry in `LICENSABLE_MODULES` /
  `LICENSED_FEATURE_CATALOG`, and the guards/asserts described in §7.
