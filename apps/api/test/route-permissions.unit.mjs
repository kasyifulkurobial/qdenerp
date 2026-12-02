// Every HTTP handler of every controller declares who may call it: a permission decorator, @Public, or @Authenticated (any signed-in
// user). PermissionsGuard refuses a handler that declares nothing, so this scan catches a forgotten decorator before it ships.
//
//   node --test test/route-permissions.unit.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const files = [];
(function walk(d) {
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) walk(p);
    else if (n.endsWith('.controller.ts')) files.push(p);
  }
})(ROOT);

const DECLARES = /@(RequirePermissions|RequireAnyPermission|Public|Authenticated)\(/;

test('every handler of every guarded controller declares who may call it', () => {
  assert.ok(files.length >= 40, `controllers found: ${files.length}`);
  const open = [];
  for (const f of files) {
    // the health endpoints are the one controller outside AuthGuard/PermissionsGuard
    if (f.includes('health.controller')) continue;
    const lines = readFileSync(f, 'utf8').split('\n');
    const classLine = lines.findIndex((l) => /^export class /.test(l));
    const classLevel = DECLARES.test(lines.slice(0, classLine).join('\n'));
    for (let i = classLine; i < lines.length; i++) {
      if (!/^\s*@(Get|Post|Put|Patch|Delete)\b/.test(lines[i])) continue;
      let a = i;
      while (a > classLine && !/^\s*$/.test(lines[a - 1]) && !/^\s*}\s*$/.test(lines[a - 1])) a--;
      let b = i;
      while (b < lines.length && !/^\s*(async\s+)?[A-Za-z_]\w*\s*\(/.test(lines[b])) b++;
      if (!classLevel && !DECLARES.test(lines.slice(a, b + 1).join('\n'))) open.push(`${f.slice(ROOT.length + 1)}:${i + 1} ${lines[i].trim()}`);
    }
  }
  assert.deepEqual(open, [], `handlers that declare no permission:\n${open.join('\n')}`);
});

test('PermissionsGuard denies a handler without a declaration', () => {
  const guard = readFileSync(join(ROOT, 'core/auth/guards/permissions.guard.ts'), 'utf8');
  assert.match(guard, /AUTHENTICATED_KEY/);
  assert.match(guard, /declares no permission/);
});
