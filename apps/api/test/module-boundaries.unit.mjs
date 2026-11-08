// Architecture check: modules may only import modules their manifest depends on.
// Runs without a server:   node --test test/module-boundaries.unit.mjs
//
//  1. No inversion: a module must never import a module that (transitively) depends on it. A dependency that imports its
//     dependent turns the install order and the "cannot disable while used" rule upside down.
//  2. Every import of another module is declared in the manifest, as a dependency or as an optional dependency (an integration
//     that is guarded by "is the module installed" at run time). A new undeclared import fails the test: declare it, or reach the
//     other module through DomainEventsService / PostingHooksService (core/events), as AGENTS.md requires.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');
const modulesDir = path.join(src, 'modules');
const manifestsDir = path.join(src, 'core/modules/manifests');

/**
 * Hard and optional dependencies per manifest id. Every manifest is one top-level `export const … = {` object; its own id,
 * dependencies and optionalDependencies sit at two-space indentation (navigation entries are indented deeper).
 */
function manifestDependencies() {
  const hard = {};
  const optional = {};
  for (const file of fs.readdirSync(manifestsDir)) {
    const text = fs.readFileSync(path.join(manifestsDir, file), 'utf8');
    for (const chunk of text.split(/^export const [A-Za-z]+[^=\n]*= \{/m).slice(1)) {
      const id = /\n {2}id:\s*'([a-z-]+)'/.exec(chunk)?.[1];
      if (!id) continue;
      const list = (key) => [...(new RegExp(`\\n {2}${key}:\\s*\\[([^\\]]*)\\]`).exec(chunk)?.[1] ?? '').matchAll(/'([a-z-]+)'/g)].map((x) => x[1]);
      hard[id] = list('dependencies');
      optional[id] = list('optionalDependencies');
    }
  }
  return { hard, optional };
}

function tsFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) tsFiles(p, out);
    else if (p.endsWith('.ts')) out.push(p);
  }
  return out;
}

const folders = fs.readdirSync(modulesDir).filter((d) => fs.statSync(path.join(modulesDir, d)).isDirectory());
const idOf = (folder) => folder;
const folderOf = (id) => folders.find((f) => idOf(f) === id) ?? id;

function importEdges() {
  const edges = new Map(); // "a->b" -> files
  for (const from of folders) {
    for (const file of tsFiles(path.join(modulesDir, from))) {
      const text = fs.readFileSync(file, 'utf8');
      for (const m of text.matchAll(/from\s+'(?:\.\.\/)+([a-z-]+)\//g)) {
        const to = m[1];
        if (to === from || !folders.includes(to)) continue;
        const key = `${from}->${to}`;
        if (!edges.has(key)) edges.set(key, new Set());
        edges.get(key).add(path.basename(file));
      }
    }
  }
  return edges;
}

const { hard: manifests, optional: optionalOf } = manifestDependencies();
const dependsOn = (folder, seen = new Set()) => {
  for (const dep of manifests[idOf(folder)] ?? []) {
    const f = folderOf(dep);
    if (!seen.has(f)) {
      seen.add(f);
      dependsOn(f, seen);
    }
  }
  return seen;
};
const edges = importEdges();

test('no module imports a module that depends on it', () => {
  const inverted = [...edges.keys()].filter((key) => {
    const [from, to] = key.split('->');
    return dependsOn(to).has(from);
  });
  assert.deepEqual(inverted, [], `inverted dependencies (the importer is a dependency of the imported module): ${inverted.join(', ')}`);
});

test('every import of another module is declared in the manifest, as a dependency or an optional dependency', () => {
  const undeclared = [...edges.keys()].filter((key) => {
    const [from, to] = key.split('->');
    return !dependsOn(from).has(to) && !(optionalOf[idOf(from)] ?? []).includes(idOf(to));
  });
  assert.deepEqual(undeclared, [], `undeclared module imports: add the module to dependencies (it is required) or optionalDependencies (it is used only when installed) in the manifest, or reach it through core/events (hooks, events): ${undeclared.join(', ')}`);
});

test('optional dependencies name real modules, never the module itself or one it already depends on', () => {
  const ids = new Set(Object.keys(manifests));
  for (const [id, list] of Object.entries(optionalOf)) {
    for (const dep of list) {
      assert.ok(ids.has(dep), `${id}: optional dependency "${dep}" is not a registered module`);
      assert.notEqual(dep, id, `${id} lists itself as an optional dependency`);
      assert.ok(!(manifests[id] ?? []).includes(dep), `${id}: "${dep}" is both a dependency and an optional dependency`);
    }
  }
});

test('manifests are found: the check is not passing because nothing was parsed', () => {
  assert.ok(Object.keys(manifests).length >= 12, `only ${Object.keys(manifests).length} manifests were parsed`);
  assert.deepEqual(manifests.restaurant, ['pos', 'products']);
  assert.deepEqual(manifests.garment, ['products', 'sales', 'inventory']);
  assert.deepEqual(optionalOf.inventory?.sort(), ['invoicing', 'purchase']);
});
