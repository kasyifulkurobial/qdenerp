// Demo data for the CRM screens (reports, pipeline, activities, plans). Idempotent: everything it creates is named "Demo ..."
// (contacts, teams, tags, campaigns, users, records, plans) and is looked up by that name before it is created, so a second run
// creates nothing twice.
//
// Everything goes through the HTTP API (services, validation, audit log). The only direct database access is a Prisma update
// of createdAt / dateStageChange / dateClosed on the records created by THIS run: the API stamps "now" on those and the
// analysis screens need ages spread over several months.
//
//   cd apps/api
//   # isolated test API + database (see docs/phase-10-inventory-plan.md section 9):
//   DATABASE_URL=...nusa_erp_test API_URL=http://127.0.0.1:4110/api/v1 node test/_seed-crm-demo.mjs
//   # dev API (4000) and the dev database from apps/api/.env:
//   node test/_seed-crm-demo.mjs
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

const API = (process.env.API_URL || 'http://127.0.0.1:4000/api/v1').replace(/\/$/, '');
const dbName = (process.env.DATABASE_URL || '').replace(/^.*\/([^/?]+)(\?.*)?$/, '$1');
console.log(`Seeding CRM demo data via ${API} (database ${dbName || '?'})`);
const prisma = new PrismaClient();

const DAY = 86_400_000;
const NOW = Date.now();
const dayOffset = (n) => new Date(NOW + n * DAY).toISOString().slice(0, 10);
const stats = {};
const bump = (k, n = 1) => { stats[k] = (stats[k] ?? 0) + n; };
const skipped = {};
const skip = (k) => { skipped[k] = (skipped[k] ?? 0) + 1; };

// Small deterministic generator: the same demo data on every run and every database
let seed = 20261205;
const rnd = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const between = (a, b) => a + Math.floor(rnd() * (b - a + 1));

let token = '';
async function api(method, path, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = text;
  try { data = JSON.parse(text); } catch { /* keep text */ }
  return { status: res.status, data };
}
const must = async (method, path, body, what) => {
  const r = await api(method, path, body);
  if (r.status < 200 || r.status >= 300) throw new Error(`${what ?? `${method} ${path}`}: HTTP ${r.status} ${JSON.stringify(r.data).slice(0, 400)}`);
  return r.data;
};
const rows = (d) => (Array.isArray(d) ? d : d?.data ?? []);
async function listAll(path) {
  const out = [];
  for (let page = 1; page < 50; page++) {
    const d = await must('GET', `${path}${path.includes('?') ? '&' : '?'}limit=100&page=${page}`, undefined, `list ${path}`);
    out.push(...rows(d));
    if (!d?.meta || page >= d.meta.totalPages) break;
  }
  return out;
}

async function main() {
  const login = await must('POST', '/auth/login', { email: 'admin@nusa.erp', password: 'Admin123!' }, 'login');
  token = login.token;
  const hq = login.session.activeCompany.id;
  const adminId = login.session.user?.id ?? login.session.userId;
  console.log(`Company ${login.session.activeCompany.code ?? hq}`);

  // ---------------------------------------------------------------- salespeople (HQ has only the admin)
  const demoUsers = [
    { email: 'demo.rina@nusa.erp', fullName: 'Demo - Rina Wijaya' },
    { email: 'demo.agus@nusa.erp', fullName: 'Demo - Agus Prasetyo' },
    { email: 'demo.dewi@nusa.erp', fullName: 'Demo - Dewi Lestari' },
  ];
  const existingUsers = rows(await must('GET', '/users'));
  const sales = [{ id: adminId, name: 'Budi Pratama' }];
  for (const u of demoUsers) {
    let found = existingUsers.find((x) => x.email === u.email);
    if (!found) {
      found = await must('POST', '/users', { ...u, password: 'Demo123!', companyIds: [hq], roleCodes: ['employee'] }, `user ${u.email}`);
      bump('users');
    } else skip('users');
    sales.push({ id: found.id, name: u.fullName });
  }
  const [adminU, rina, agus, dewi] = sales;

  // ---------------------------------------------------------------- teams
  const teamDefs = [
    { name: 'Demo - Tim Korporat', leader: rina, members: [rina, adminU] },
    { name: 'Demo - Tim UMKM dan Retail', leader: agus, members: [agus, dewi] },
    { name: 'Demo - Tim Pemerintah dan Proyek', leader: dewi, members: [dewi, adminU, agus] },
  ];
  const existingTeams = rows(await must('GET', '/sales-teams?includeInactive=true'));
  const teams = [];
  for (const [i, def] of teamDefs.entries()) {
    let team = existingTeams.find((t) => t.name === def.name);
    if (!team) {
      team = await must('POST', '/sales-teams', { name: def.name, leaderId: def.leader.id, memberIds: def.members.map((m) => m.id), invoicingTarget: 150_000_000 * (i + 1), sequence: 20 + i }, `team ${def.name}`);
      bump('teams');
    } else skip('teams');
    teams.push({ id: team.id, name: def.name, members: def.members });
  }

  // ---------------------------------------------------------------- tags, campaigns, sources, lost reasons, stages
  const tagNames = ['Demo', 'Demo - Korporat', 'Demo - UMKM', 'Demo - Pemerintah', 'Demo - Retail', 'Demo - Prioritas', 'Demo - Renewal', 'Demo - Referral'];
  const existingTags = rows(await must('GET', '/tags'));
  const tagColors = ['#8FAF9D', '#5B7C99', '#C98F4B', '#8C6A9E', '#4F8A8B', '#B5524A', '#6B8E4E', '#7A7F85'];
  const tags = {};
  for (const [i, name] of tagNames.entries()) {
    let t = existingTags.find((x) => x.name === name);
    if (!t) { t = await must('POST', '/tags', { name, colorHex: tagColors[i] }, `tag ${name}`); bump('tags'); } else skip('tags');
    tags[name] = t.id;
  }

  const campaignNames = ['Demo - Promo Akhir Tahun', 'Demo - Webinar Digitalisasi UMKM', 'Demo - Pameran Industri Jakarta'];
  const existingCampaigns = rows(await must('GET', '/utm/campaigns?includeInactive=true'));
  const campaigns = [];
  for (const name of campaignNames) {
    let c = existingCampaigns.find((x) => x.name === name);
    if (!c) { c = await must('POST', '/utm/campaigns', { name }, `campaign ${name}`); bump('campaigns'); } else skip('campaigns');
    campaigns.push(c.id);
  }
  const existingSources = rows(await must('GET', '/utm/sources?includeInactive=true'));
  const sourceDefs = ['Website', 'Referral', 'Pameran', 'Cold Call', 'Instagram', 'WhatsApp', 'LinkedIn', 'Newsletter'];
  const sources = {};
  for (const name of sourceDefs) {
    let s = existingSources.find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (!s) { s = await must('POST', '/utm/sources', { name: `${name}` }, `source ${name}`); bump('sources'); }
    sources[name] = { id: s.id, name: s.name };
  }

  const lostReasonDefs = ['Too Expensive', 'Competitor Advantage', 'Budget Canceled', 'Lack of Features', 'No Response / Ghosted'];
  const existingReasons = rows(await must('GET', '/crm-lost-reasons?includeInactive=true'));
  const lostReasons = [];
  for (const name of lostReasonDefs) {
    let lr = existingReasons.find((x) => x.name === name);
    if (!lr) { lr = await must('POST', '/crm-lost-reasons', { name }, `lost reason ${name}`); bump('lostReasons'); }
    lostReasons.push(lr.id);
  }

  const stages = rows(await must('GET', '/crm/stages')).filter((s) => s.isActive && !s.isWonStage).sort((a, b) => a.sequence - b.sequence);
  if (stages.length < 3) throw new Error('The CRM needs at least three pipeline stages');
  const stageProb = (i) => Math.round(10 + (i / Math.max(1, stages.length - 1)) * 70);

  const activityTypes = rows(await must('GET', '/activities/types'));
  const typeByName = (n) => activityTypes.find((t) => t.name.toLowerCase() === n.toLowerCase()) ?? activityTypes[0];
  const tCall = typeByName('Call'); const tMail = typeByName('Email'); const tMeet = typeByName('Meeting'); const tTodo = typeByName('To-Do');

  // ---------------------------------------------------------------- contacts
  const demoContacts = [
    { type: 'COMPANY', name: 'Demo - PT Karya Logistik Nusantara', email: 'procurement@karyalogistik.example', phone: '0215550101', city: 'Jakarta Utara', street: 'Jl. Pelabuhan Raya 18' },
    { type: 'COMPANY', name: 'Demo - CV Mitra Teknik Mandiri', email: 'admin@mitrateknik.example', phone: '0225550202', city: 'Bandung', street: 'Jl. Soekarno-Hatta 220' },
    { type: 'COMPANY', name: 'Demo - RS Harapan Sehat', email: 'logistik@harapansehat.example', phone: '0315550303', city: 'Surabaya', street: 'Jl. Darmo Permai 5' },
    { type: 'COMPANY', name: 'Demo - Dinas Komunikasi dan Informatika Kab. Sleman', email: 'diskominfo@sleman.example', phone: '0274550404', city: 'Sleman', street: 'Jl. Parasamya 1' },
    { type: 'PERSON', name: 'Demo - Hendra Gunawan', email: 'hendra.gunawan@example.com', phone: '081211110505', city: 'Tangerang', street: 'Jl. BSD Boulevard 12' },
    { type: 'PERSON', name: 'Demo - Dewi Anggraini', email: 'dewi.anggraini@example.com', phone: '081311110606', city: 'Semarang', street: 'Jl. Pemuda 77' },
  ];
  const existingContacts = await listAll('/contacts');
  const byName = new Map(existingContacts.map((c) => [c.name, c]));
  for (const c of demoContacts) {
    if (byName.has(c.name)) { skip('contacts'); continue; }
    const created = await must('POST', '/contacts', { type: c.type, name: c.name, email: c.email, phone: c.phone, isCustomer: true, address: { label: 'Kantor', street: c.street, city: c.city } }, `contact ${c.name}`);
    byName.set(c.name, created);
    bump('contacts');
  }
  // Existing customers are reused as they are (a fixed list, so the titles below never change between runs)
  const pooled = ['Budi Santoso', 'Rina Putri', 'PT Maju Bersama', 'CV Sinar Abadi', 'PT Nusantara Solusi Digital', 'Ibu Maria Kusuma', 'PT Surya Citra Mandiri', 'PT Berkah Jaya Abadi', 'PT Sentosa Digital', 'Toko Sukses Makmur', ...demoContacts.map((c) => c.name)];
  const contactPool = pooled.map((n) => byName.get(n)).filter(Boolean);
  if (contactPool.length < 6) throw new Error('Too few contacts to build demo opportunities');
  console.log(`Contact pool: ${contactPool.length}`);

  // ---------------------------------------------------------------- opportunities
  const projects = [
    'Pengadaan Laptop Karyawan', 'Implementasi ERP Cabang', 'Renovasi Kantor Pusat', 'Paket Seragam Karyawan', 'Langganan Nusa ERP Cloud',
    'Instalasi Jaringan Kantor', 'Pengadaan Furnitur Kantor', 'Kontrak Maintenance Tahunan', 'Digitalisasi Gudang', 'Perangkat Kasir Toko',
    'Pelatihan Tim Sales', 'Integrasi Akuntansi', 'Pengadaan Kabel dan Aksesori', 'Paket Ruang Rapat', 'Upgrade Server', 'Konsultasi Proses Bisnis', 'Migrasi Data Pelanggan',
  ];
  const shortName = (n) => n.replace(/^Demo - /, '').replace(/^(PT|CV|RS|Dinas|Toko|Ibu|Bapak) /, '');
  const existingOpps = new Map((await listAll('/crm/opportunities?search=Demo')).filter((o) => o.title.startsWith('Demo - ')).map((o) => [o.title, o]));
  const oppDefs = [];
  for (let i = 0; i < 34; i++) {
    const contact = contactPool[(i * 7) % contactPool.length];
    const project = projects[i % projects.length];
    const outcome = i % 7 === 0 ? 'WON' : i % 9 === 4 ? 'LOST' : 'ACTIVE';
    const team = teams[i % teams.length];
    const owner = team.members[(i + Math.floor(i / 3)) % team.members.length];
    const stageIdx = (i * 3 + 1) % stages.length;
    // Rp 5 jt - 750 jt, log-spread so most deals are mid sized and a few are large
    const revenue = Math.round(Math.exp(Math.log(5_000_000) + rnd() * (Math.log(750_000_000) - Math.log(5_000_000))) / 500_000) * 500_000;
    const closingOffset = outcome === 'ACTIVE' ? between(-45, 180) : -between(2, 60);
    const ageDays = Math.max(between(25, 210), -closingOffset + 20);
    const src = pick(sourceDefs);
    oppDefs.push({
      i, outcome, contact, team, owner, stageIdx, revenue, closingOffset, ageDays, src,
      title: `Demo - ${project} ${shortName(contact.name)}`,
      priority: pick(['LOW', 'MEDIUM', 'MEDIUM', 'HIGH', 'URGENT']),
      tagList: ['Demo', pick(['Demo - Korporat', 'Demo - UMKM', 'Demo - Pemerintah', 'Demo - Retail']), ...(rnd() < 0.3 ? [pick(['Demo - Prioritas', 'Demo - Renewal', 'Demo - Referral'])] : [])],
      campaign: rnd() < 0.6 ? pick(campaigns) : null,
      lostReason: pick(lostReasons),
    });
  }
  const demoRecords = []; // { id, kind, owner, ... } for activities and quotations
  for (const d of oppDefs) {
    const existing = existingOpps.get(d.title);
    if (existing) { skip('opportunities'); demoRecords.push({ id: existing.id, kind: 'OPPORTUNITY', ownerId: existing.ownerId, contactId: existing.contactId, status: existing.status, stageIdx: d.stageIdx, def: d, created: false }); continue; }
    const created = await must('POST', '/crm/opportunities', {
      title: d.title,
      contactId: d.contact.id,
      stageId: stages[d.stageIdx].id,
      ownerId: d.owner.id,
      teamId: d.team.id,
      expectedRevenue: d.revenue,
      probability: stageProb(d.stageIdx),
      expectedClosingDate: dayOffset(d.closingOffset),
      priority: d.priority,
      source: sources[d.src].name,
      utmSourceId: sources[d.src].id,
      ...(d.campaign ? { utmCampaignId: d.campaign } : {}),
      tagIds: d.tagList.map((n) => tags[n]),
      description: `Data contoh (demo) untuk ${d.contact.name}.`,
    }, `opportunity ${d.title}`);
    if (d.outcome === 'WON') await must('POST', `/crm/opportunities/${created.id}/won`, undefined, `win ${d.title}`);
    if (d.outcome === 'LOST') await must('POST', `/crm/opportunities/${created.id}/lost`, { lostReasonId: d.lostReason, lostReasonDetail: 'Dibatalkan oleh pelanggan (data contoh).' }, `lose ${d.title}`);
    bump('opportunities');
    demoRecords.push({ id: created.id, kind: 'OPPORTUNITY', ownerId: d.owner.id, contactId: d.contact.id, status: d.outcome, stageIdx: d.stageIdx, def: d, created: true });
  }

  // ---------------------------------------------------------------- leads
  const leadTopics = ['Permintaan Penawaran Laptop', 'Tanya Harga Paket ERP', 'Konsultasi Digitalisasi Toko', 'Permintaan Demo Aplikasi', 'Kebutuhan Seragam Karyawan', 'Pengadaan Perangkat Kasir', 'Survei Jaringan Kantor', 'Kontrak Maintenance', 'Permintaan Katalog Furnitur', 'Pelatihan Penggunaan ERP', 'Integrasi dengan Marketplace'];
  const leadPeople = ['Bambang Hartono', 'Sri Wahyuni', 'Eko Prabowo', 'Maya Sari', 'Rudi Hermawan', 'Lina Marlina', 'Doni Saputra', 'Fitri Handayani', 'Yusuf Maulana', 'Ayu Permata', 'Tono Wibowo', 'Nanda Kurniawan', 'Putri Ramadhani', 'Hasan Basri', 'Wulan Sari', 'Irfan Hakim', 'Citra Kirana', 'Joko Susilo', 'Mega Pertiwi', 'Anton Setiawan', 'Rini Oktavia', 'Fajar Nugroho'];
  const cities = ['Jakarta Selatan', 'Bandung', 'Surabaya', 'Medan', 'Semarang', 'Yogyakarta', 'Makassar', 'Denpasar', 'Malang', 'Balikpapan', 'Bekasi'];
  const existingLeads = new Map((await listAll('/crm/leads?search=Demo')).filter((o) => o.title.startsWith('Demo - ')).map((o) => [o.title, o]));
  const leadRecords = [];
  for (let i = 0; i < 22; i++) {
    const person = leadPeople[i];
    const topic = leadTopics[i % leadTopics.length];
    const title = `Demo - ${topic} ${person}`;
    const src = sourceDefs[(i * 3 + Math.floor(i / 4)) % sourceDefs.length];
    const assigned = i % 3 !== 2; // a third of the leads still wait for a salesperson
    const team = teams[i % teams.length];
    const owner = assigned ? team.members[i % team.members.length] : null;
    const ageDays = between(1, 95);
    const lost = i % 8 === 5;
    if (existingLeads.has(title)) { skip('leads'); const e = existingLeads.get(title); leadRecords.push({ id: e.id, kind: 'LEAD', ownerId: e.ownerId, status: e.status, created: false }); continue; }
    const created = await must('POST', '/crm/leads', {
      title,
      contactName: person,
      email: `${person.toLowerCase().replace(/[^a-z]+/g, '.')}@example.com`,
      phone: `0812${String(between(10_000_000, 99_999_999))}`,
      city: pick(cities),
      source: sources[src].name,
      utmSourceId: sources[src].id,
      ...(rnd() < 0.55 ? { utmCampaignId: pick(campaigns) } : {}),
      ...(owner ? { ownerId: owner.id, teamId: team.id } : {}),
      expectedRevenue: Math.round((between(5, 150) * 1_000_000) / 500_000) * 500_000,
      probability: between(5, 25),
      priority: pick(['LOW', 'MEDIUM', 'MEDIUM', 'HIGH', 'URGENT']),
      tagIds: ['Demo', pick(['Demo - Korporat', 'Demo - UMKM', 'Demo - Retail', 'Demo - Referral'])].map((n) => tags[n]),
      description: 'Prospek contoh (demo) dari formulir website atau kontak langsung.',
    }, `lead ${title}`);
    if (lost) await must('POST', `/crm/leads/${created.id}/lost`, { lostReasonId: pick(lostReasons) }, `lose lead ${title}`);
    bump('leads');
    leadRecords.push({ id: created.id, kind: 'LEAD', ownerId: owner?.id ?? null, status: lost ? 'LOST' : 'ACTIVE', created: true, ageDays });
  }

  // ---------------------------------------------------------------- spread createdAt / dateStageChange / dateClosed (direct database update, new records only)
  for (const r of demoRecords.filter((x) => x.created)) {
    const d = r.def;
    const createdAt = new Date(NOW - d.ageDays * DAY);
    const stageChange = new Date(createdAt.getTime() + rnd() * (NOW - createdAt.getTime()));
    const data = { createdAt, dateStageChange: stageChange };
    if (d.outcome !== 'ACTIVE') {
      const closed = new Date(NOW + d.closingOffset * DAY);
      data.dateClosed = closed < createdAt ? new Date(createdAt.getTime() + DAY) : closed;
      data.dateStageChange = data.dateClosed;
    }
    await prisma.crmRecord.update({ where: { id: r.id }, data });
    bump('createdAtSpread');
  }
  for (const r of leadRecords.filter((x) => x.created)) {
    const createdAt = new Date(NOW - r.ageDays * DAY);
    await prisma.crmRecord.update({ where: { id: r.id }, data: { createdAt, dateStageChange: createdAt, ...(r.status === 'LOST' ? { dateClosed: new Date(createdAt.getTime() + between(1, 20) * DAY) } : {}) } });
    bump('createdAtSpread');
  }

  // ---------------------------------------------------------------- activities (universal record activities of the CRM records)
  const existingActs = new Set(rows(await must('GET', '/activities?documentType=CRM_RECORD')).map((a) => `${a.documentId}|${a.summary}`));
  const activeRecords = [...demoRecords, ...leadRecords].filter((r) => r.status === 'ACTIVE' || r.status === 'WON');
  const actTexts = [
    [tCall, 'Telepon follow-up penawaran'], [tMail, 'Kirim proposal revisi'], [tMeet, 'Presentasi demo produk'], [tTodo, 'Siapkan dokumen kontrak'],
    [tCall, 'Konfirmasi jadwal kunjungan'], [tMail, 'Kirim brosur dan daftar harga'], [tMeet, 'Negosiasi harga dengan manajemen'], [tTodo, 'Verifikasi data NPWP pelanggan'],
  ];
  // 12 overdue, 6 today, 14 planned, 8 done = 40
  const states = [...Array(12).fill('overdue'), ...Array(6).fill('today'), ...Array(14).fill('planned'), ...Array(8).fill('done')];
  for (let j = 0; j < states.length; j++) {
    const rec = activeRecords[(j * 5 + 2) % activeRecords.length];
    const [type, text] = actTexts[j % actTexts.length];
    const summary = `Demo: ${text}`;
    const key = `${rec.id}|${summary}`;
    if (existingActs.has(key)) { skip('activities'); continue; }
    existingActs.add(key);
    const state = states[j];
    const due = state === 'overdue' ? -between(1, 20) : state === 'today' ? 0 : state === 'planned' ? between(1, 14) : -between(1, 15);
    const assignee = rec.ownerId ?? pick(sales).id;
    const created = await must('POST', '/activities', {
      documentType: 'CRM_RECORD', documentId: rec.id, activityTypeId: type.id, summary,
      note: 'Aktivitas contoh (demo).', dueDate: dayOffset(due), assignedToId: assignee,
    }, `activity ${summary}`);
    if (state === 'done') await must('POST', `/activities/${created.id}/mark-done`, { feedback: 'Selesai sesuai rencana (data contoh).' }, 'mark done');
    bump('activities');
  }

  // ---------------------------------------------------------------- quotations from opportunities (Sales API)
  const products = rows(await must('GET', '/products?limit=100')).filter((p) => p.isActive !== false && p.canBeSold !== false && Number(p.salePrice) > 0 && !/\d{6,}/.test(p.name));
  const goods = products.filter((p) => p.productType === 'GOODS');
  const quoteTargets = demoRecords.filter((r) => r.kind === 'OPPORTUNITY' && r.status !== 'LOST' && r.stageIdx >= 1).slice(0, 6);
  let sent = 0;
  for (const rec of quoteTargets) {
    const already = [...rows(await must("GET", `/sales/quotations?opportunityId=${rec.id}&limit=1`)), ...rows(await must("GET", `/sales/orders?opportunityId=${rec.id}&limit=1`))];
    if (already.length) { skip('quotations'); continue; }
    const lines = Array.from({ length: between(1, 3) }, () => {
      const p = pick(goods.length ? goods : products);
      return { productId: p.id, quantity: between(1, 12), uomId: p.baseUomId ?? p.uomId, unitPrice: Number(p.salePrice) };
    });
    const order = await must('POST', '/sales/orders', { customerId: rec.contactId, opportunityId: rec.id, lines }, `quotation for ${rec.id}`);
    if (sent < 3) { await must('POST', `/sales/orders/${order.id}/mark-sent`, undefined, 'mark sent'); sent++; }
    bump('quotations');
  }

  // ---------------------------------------------------------------- activity plans and recurring plans
  const planDefs = [
    { name: 'Demo - Prospect Onboarding', templates: [
      { activityTypeId: tCall.id, summary: 'Introduction call', delayCount: 1, delayUnit: 'DAYS' },
      { activityTypeId: tMail.id, summary: 'Send company profile', delayCount: 3, delayUnit: 'DAYS' },
      { activityTypeId: tMeet.id, summary: 'Product demo meeting', delayCount: 1, delayUnit: 'WEEKS', delayFrom: 'PREVIOUS_ACTIVITY' },
      { activityTypeId: tTodo.id, summary: 'Prepare the quotation', delayCount: 2, delayUnit: 'WEEKS' },
    ] },
    { name: 'Demo - Quotation Follow-up', templates: [
      { activityTypeId: tMail.id, summary: 'Confirm the quotation was received', delayCount: 2, delayUnit: 'DAYS' },
      { activityTypeId: tCall.id, summary: 'Discuss the price and terms', delayCount: 5, delayUnit: 'DAYS', delayFrom: 'PREVIOUS_ACTIVITY' },
      { activityTypeId: tMeet.id, summary: 'Negotiation meeting', delayCount: 2, delayUnit: 'WEEKS', delayFrom: 'PREVIOUS_ACTIVITY', responsibleType: 'OTHER', responsibleUserId: rina.id },
    ] },
    { name: 'Demo - Contract Renewal', templates: [
      { activityTypeId: tMail.id, summary: 'Renewal reminder', delayCount: 0, delayUnit: 'DAYS' },
      { activityTypeId: tCall.id, summary: 'Renewal call', delayCount: 1, delayUnit: 'WEEKS' },
      { activityTypeId: tMeet.id, summary: 'Renewal meeting', delayCount: 1, delayUnit: 'MONTHS' },
    ] },
  ];
  const existingPlans = await listAll('/crm/activity-plans');
  for (const p of planDefs) {
    if (existingPlans.some((x) => x.name === p.name)) { skip('activityPlans'); continue; }
    await must('POST', '/crm/activity-plans', p, `plan ${p.name}`);
    bump('activityPlans');
  }
  const recurringDefs = [{ name: 'Demo - Monthly', numberOfMonths: 1, sequence: 10 }, { name: 'Demo - Quarterly', numberOfMonths: 3, sequence: 20 }, { name: 'Demo - Yearly', numberOfMonths: 12, sequence: 30 }];
  const existingRecurring = await listAll('/crm/recurring-plans');
  for (const p of recurringDefs) {
    if (existingRecurring.some((x) => x.name === p.name)) { skip('recurringPlans'); continue; }
    await must('POST', '/crm/recurring-plans', p, `recurring ${p.name}`);
    bump('recurringPlans');
  }

  console.log('Created this run:', stats);
  console.log('Already there (skipped):', skipped);
  const [o, l] = await Promise.all([listAll('/crm/opportunities?search=Demo'), listAll('/crm/leads?search=Demo')]);
  console.log(`Demo totals now: opportunities ${o.filter((x) => x.title.startsWith('Demo - ')).length}, leads ${l.filter((x) => x.title.startsWith('Demo - ')).length}`);
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
