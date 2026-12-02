// Production bootstrap only creates what is missing: a restart or deploy must not overwrite what an administrator edited (company
// names that print on documents, unit rounding, pipeline stages) nor give a demoted administrator the role back.
//
//   DATABASE_URL=...nusa_erp_test node --test test/bootstrap-production.e2e.mjs   (after `npx nest build`)
import test from 'node:test';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import bootstrapModule from '../dist/core/bootstrap/bootstrap.service.js';

if (!/_test\b|_test\?/.test(process.env.DATABASE_URL || '')) {
  throw new Error('bootstrap-production.e2e.mjs refuses to run: DATABASE_URL must point to an isolated *_test database.');
}

const { BootstrapService } = bootstrapModule;
const prisma = new PrismaClient();
const TAG = Date.now().toString(36).slice(-5);

test('Production bootstrap is create-only', async () => {
  const tenant = await prisma.tenant.findUniqueOrThrow({ where: { slug: 'nusa-dev' } });
  const hq = await prisma.company.findUniqueOrThrow({ where: { tenantId_code: { tenantId: tenant.id, code: 'HQ' } } });
  const jkt = await prisma.company.findUniqueOrThrow({ where: { tenantId_code: { tenantId: tenant.id, code: 'JKT01' } } });
  const adminRole = await prisma.role.findFirstOrThrow({ where: { tenantId: tenant.id, code: 'system-admin' } });
  const pcs = await prisma.uom.findFirstOrThrow({ where: { tenantId: tenant.id, symbol: 'pcs' } });
  const stage = await prisma.crmStage.findFirstOrThrow({ where: { companyId: hq.id, name: 'Qualified' } });
  const before = { hqName: hq.name, pcsPrecision: pcs.roundingPrecision, stageSequence: stage.sequence };

  // a second administrator of JKT01 (the one who demotes the bootstrap administrator)
  const other = await prisma.user.create({ data: { tenantId: tenant.id, email: `other-admin-${TAG}@example.test`, fullName: 'Other Admin', passwordHash: 'x', isActive: true } });
  const otherMembership = await prisma.membership.create({ data: { tenantId: tenant.id, userId: other.id, companyId: jkt.id, isDefault: false, isActive: true } });
  await prisma.membershipRole.create({ data: { membershipId: otherMembership.id, roleId: adminRole.id } });
  const boot = await prisma.user.findUniqueOrThrow({ where: { tenantId_email: { tenantId: tenant.id, email: 'admin@nusa.erp' } } });
  const bootMembership = await prisma.membership.findUniqueOrThrow({ where: { userId_companyId: { userId: boot.id, companyId: jkt.id } } });

  const savedEnv = process.env.NODE_ENV;
  try {
    // administrator edits
    await prisma.company.update({ where: { id: hq.id }, data: { name: `PT Contoh Abadi ${TAG}` } });
    await prisma.uom.update({ where: { id: pcs.id }, data: { roundingPrecision: 0.01 } });
    await prisma.crmStage.update({ where: { id: stage.id }, data: { sequence: 99 } });
    // and demotes the bootstrap administrator in JKT01
    await prisma.membershipRole.deleteMany({ where: { membershipId: bootMembership.id, roleId: adminRole.id } });

    process.env.NODE_ENV = 'production';
    await new BootstrapService(prisma).bootstrapDevelopmentTenant();

    assert.equal((await prisma.company.findUniqueOrThrow({ where: { id: hq.id } })).name, `PT Contoh Abadi ${TAG}`, 'company name kept');
    assert.equal(Number((await prisma.uom.findUniqueOrThrow({ where: { id: pcs.id } })).roundingPrecision), 0.01, 'unit rounding kept');
    assert.equal((await prisma.crmStage.findUniqueOrThrow({ where: { id: stage.id } })).sequence, 99, 'pipeline stage kept');
    assert.equal(await prisma.membershipRole.count({ where: { membershipId: bootMembership.id, roleId: adminRole.id } }), 0, 'a demoted administrator does not get the role back');
  } finally {
    process.env.NODE_ENV = savedEnv;
    await prisma.company.update({ where: { id: hq.id }, data: { name: before.hqName } }).catch(() => {});
    await prisma.uom.update({ where: { id: pcs.id }, data: { roundingPrecision: before.pcsPrecision } }).catch(() => {});
    await prisma.crmStage.update({ where: { id: stage.id }, data: { sequence: before.stageSequence } }).catch(() => {});
    await prisma.membershipRole.upsert({ where: { membershipId_roleId: { membershipId: bootMembership.id, roleId: adminRole.id } }, update: {}, create: { membershipId: bootMembership.id, roleId: adminRole.id } }).catch(() => {});
    await prisma.membershipRole.deleteMany({ where: { membershipId: otherMembership.id } }).catch(() => {});
    await prisma.membership.deleteMany({ where: { id: otherMembership.id } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: other.id } }).catch(() => {});
    await prisma.$disconnect();
  }
});
