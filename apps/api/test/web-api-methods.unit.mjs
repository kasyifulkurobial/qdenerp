// A web call must use the HTTP method its API route has. The contact, product and unit-of-measure edit screens called PUT on routes
// that only answer PATCH, so saving an edit failed with a 404; no suite noticed because the e2e suites call the API directly.
// Runs without a server:   node --test test/web-api-methods.unit.mjs
//
// Static check: every `apiClient.<method>('/path…')` in apps/web is matched to a controller route. A call is reported when no route
// of its method fits the path but a route of another method does. Path parts built at run time (`${x}`, `'…/' + id`) match any segment.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const apiSrc = path.resolve(here, '../src');
const webSrc = path.resolve(here, '../../web/src');

/** Calls known to be unreachable code or otherwise not a mismatch: file suffix and key. */
const KNOWN = {
  'features/purchase/api/purchase.service.ts DELETE /purchase/orders/:p': 'deleteOrder is not used by any screen (an order is cancelled, not deleted)',
};

const walk = (dir, out = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== 'node_modules' && e.name !== 'dist') walk(p, out);
    } else out.push(p);
  }
  return out;
};
const segments = (p) =>
  p
    .replace(/\?.*$/, '')
    .split('/')
    .filter(Boolean)
    .map((s) => (s.startsWith(':') || s.includes('${') ? ':p' : s));

const routes = [];
for (const f of walk(apiSrc).filter((f) => f.endsWith('.controller.ts'))) {
  const text = fs.readFileSync(f, 'utf8');
  const prefix = /@Controller\(\s*(?:'([^']*)'|"([^"]*)")?\s*\)/.exec(text);
  const base = prefix?.[1] ?? prefix?.[2] ?? '';
  for (const m of text.matchAll(/@(Get|Post|Put|Patch|Delete)\(\s*(?:'([^']*)'|"([^"]*)"|`([^`]*)`)?\s*\)/g)) {
    routes.push({ method: m[1].toUpperCase(), segs: segments(`${base}/${m[2] ?? m[3] ?? m[4] ?? ''}`) });
  }
}
// b may end with '**': the rest of the path is built at run time (one segment or several)
const fits = (a, b) => {
  const open = b[b.length - 1] === '**';
  const want = open ? b.slice(0, -1) : b;
  if (open ? a.length <= want.length : a.length !== want.length) return false;
  return want.every((s, i) => s === a[i] || s === ':p' || a[i] === ':p');
};

test('every web call uses the HTTP method of its API route', () => {
  assert.ok(routes.length > 300, `only ${routes.length} routes were read: the controllers were not found`);
  const found = [];
  let calls = 0;
  for (const f of walk(webSrc).filter((f) => /\.(ts|vue)$/.test(f))) {
    const text = fs.readFileSync(f, 'utf8');
    for (const m of text.matchAll(/apiClient\.(get|post|put|patch|delete)(?:<[^>]*>)?\(\s*([`'"])([^`'"]+)\2(\s*\+)?/g)) {
      let endpoint = m[3];
      if (!endpoint.startsWith('/')) continue;
      calls++;
      // '…/' + id + '…': the rest of the path is built at run time
      const segs = segments(endpoint);
      if (m[4] && endpoint.endsWith('/')) segs.push('**');
      const method = m[1].toUpperCase();
      if (routes.some((r) => r.method === method && fits(r.segs, segs))) continue;
      const others = [...new Set(routes.filter((r) => fits(r.segs, segs)).map((r) => r.method))];
      if (others.length === 0) continue; // a path the check cannot resolve (built from variables): not a method mismatch
      const key = `${path.relative(webSrc, f).replace(/\\/g, '/')} ${method} /${segs.join('/')}`;
      if (key in KNOWN) continue;
      found.push(`${key} (the API has ${others.join(', ')})`);
    }
  }
  assert.ok(calls > 300, `only ${calls} web calls were read`);
  assert.deepEqual(found, [], `web calls with a method the API route does not have:\n${found.join('\n')}`);
});
