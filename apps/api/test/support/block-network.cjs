// Preloaded into the API under test (node --require): every outbound connection attempted through Node is
// recorded in NET_BLOCK_LOG and refused, proving licensing works offline. Prisma's query engine opens its
// database connection natively (not through Node's net module), so the database stays reachable.
const fs = require('node:fs');
const net = require('node:net');
const tls = require('node:tls');
const http = require('node:http');
const https = require('node:https');
const dns = require('node:dns');

const log = process.env.NET_BLOCK_LOG;
function blocked(kind, target) {
  if (log) fs.appendFileSync(log, `${new Date().toISOString()} ${kind} ${JSON.stringify(target)}\n`);
  return new Error(`Outbound network blocked in licensing test (${kind})`);
}

const originalConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const opts = args[0];
  // Allow Node-internal IPC pipes (e.g. inspector); block TCP
  if (opts && typeof opts === 'object' && opts.path) return originalConnect.apply(this, args);
  throw blocked('net.connect', typeof opts === 'object' ? { host: opts.host, port: opts.port } : opts);
};
tls.connect = (...a) => { throw blocked('tls.connect', a[0]); };
for (const mod of [http, https]) {
  mod.request = (...a) => { throw blocked('http.request', String(a[0]?.href ?? a[0]?.host ?? a[0])); };
  mod.get = mod.request;
}
for (const fn of ['lookup', 'resolve', 'resolve4', 'resolve6']) dns[fn] = (host) => { throw blocked(`dns.${fn}`, host); };
globalThis.fetch = async (input) => { throw blocked('fetch', String(input)); };

// Marker proving the preload is active in this process
if (log) fs.appendFileSync(log, `# preload active pid=${process.pid}\n`);
