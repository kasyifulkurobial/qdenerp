#!/usr/bin/env node
// Visual QA harness: drives an installed Chrome/Edge in headless mode over the DevTools protocol (no npm dependency),
// logs in through the API, opens routes at given viewports, saves screenshots and runs DOM probes.
//
//   node tools/ui-qa/shot.mjs <plan.json>
//   plan: { "out": "<dir>", "user"?: {email,password}, "shots": [ { "name", "path"?, "w"?, "h"?, "wait"?,
//            "actions"?: [{ "eval", "wait"? }], "probe"?: "tables"|"overflow"|"tabs"|"all", "eval"?: "<js>", "shot"?: false } ] }
//   env: QA_WEB (default http://localhost:3000), QA_API (default http://localhost:4000/api/v1), QA_CHROME (browser path)
//
// Use it against an isolated test stack; it only reads, except for what the plan's own "eval" steps do.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME =
  process.env.QA_CHROME ??
  ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
const WEB = process.env.QA_WEB ?? 'http://localhost:3000';
const API = process.env.QA_API ?? 'http://localhost:4000/api/v1';
const PORT = 9333;

/** DOM checks run in the page. Each returns plain JSON. */
export const PROBES = {
  // Every table: text-align of all cells, and whether header text starts where body text starts in each column
  tables: `(() => {
    const left = (cell) => { const r = document.createRange(); r.selectNodeContents(cell); const rects = [...r.getClientRects()].filter((x) => x.width > 0);
      return rects.length ? Math.min(...rects.map((x) => x.left)) : null; };
    const res = { tables: 0, cells: 0, nonLeft: [], drift: [] };
    for (const t of document.querySelectorAll('table')) {
      if (!t.offsetParent) continue;
      res.tables++;
      for (const c of t.querySelectorAll('th,td')) {
        res.cells++;
        const ta = getComputedStyle(c).textAlign;
        if (!['left', 'start', '-webkit-left'].includes(ta) && c.textContent.trim()) res.nonLeft.push(ta + ': ' + c.textContent.trim().slice(0, 30));
      }
      const head = t.tHead?.rows[t.tHead.rows.length - 1];
      const body = [...(t.tBodies[0]?.rows ?? [])].slice(0, 6);
      if (!head) continue;
      [...head.cells].forEach((h, i) => {
        if (h.colSpan > 1 || !h.textContent.trim()) return;
        const hx = left(h);
        for (const row of body) {
          const c = row.cells[i];
          if (!c || c.colSpan > 1 || row.cells.length !== head.cells.length || !c.textContent.trim()) continue;
          const bx = left(c);
          if (hx !== null && bx !== null && Math.abs(hx - bx) > 2) { res.drift.push(h.textContent.trim().slice(0, 24) + ' Δ' + Math.round(bx - hx) + 'px'); break; }
        }
      });
    }
    res.nonLeft = [...new Set(res.nonLeft)].slice(0, 12);
    return res;
  })()`,
  // Horizontal overflow of the page and of the workspace viewport
  overflow: `(() => { const v = document.querySelector('main'); return { page: document.documentElement.scrollWidth - innerWidth,
    main: v ? v.scrollWidth - v.clientWidth : null }; })()`,
  // Workspace tabs: which titles are truncated and whether each truncated one has a tooltip activator
  tabs: `(() => [...document.querySelectorAll('[data-qa="workspace-tab"]')].map((t) => { const s = t.querySelector('[data-qa="tab-title"]');
    return { title: t.getAttribute('data-title'), truncated: s ? s.scrollWidth > s.clientWidth : null, tooltip: t.getAttribute('data-truncated') === 'true',
      label: t.getAttribute('aria-label') }; }))()`,
};
PROBES.all = `({ tables: ${PROBES.tables}, overflow: ${PROBES.overflow} })`;

const plan = JSON.parse(readFileSync(process.argv[2], 'utf8'));
mkdirSync(plan.out, { recursive: true });
if (!CHROME) throw new Error('No Chrome/Edge found; set QA_CHROME.');
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'qa-chrome-'))}`, '--no-first-run', '--hide-scrollbars', '--force-device-scale-factor=1', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let ws;
for (let i = 0; i < 50 && !ws; i++) {
  try {
    const page = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((t) => t.type === 'page');
    if (page) ws = new WebSocket(page.webSocketDebuggerUrl);
  } catch {
    /* browser starting */
  }
  if (!ws) await sleep(200);
}
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let seq = 0;
const pending = new Map();
const errors = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) {
    pending.get(m.id)(m);
    pending.delete(m.id);
  } else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text);
  else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(m.params.entry.text);
});
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const i = ++seq;
    pending.set(i, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)));
    ws.send(JSON.stringify({ id: i, method, params }));
  });
async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}
await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');

const viewport = (w, h) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 });
await viewport(1440, 900);
await send('Page.navigate', { url: `${WEB}/login` });
await sleep(3000);
const user = plan.user ?? { email: 'admin@nusa.erp', password: 'Admin123!' };
console.log('login', await evaluate(`fetch('${API}/auth/login',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json'},body:JSON.stringify(${JSON.stringify(user)})}).then(r=>r.status)`));

const report = [];
for (const s of plan.shots) {
  await viewport(s.w ?? 1440, s.h ?? 900);
  if (s.path) {
    await send('Page.navigate', { url: `${WEB}${s.path}` });
    await sleep(s.wait ?? 3000);
  }
  for (const a of s.actions ?? []) {
    if (a.eval) await evaluate(a.eval);
    if (a.hover || a.click) {
      // Real pointer input (CSS :hover, tooltips) at the element's centre
      const sel = JSON.stringify(a.hover ?? a.click);
      const box = await evaluate(`(() => { const el = document.querySelector(${sel}); if (!el) return null; el.scrollIntoView({block:'nearest',inline:'nearest'}); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      if (!box) throw new Error(`no element ${sel}`);
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y });
      if (a.click) {
        await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
        await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 });
      }
    }
    if (a.focus) await evaluate(`document.querySelector(${JSON.stringify(a.focus)})?.focus()`);
    for (const key of a.keys ?? []) {
      // Keyboard input as the user types it (keydown/keyup on the focused element)
      const codes = { Tab: 9, Enter: 13, Escape: 27, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Delete: 46, Home: 36, End: 35 };
      const p = { key, code: key, windowsVirtualKeyCode: codes[key] ?? key.charCodeAt(0), nativeVirtualKeyCode: codes[key] ?? key.charCodeAt(0) };
      await send('Input.dispatchKeyEvent', { type: 'keyDown', ...p, ...(key.length === 1 ? { text: key } : {}) });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...p });
      await sleep(120);
    }
    await sleep(a.wait ?? 600);
  }
  const entry = { name: s.name, w: s.w ?? 1440, h: s.h ?? 900, url: await evaluate('location.pathname + location.search') };
  for (const [key, expr] of [['probe', s.probe ? PROBES[s.probe] : null], ['eval', s.eval]]) {
    if (!expr) continue;
    try {
      entry[key] = await evaluate(expr);
    } catch (e) {
      entry[key] = `ERR ${e.message}`;
    }
  }
  if (s.shot !== false) {
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(plan.out, `${s.name}.png`), Buffer.from(data, 'base64'));
  }
  entry.errors = errors.splice(0);
  report.push(entry);
  console.log(JSON.stringify(entry));
}
writeFileSync(join(plan.out, 'report.json'), JSON.stringify(report, null, 2));
ws.close();
chrome.kill();
process.exit(0);
