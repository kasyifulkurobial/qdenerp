import test from 'node:test';
import assert from 'node:assert/strict';
import { DependencyResolver } from '../dist/core/modules/dependency-resolver.js';

test('Nusa ERP Core — Dependency Resolver Unit Tests', async (t) => {
  await t.test('1. Rejects duplicate module IDs during checkDuplicateIds', () => {
    const duplicateManifests = [
      { id: 'sales', name: 'Sales A', version: '1.0.0', edition: 'community', dependencies: [] },
      { id: 'sales', name: 'Sales B', version: '1.0.0', edition: 'community', dependencies: [] },
    ];

    assert.throws(
      () => DependencyResolver.checkDuplicateIds(duplicateManifests),
      /Duplikasi ID module terdeteksi: "sales"/i,
    );
  });

  await t.test('2. Rejects invalid manifest without id or name', () => {
    assert.throws(
      () => DependencyResolver.validateManifest({ id: '', name: 'Sales', version: '1.0.0', edition: 'community', dependencies: [] }),
      /ID module wajib diisi/i,
    );

    assert.throws(
      () => DependencyResolver.validateManifest({ id: 'sales', name: '', version: '1.0.0', edition: 'community', dependencies: [] }),
      /Nama module wajib diisi/i,
    );
  });

  await t.test('3. Rejects self-dependency in validateManifest', () => {
    assert.throws(
      () => DependencyResolver.validateManifest({ id: 'selfie', name: 'Selfie', version: '1.0.0', edition: 'community', dependencies: ['selfie'] }),
      /tidak boleh bergantung pada dirinya sendiri/i,
    );
  });

  await t.test('4. Detects direct circular dependency (A -> B -> A)', () => {
    const catalog = new Map([
      ['modA', { id: 'modA', name: 'Module A', version: '1.0.0', edition: 'community', dependencies: ['modB'] }],
      ['modB', { id: 'modB', name: 'Module B', version: '1.0.0', edition: 'community', dependencies: ['modA'] }],
    ]);

    assert.throws(
      () => DependencyResolver.detectCycles(catalog),
      /Circular dependency detected: modA -> modB -> modA/i,
    );
  });

  await t.test('5. Detects indirect circular dependency (A -> B -> C -> A)', () => {
    const catalog = new Map([
      ['a', { id: 'a', name: 'A', version: '1.0.0', edition: 'community', dependencies: ['b'] }],
      ['b', { id: 'b', name: 'B', version: '1.0.0', edition: 'community', dependencies: ['c'] }],
      ['c', { id: 'c', name: 'C', version: '1.0.0', edition: 'community', dependencies: ['a'] }],
    ]);

    assert.throws(
      () => DependencyResolver.detectCycles(catalog),
      /Circular dependency detected: a -> b -> c -> a/i,
    );
  });

  await t.test('6. Resolves topological install plan correctly', () => {
    const catalog = new Map([
      ['contacts', { id: 'contacts', name: 'Contacts', version: '1.0.0', edition: 'community', dependencies: [] }],
      ['sales', { id: 'sales', name: 'Sales', version: '1.0.0', edition: 'community', dependencies: ['contacts'] }],
      ['analytics', { id: 'analytics', name: 'Analytics', version: '1.0.0', edition: 'enterprise', dependencies: ['sales'] }],
    ]);

    // Entitlement comes from the verified license as a predicate (Phase 15); Community entitles community modules only
    const community = (m) => m.edition === 'community';
    const licensed = () => true;

    // When installing analytics with none installed
    const plan1 = DependencyResolver.resolveInstallationPlan('analytics', new Set(), catalog, community);
    assert.deepEqual(plan1.dependenciesToInstall, ['contacts', 'sales', 'analytics']);
    assert.deepEqual(plan1.alreadyInstalledDependencies, []);
    assert.equal(plan1.canInstall, false, 'Community tenant cannot install Enterprise module');
    assert.equal(plan1.requiresEnterprise, true);
    assert.match(plan1.warnings[0], /hak modul "analytics"/);

    // When contacts is already installed
    const plan2 = DependencyResolver.resolveInstallationPlan('analytics', new Set(['contacts']), catalog, licensed);
    assert.deepEqual(plan2.dependenciesToInstall, ['sales', 'analytics']);
    assert.deepEqual(plan2.alreadyInstalledDependencies, ['contacts']);
    assert.equal(plan2.canInstall, true, 'Enterprise tenant can install');
  });

  await t.test('7. Enforces reverse dependency protection on deactivation', () => {
    const catalog = new Map([
      ['contacts', { id: 'contacts', name: 'Contacts', version: '1.0.0', edition: 'community', dependencies: [] }],
      ['sales', { id: 'sales', name: 'Sales', version: '1.0.0', edition: 'community', dependencies: ['contacts'] }],
    ]);

    // Contacts cannot be deactivated while Sales is active
    const blockers1 = DependencyResolver.checkReverseDependencies('contacts', new Set(['contacts', 'sales']), catalog);
    assert.equal(blockers1.length, 1);
    assert.equal(blockers1[0].id, 'sales');

    // Sales can be deactivated safely
    const blockers2 = DependencyResolver.checkReverseDependencies('sales', new Set(['contacts', 'sales']), catalog);
    assert.equal(blockers2.length, 0);
  });
});
