# Nusa ERP Licensing — Operations

Procedures for the vendor (license issuer) and for administrators of self-hosted installations. Design and rationale:
`docs/phase-15-enterprise-licensing-plan.md`.

## 1. Production signing key (vendor)

The repository ships **no production key**. Until one is added, a production build (`NODE_ENV=production`) runs Community only
and refuses every license. To enable Enterprise:

1. On an offline, access-controlled machine, from a checkout of the repository:
   ```bash
   pnpm build:manifest
   NUSA_LICENSE_PASSPHRASE='…' pnpm license keygen --key-id nusa-2027a --out <encrypted media, outside the repo> --passphrase-env NUSA_LICENSE_PASSPHRASE
   ```
   `keygen` refuses to write inside the repository. Key ids: lowercase letters, digits, hyphen; `dev-…` is reserved for development.
2. Copy the printed public-key snippet into `PRODUCTION_KEYS` in `apps/api/src/core/licensing/trusted-keys.ts`, review, release.
3. Store the encrypted private key and its passphrase separately (e.g. two custodians). Back up both. Never put either in Git,
   CI variables, Docker images, installers or the ERP database.

## 2. Issuing licenses (vendor)

```bash
pnpm license issue --key <dir>/nusa-2027a.private.pem --passphrase-env NUSA_LICENSE_PASSPHRASE --key-id nusa-2027a \
  --request activation-request.txt --license-id NUSA-2027-0042 --expires 2027-12-31 --grace-days 14 \
  --modules analytics --features analytics.forecasts --max-users 50 --max-companies 3 --out NUSA-2027-0042.lic
pnpm license verify NUSA-2027-0042.lic --pub <dir>/nusa-2027a.pub.pem
```

- `--request` reads the Deployment ID and organization from the administrator's activation request; `--deployment`/`--org` set them
  directly. Known modules and features are checked; `--allow-unknown` exists only for licenses meant for a newer application version.
- Renewal keeps the license id and extends the term: `pnpm license renew --from NUSA-2027-0042.lic --key … --key-id … --expires 2028-12-31 --out …`
  (entitlements and limits are copied unless overridden).
- `inspect` decodes a file without verifying it; always use `verify` before sending.
- Keep a register of issued license ids, deployments and terms: the application cannot tell the vendor what it has issued.

## 3. Key rotation and retirement

1. Generate the new key (§1), add it to `PRODUCTION_KEYS`, release.
2. Issue new licenses and renewals with the new key.
3. Set `retiredAfter: '<ISO instant>'` on the old key in a later release: licenses issued with it before that instant stay valid,
   anything it signs afterwards is rejected.
4. Remove a key entirely only when everything it signed must stop working (key compromise). Installations then show the license
   as `INVALID` and run as Community until a license signed with a trusted key is activated.

Revocation: add the license id to `REVOKED_LICENSE_IDS` in the same file and release. Offline installations learn of revocations only
through such an update; there is no remote revocation.

## 4. Administrator tasks (self-hosted)

- **Activate / renew**: Workspace → Lisensi → *Aktifkan Lisensi Enterprise* (or *Perbarui Lisensi*). Copy the activation request,
  send it to the vendor, paste or upload the received `.lic`, *Periksa Lisensi*, then activate. Requires `licensing.manage`
  (system-admin by default). Every attempt, accepted or rejected, is recorded in the license history.
- **Backups**: the deployment id and installed licenses live in the database (`core_deployment`, `core_license_activations`). A normal
  PostgreSQL backup covers them; restoring it keeps the same deployment id and license.
- **Moving to a new server**: restore the database backup on the new server; the license moves with it. Run only one production copy
  per deployment id. A fresh installation (empty database) gets a new deployment id and needs a new license from the vendor.
- **Clock**: keep NTP running. Expiry is evaluated against the highest time the installation has seen; if the clock is set back, the
  license page warns and expiry is not extended. If the clock was set far into the future by mistake, the high-water mark stays there
  and licenses may appear expired early; contact the vendor for a reissue.
- **Expiry**: nothing is deleted or uninstalled. Enterprise modules stay installed with their data but refuse access (403
  `LICENSE_REQUIRED`) until a valid license is activated; Community modules continue normally. Lowered usage limits never deactivate
  users or companies; only new or reactivated ones are refused.

## 5. Production deployment requirements

- `NODE_ENV=production` (development keys are then ignored) and `LICENSE_DEV_KEYS_DIR` unset.
- At least one vendor key in `PRODUCTION_KEYS` before Enterprise licenses can be activated.
- Do not ship `tools/license-issuer` or any `*.pem` in images or installers (no Dockerfile exists yet; add both paths to
  `.dockerignore` when one is created).
- Database schema up to date (`pnpm db:push`; additive tables only).
- Multiple API instances share the database; each caches the verified license for up to 30 seconds, so an activation is visible on all
  instances within that time.

## 6. Threat model and limits

Signatures stop forged and altered licenses, licenses for other installations, replay of older artifacts, and edition overrides
through the database, environment or client. They cannot stop an operator who modifies the application code (Community is open
source), edits the trusted-key list, or controls the system clock; the clock high-water mark is a deterrent only. No DRM,
anti-debugging or hardware fingerprinting is used. License verification makes no network calls.
