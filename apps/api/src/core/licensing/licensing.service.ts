import { ConflictException, HttpException, Injectable, Logger, OnModuleInit, UnprocessableEntityException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import {
  LICENSABLE_MODULES,
  LICENSE_ENTITLED_STATES,
  LICENSED_FEATURE_CATALOG,
  type LicenseActivationResultDto,
  type LicenseDeploymentDto,
  type LicenseDetailsDto,
  type LicenseEdition,
  type LicenseEntitlementsDto,
  type LicenseErrorCode,
  type LicenseHistoryPageDto,
  type LicenseInstallMode,
  type LicensePayload,
  type LicenseState,
  type LicenseStatusDto,
  type LicenseUsageDto,
  type LicenseVerificationDto,
  type LicenseWarningDto,
  type UsageLimitKey,
} from '@nusa-erp/core-manifest';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { BUNDLED_MANIFESTS } from '../modules/manifests';
import {
  LicenseVerificationError,
  assertDeployment,
  assertUsableNow,
  verifyLicenseArtifact,
  type TrustRegistry,
  type VerifiedLicense,
} from './license-verifier';
import { resolveTimeline } from './license-state';
import { loadTrustRegistry } from './trusted-keys';

const DEPLOYMENT_ROW = 'primary';
const SNAPSHOT_TTL_MS = 30_000;
const HIGH_WATER_PERSIST_MS = 60_000;
const CLOCK_ROLLBACK_TOLERANCE_MS = 5 * 60_000;
const CONFLICT_CODES: LicenseErrorCode[] = ['LICENSE_STALE', 'LICENSE_ALREADY_ACTIVE', 'LICENSE_ID_MISMATCH', 'LICENSE_RENEWAL_NOT_LATER', 'LICENSE_NOTHING_TO_RENEW'];
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export const ENTERPRISE_MODULES = BUNDLED_MANIFESTS.filter((m) => m.edition === 'enterprise');
const ENTERPRISE_MODULE_IDS = new Set(ENTERPRISE_MODULES.map((m) => m.id));
if (ENTERPRISE_MODULE_IDS.size !== LICENSABLE_MODULES.length || LICENSABLE_MODULES.some((id) => !ENTERPRISE_MODULE_IDS.has(id))) {
  throw new Error(`LICENSABLE_MODULES (${LICENSABLE_MODULES.join(', ')}) tidak sama dengan manifest edisi enterprise (${[...ENTERPRISE_MODULE_IDS].join(', ')}).`);
}

export const USAGE_LABELS: Record<UsageLimitKey, string> = { maxActiveUsers: 'Pengguna aktif', maxCompanies: 'Perusahaan aktif' };

/** What a payload grants in this version: known enterprise modules and their features; the rest grants nothing. */
function grantsOf(payload: LicensePayload) {
  const modules = payload.entitlements.modules.filter((m) => ENTERPRISE_MODULE_IDS.has(m));
  const features = payload.entitlements.features.filter((f) => LICENSED_FEATURE_CATALOG.some((c) => c.key === f && modules.includes(c.moduleId)));
  const unrecognized = [
    ...payload.entitlements.modules.filter((m) => !modules.includes(m)),
    ...payload.entitlements.features.filter((f) => !features.includes(f)),
  ];
  return { modules, features, unrecognized };
}

interface StoredLicense {
  activationId: string;
  activatedAt: Date;
  activatedBy: string | null;
  verified: VerifiedLicense | null;
  problem: { code: LicenseErrorCode; message: string } | null;
}

interface Snapshot {
  deploymentId: string;
  deploymentCreatedAt: Date;
  stored: StoredLicense | null;
  loadedAt: number;
}

/** Resolved license facts at one instant: the single input of every entitlement decision. */
export interface LicenseEvaluation {
  deploymentId: string;
  state: LicenseState;
  edition: LicenseEdition;
  entitled: boolean;
  modules: Set<string>;
  features: Set<string>;
  limits: Record<UsageLimitKey, number | null>;
  stored: StoredLicense | null;
  payload: LicensePayload | null;
  graceEndsAt: number | null;
  daysRemaining: number | null;
  graceDaysRemaining: number | null;
  unrecognized: string[];
  clockRollback: boolean;
  now: number;
}

export interface LicensingActor {
  userId: string;
  tenantId: string;
  ipAddress?: string | null;
  userAgent?: string | null;
}

function generateDeploymentId(): string {
  // 15 random bytes = 120 bits = 24 base32 characters
  const bytes = randomBytes(15);
  let bits = 0;
  let value = 0;
  let out = '';
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += CROCKFORD[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  return `NUSA-${out.match(/.{6}/g)!.join('-')}`;
}

/** Maps a verification/activation failure to the HTTP layer with its license error code. */
export function licenseHttpError(e: LicenseVerificationError): HttpException {
  const body = { message: e.details?.length ? e.details : e.message, error: e.code };
  return CONFLICT_CODES.includes(e.code) ? new ConflictException(body) : new UnprocessableEntityException(body);
}

@Injectable()
export class LicensingService implements OnModuleInit {
  private readonly logger = new Logger(LicensingService.name);
  private registry!: TrustRegistry;
  private snapshot: Snapshot | null = null;
  private highWater = 0;
  private persistedHighWater = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async onModuleInit() {
    this.registry = loadTrustRegistry();
    const snap = await this.load();
    const ev = this.evaluate(snap);
    this.logger.log(`Deployment ${snap.deploymentId}: edisi ${ev.edition}, status lisensi ${ev.state}.`);
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Snapshot & evaluation
  // -------------------------------------------------------------------------------------------------------------------

  /** Drops the cached snapshot so the next read re-verifies the stored artifact (after activation/renewal). */
  invalidate() {
    this.snapshot = null;
  }

  private async ensureDeployment() {
    const existing = await this.prisma.deployment.findUnique({ where: { id: DEPLOYMENT_ROW } });
    if (existing) return existing;
    try {
      const created = await this.prisma.deployment.create({ data: { id: DEPLOYMENT_ROW, deploymentId: generateDeploymentId() } });
      this.logger.log(`Identitas deployment baru dibuat: ${created.deploymentId}`);
      return created;
    } catch (e) {
      // Another instance created it concurrently
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        return this.prisma.deployment.findUniqueOrThrow({ where: { id: DEPLOYMENT_ROW } });
      }
      throw e;
    }
  }

  private async load(): Promise<Snapshot> {
    const dep = await this.ensureDeployment();
    const highWater = dep.clockHighWaterAt?.getTime() ?? 0;
    this.persistedHighWater = Math.max(this.persistedHighWater, highWater);
    this.highWater = Math.max(this.highWater, highWater);

    let stored: StoredLicense | null = null;
    if (dep.activeLicenseActivationId) {
      const row = await this.prisma.licenseActivation.findUnique({
        where: { id: dep.activeLicenseActivationId },
        include: { activatedBy: { select: { fullName: true } } },
      });
      if (row) {
        stored = { activationId: row.id, activatedAt: row.activatedAt, activatedBy: row.activatedBy?.fullName ?? null, verified: null, problem: null };
        // Reuse a previous verification only if the artifact bytes are unchanged
        const prev = this.snapshot?.stored;
        if (prev?.activationId === row.id && prev.verified?.artifactHash === row.artifactHash && prev.verified.artifact === row.artifact) {
          stored.verified = prev.verified;
        } else {
          try {
            const verified = verifyLicenseArtifact(row.artifact, this.registry);
            assertDeployment(verified.payload, dep.deploymentId);
            stored.verified = verified;
          } catch (e) {
            if (!(e instanceof LicenseVerificationError)) throw e;
            stored.problem = { code: e.code, message: e.message };
            this.logger.warn(`Lisensi tersimpan ditolak (${e.code}): ${e.message}`);
          }
        }
      }
    }
    this.snapshot = { deploymentId: dep.deploymentId, deploymentCreatedAt: dep.createdAt, stored, loadedAt: Date.now() };
    return this.snapshot;
  }

  private async current(): Promise<Snapshot> {
    if (this.snapshot && Date.now() - this.snapshot.loadedAt < SNAPSHOT_TTL_MS) return this.snapshot;
    return this.load();
  }

  /** Wall clock, never earlier than the highest time this deployment has observed. */
  private clock(): { now: number; rollback: boolean } {
    const system = Date.now();
    const rollback = system < this.highWater - CLOCK_ROLLBACK_TOLERANCE_MS;
    this.highWater = Math.max(this.highWater, system);
    if (this.highWater - this.persistedHighWater >= HIGH_WATER_PERSIST_MS) {
      const value = this.highWater;
      this.persistedHighWater = value;
      // Only ever moves forward, also across instances. Typed Prisma call on purpose: a raw Date parameter would be
      // shifted by the session time zone when written into the timestamp column.
      const at = new Date(value);
      this.prisma.deployment
        .updateMany({ where: { id: DEPLOYMENT_ROW, OR: [{ clockHighWaterAt: null }, { clockHighWaterAt: { lt: at } }] }, data: { clockHighWaterAt: at } })
        .catch((e: Error) => this.logger.warn(`Gagal menyimpan penanda waktu lisensi: ${e.message}`));
    }
    if (rollback) this.logger.warn('Jam sistem mundur dibandingkan waktu tertinggi yang pernah tercatat; masa berlaku lisensi dihitung dari waktu tertinggi.');
    return { now: this.highWater, rollback };
  }

  private evaluate(snap: Snapshot): LicenseEvaluation {
    const { now, rollback } = this.clock();
    const base: LicenseEvaluation = {
      deploymentId: snap.deploymentId,
      state: 'COMMUNITY',
      edition: 'COMMUNITY',
      entitled: false,
      modules: new Set(),
      features: new Set(),
      limits: { maxActiveUsers: null, maxCompanies: null },
      stored: snap.stored,
      payload: null,
      graceEndsAt: null,
      daysRemaining: null,
      graceDaysRemaining: null,
      unrecognized: [],
      clockRollback: rollback,
      now,
    };
    if (!snap.stored) return base;
    const verified = snap.stored.verified;
    if (!verified) return { ...base, state: snap.stored.problem?.code === 'LICENSE_REVOKED' ? 'REVOKED' : 'INVALID' };

    const payload = verified.payload;
    const t = resolveTimeline(payload, now);
    const entitled = LICENSE_ENTITLED_STATES.includes(t.state);
    const { modules, features, unrecognized } = grantsOf(payload);
    return {
      ...base,
      state: t.state,
      edition: entitled ? 'ENTERPRISE' : 'COMMUNITY',
      entitled,
      modules: new Set(entitled ? modules : []),
      features: new Set(entitled ? features : []),
      limits: entitled
        ? { maxActiveUsers: payload.usageLimits.maxActiveUsers ?? null, maxCompanies: payload.usageLimits.maxCompanies ?? null }
        : base.limits,
      payload,
      graceEndsAt: t.graceEndsAt,
      daysRemaining: t.daysRemaining,
      graceDaysRemaining: t.graceDaysRemaining,
      unrecognized,
    };
  }

  /** Current license evaluation; dates are re-evaluated on every call, the verified artifact is cached briefly. */
  async evaluation(): Promise<LicenseEvaluation> {
    return this.evaluate(await this.current());
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Read models
  // -------------------------------------------------------------------------------------------------------------------

  async entitlements(): Promise<LicenseEntitlementsDto> {
    const ev = await this.evaluation();
    return { edition: ev.edition, state: ev.state, modules: [...ev.modules], features: [...ev.features] };
  }

  private details(payload: LicensePayload): LicenseDetailsDto {
    return {
      licenseId: payload.licenseId,
      licensedOrganization: payload.licensedOrganization,
      edition: payload.edition,
      deploymentId: payload.deploymentId,
      keyId: payload.keyId,
      issuedAt: payload.issuedAt,
      validFrom: payload.validFrom,
      expiresAt: payload.expiresAt,
      gracePeriodDays: payload.gracePeriodDays,
      graceEndsAt: new Date(Date.parse(payload.expiresAt) + payload.gracePeriodDays * 86_400_000).toISOString(),
      modules: payload.entitlements.modules,
      features: payload.entitlements.features,
      unrecognized: grantsOf(payload).unrecognized,
      usageLimits: payload.usageLimits,
    };
  }

  private async counts(): Promise<Record<UsageLimitKey, number>> {
    const [maxActiveUsers, maxCompanies] = await Promise.all([
      this.prisma.user.count({ where: { isActive: true } }),
      this.prisma.company.count({ where: { isActive: true } }),
    ]);
    return { maxActiveUsers, maxCompanies };
  }

  /** Active, deployment-wide resource counts that usage limits are measured against. */
  countUsage(tx: Prisma.TransactionClient, key: UsageLimitKey): Promise<number> {
    return key === 'maxActiveUsers' ? tx.user.count({ where: { isActive: true } }) : tx.company.count({ where: { isActive: true } });
  }

  async status(tenantId: string): Promise<LicenseStatusDto> {
    const ev = await this.evaluation();
    const [counts, installs] = await Promise.all([
      this.counts(),
      this.prisma.moduleInstallation.findMany({ where: { tenantId, moduleId: { in: ENTERPRISE_MODULES.map((m) => m.id) }, status: 'INSTALLED' }, select: { moduleId: true } }),
    ]);
    const installed = new Set(installs.map((i) => i.moduleId));
    const warnings: LicenseWarningDto[] = [];
    const fmt = (ms: number) => new Date(ms).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' });

    if (ev.payload) {
      const expires = Date.parse(ev.payload.expiresAt);
      if (ev.state === 'EXPIRING') warnings.push({ code: 'EXPIRING', message: `Lisensi berakhir pada ${fmt(expires)} (${ev.daysRemaining} hari lagi). Hubungi penerbit lisensi untuk perpanjangan.` });
      if (ev.state === 'GRACE_PERIOD') {
        warnings.push({ code: 'GRACE_PERIOD', message: `Lisensi telah berakhir. Fitur Enterprise tetap tersedia selama masa tenggang hingga ${fmt(ev.graceEndsAt!)} (${ev.graceDaysRemaining} hari lagi).` });
      }
      if (ev.state === 'EXPIRED') warnings.push({ code: 'EXPIRED', message: 'Lisensi Enterprise telah berakhir. Instalasi berjalan sebagai Community; data modul Enterprise tetap tersimpan dan dapat digunakan kembali setelah lisensi diperpanjang.' });
      if (ev.state === 'INVALID') warnings.push({ code: 'INVALID', message: `Lisensi belum berlaku hingga ${fmt(Date.parse(ev.payload.validFrom))}.` });
      if (ev.unrecognized.length) warnings.push({ code: 'UNRECOGNIZED_ENTITLEMENTS', message: `Hak berikut tidak dikenali versi ini dan tidak berlaku: ${ev.unrecognized.join(', ')}.` });
    } else if (ev.stored?.problem) {
      warnings.push({ code: ev.state === 'REVOKED' ? 'REVOKED' : 'INVALID', message: `${ev.stored.problem.message} Instalasi berjalan sebagai Community.` });
    }
    for (const key of Object.keys(USAGE_LABELS) as UsageLimitKey[]) {
      const limit = ev.limits[key];
      if (limit !== null && counts[key] > limit) {
        warnings.push({ code: 'OVER_LIMIT', message: `${USAGE_LABELS[key]}: ${counts[key]} dari batas ${limit}. Data tetap tersimpan; penambahan baru diblokir sampai jumlahnya di bawah batas.` });
      }
    }
    if (ev.clockRollback) warnings.push({ code: 'CLOCK_ROLLBACK', message: 'Jam server lebih mundur dari waktu tertinggi yang pernah tercatat. Periksa sinkronisasi waktu (NTP) server.' });

    return {
      edition: ev.edition,
      state: ev.state,
      deploymentId: ev.deploymentId,
      license:
        ev.payload && ev.stored
          ? { ...this.details(ev.payload), activatedAt: ev.stored.activatedAt.toISOString(), activatedBy: ev.stored.activatedBy }
          : null,
      problem: ev.stored?.problem ?? null,
      daysRemaining: ev.daysRemaining,
      graceDaysRemaining: ev.graceDaysRemaining,
      enterpriseModules: ENTERPRISE_MODULES.map((m) => ({ id: m.id, name: m.name, entitled: ev.modules.has(m.id), installed: installed.has(m.id) })),
      enterpriseFeatures: LICENSED_FEATURE_CATALOG.map((f) => ({ ...f, entitled: ev.features.has(f.key) })),
      warnings,
      checkedAt: new Date(ev.now).toISOString(),
    };
  }

  async usage(): Promise<LicenseUsageDto> {
    const [ev, counts] = await Promise.all([this.evaluation(), this.counts()]);
    return {
      scope: 'DEPLOYMENT',
      limitsApply: ev.entitled,
      items: (Object.keys(USAGE_LABELS) as UsageLimitKey[]).map((key) => {
        const limit = ev.limits[key];
        return {
          key,
          label: USAGE_LABELS[key],
          used: counts[key],
          limit,
          remaining: limit === null ? null : Math.max(0, limit - counts[key]),
          overLimit: limit !== null && counts[key] > limit,
        };
      }),
    };
  }

  async deployment(tenantId: string): Promise<LicenseDeploymentDto> {
    const [snap, ev, counts, tenant] = await Promise.all([
      this.current(),
      this.evaluation(),
      this.counts(),
      this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } }),
    ]);
    const request = [
      'NUSA ERP - PERMINTAAN AKTIVASI LISENSI',
      `Deployment ID: ${snap.deploymentId}`,
      `Organisasi: ${tenant?.name ?? '-'}`,
      `Dibuat: ${new Date().toISOString()}`,
      `Pengguna aktif: ${counts.maxActiveUsers}`,
      `Perusahaan aktif: ${counts.maxCompanies}`,
      `Lisensi saat ini: ${ev.payload ? `${ev.payload.licenseId} (berakhir ${ev.payload.expiresAt})` : '-'}`,
    ].join('\n');
    return { deploymentId: snap.deploymentId, createdAt: snap.deploymentCreatedAt.toISOString(), activationRequest: request };
  }

  async history(tenantId: string, page: number, pageSize: number, action?: string): Promise<LicenseHistoryPageDto> {
    const where: Prisma.AuditLogWhereInput = { tenantId, action: action ? action : { startsWith: 'LICENSE_' } };
    const [rows, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        orderBy: { timestamp: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { user: { select: { fullName: true } } },
      }),
      this.prisma.auditLog.count({ where }),
    ]);
    return {
      items: rows.map((r) => {
        const p = (r.payload ?? {}) as Record<string, unknown>;
        return {
          id: r.id,
          action: r.action,
          timestamp: r.timestamp.toISOString(),
          actorName: r.user?.fullName ?? null,
          licenseId: typeof p.licenseId === 'string' ? p.licenseId : null,
          summary: typeof p.summary === 'string' ? p.summary : '',
        };
      }),
      total,
      page,
      pageSize,
    };
  }

  // -------------------------------------------------------------------------------------------------------------------
  // Verification, activation, renewal
  // -------------------------------------------------------------------------------------------------------------------

  /** A verified artifact may be installed only on this deployment and only while it is valid now. */
  private assertInstallable(payload: LicensePayload, deploymentId: string, now: number): void {
    assertDeployment(payload, deploymentId);
    assertUsableNow(payload, now);
  }

  /** Decides how a verified artifact relates to the installed one; throws when it must not replace it. */
  private decide(next: VerifiedLicense, current: VerifiedLicense | null, requested: 'activate' | 'renew'): LicenseInstallMode {
    if (!current) {
      if (requested === 'renew') throw new LicenseVerificationError('LICENSE_NOTHING_TO_RENEW', 'Belum ada lisensi aktif yang valid untuk diperpanjang. Gunakan Aktivasi.');
      return 'ACTIVATE';
    }
    const cur = current.payload;
    const nxt = next.payload;
    if (next.artifactHash === current.artifactHash) throw new LicenseVerificationError('LICENSE_ALREADY_ACTIVE', 'Lisensi ini sudah terpasang.');
    if (Date.parse(nxt.issuedAt) <= Date.parse(cur.issuedAt)) {
      throw new LicenseVerificationError('LICENSE_STALE', `Lisensi ini diterbitkan ${nxt.issuedAt}, tidak lebih baru dari lisensi terpasang (${cur.issuedAt}). Lisensi lama tidak dapat menggantikan yang lebih baru.`);
    }
    const sameId = nxt.licenseId === cur.licenseId;
    const extends_ = Date.parse(nxt.expiresAt) > Date.parse(cur.expiresAt);
    if (requested === 'renew') {
      if (!sameId) throw new LicenseVerificationError('LICENSE_ID_MISMATCH', `Perpanjangan harus untuk lisensi ${cur.licenseId}, bukan ${nxt.licenseId}. Gunakan Aktivasi untuk mengganti lisensi.`);
      if (!extends_) throw new LicenseVerificationError('LICENSE_RENEWAL_NOT_LATER', `Perpanjangan harus berakhir setelah ${cur.expiresAt}.`);
    }
    return sameId && extends_ ? 'RENEW' : 'REPLACE';
  }

  async verify(input: string): Promise<LicenseVerificationDto> {
    const snap = await this.current();
    const { now } = this.clock();
    let verified: VerifiedLicense | null = null;
    try {
      verified = verifyLicenseArtifact(input, this.registry);
      this.assertInstallable(verified.payload, snap.deploymentId, now);
      const mode = this.decide(verified, snap.stored?.verified ?? null, 'activate');
      return { valid: true, mode, license: this.details(verified.payload), error: null };
    } catch (e) {
      if (!(e instanceof LicenseVerificationError)) throw e;
      // Details of an authentic license are shown even when it cannot be installed (e.g. stale or wrong deployment)
      return {
        valid: false,
        mode: null,
        license: verified ? this.details(verified.payload) : null,
        error: { code: e.code, message: e.message, ...(e.details ? { details: e.details } : {}) },
      };
    }
  }

  /**
   * Installs a license atomically. The deployment row is locked, the installed artifact re-verified and the
   * replacement rules applied inside the transaction; on any failure the previous license stays active.
   */
  async install(actor: LicensingActor, input: string, requested: 'activate' | 'renew'): Promise<LicenseActivationResultDto> {
    const snap = await this.current();
    const { now } = this.clock();
    let mode: LicenseInstallMode;
    let payload: LicensePayload;
    try {
      const next = verifyLicenseArtifact(input, this.registry);
      this.assertInstallable(next.payload, snap.deploymentId, now);
      payload = next.payload;
      mode = await this.prisma.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<Array<{ active: string | null }>>`SELECT "activeLicenseActivationId" AS active FROM core_deployment WHERE id = ${DEPLOYMENT_ROW} FOR UPDATE`;
        const activeId = locked[0]?.active ?? null;
        const currentRow = activeId ? await tx.licenseActivation.findUnique({ where: { id: activeId } }) : null;
        let current: VerifiedLicense | null = null;
        if (currentRow) {
          try {
            current = verifyLicenseArtifact(currentRow.artifact, this.registry);
            assertDeployment(current.payload, snap.deploymentId);
          } catch (e) {
            if (!(e instanceof LicenseVerificationError)) throw e;
            current = null; // an invalid installed license does not block a valid one
          }
        }
        const decided = this.decide(next, current, requested);
        const row = await tx.licenseActivation.create({
          data: {
            deploymentId: payload.deploymentId,
            licenseId: payload.licenseId,
            edition: payload.edition,
            keyId: payload.keyId,
            licensedOrganization: payload.licensedOrganization,
            artifact: next.artifact,
            artifactHash: next.artifactHash,
            issuedAt: new Date(payload.issuedAt),
            validFrom: new Date(payload.validFrom),
            expiresAt: new Date(payload.expiresAt),
            gracePeriodDays: payload.gracePeriodDays,
            mode: decided,
            activatedById: actor.userId,
            tenantId: actor.tenantId,
          },
        });
        if (currentRow) await tx.licenseActivation.update({ where: { id: currentRow.id }, data: { supersededAt: new Date() } });
        await tx.deployment.update({ where: { id: DEPLOYMENT_ROW }, data: { activeLicenseActivationId: row.id } });
        // Written in the same transaction so the history can never disagree with the installed license
        await tx.auditLog.create({
          data: {
            tenantId: actor.tenantId,
            userId: actor.userId,
            action: decided === 'RENEW' ? 'LICENSE_RENEWED' : decided === 'REPLACE' ? 'LICENSE_REPLACED' : 'LICENSE_ACTIVATED',
            entity: 'LicenseActivation',
            entityId: row.id,
            payload: {
              licenseId: payload.licenseId,
              previousLicenseId: currentRow?.licenseId ?? null,
              keyId: payload.keyId,
              expiresAt: payload.expiresAt,
              modules: payload.entitlements.modules,
              features: payload.entitlements.features,
              usageLimits: payload.usageLimits,
              summary: `${decided === 'RENEW' ? 'Perpanjangan' : decided === 'REPLACE' ? 'Penggantian' : 'Aktivasi'} ${payload.licenseId} untuk ${payload.licensedOrganization}, berlaku hingga ${payload.expiresAt.slice(0, 10)}`,
            },
            ipAddress: actor.ipAddress ?? null,
            userAgent: actor.userAgent?.slice(0, 500) ?? null,
          },
        });
        return decided;
      });
    } catch (e) {
      if (!(e instanceof LicenseVerificationError)) throw e;
      await this.audit.log({
        tenantId: actor.tenantId,
        userId: actor.userId,
        action: 'LICENSE_ACTIVATION_REJECTED',
        entity: 'LicenseActivation',
        payload: { requested, code: e.code, summary: `${requested === 'renew' ? 'Perpanjangan' : 'Aktivasi'} ditolak: ${e.message}` },
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      });
      throw licenseHttpError(e);
    }

    this.invalidate();
    const message =
      mode === 'RENEW'
        ? `Lisensi ${payload.licenseId} diperpanjang hingga ${payload.expiresAt.slice(0, 10)}.`
        : mode === 'REPLACE'
          ? `Lisensi diganti dengan ${payload.licenseId}.`
          : `Lisensi Enterprise ${payload.licenseId} berhasil diaktifkan.`;
    return { mode, message, status: await this.status(actor.tenantId) };
  }
}
