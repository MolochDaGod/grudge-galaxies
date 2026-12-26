// Grudge Galaxies backend for Railway.
// - Character saves: a tiny document store, one private folder per player (data/users/<uid>/...).
//   Uses Railway Postgres when DATABASE_URL is set, otherwise a JSON file (fine for local testing).
// - Multiplayer: one WebSocket lobby. Presence (position, race, mount...) is broadcast 4x a second;
//   chat and emotes are relayed as events. Players are anonymous: the browser keeps a random token,
//   the server only ever stores its SHA-256.
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { WebSocketServer } from 'ws';

const PORT = +process.env.PORT || 8787;
const ORIGINS = (process.env.CORS_ORIGIN || '*').split(',').map(s => s.trim()).filter(Boolean);
const MAX_DOC = 256 * 1024;

// ---------- storage ----------
let db = null;
const FILE = process.env.SAVE_FILE || './saves.json';
let mem = {};
if (process.env.DATABASE_URL) {
  const { default: pg } = await import('pg');
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.PGSSL === 'off' ? false : { rejectUnauthorized: false } });
  await db.query(`create table if not exists docs (uid text not null, path text not null, id text not null, data jsonb not null, updated timestamptz default now(), primary key (uid, path, id))`);
} else {
  try { mem = JSON.parse(fs.readFileSync(FILE, 'utf8')) } catch { mem = {} }
}
const persist = () => { if (!db) fs.writeFile(FILE, JSON.stringify(mem), () => {}) };
// ---------- World DB revisions (data/world, published by `npm run world -- publish`) ----------
// Public read: GET /api/world/manifest, /api/world/bundle[?seq=N], /api/world/revisions.
// Admin write: PUT /api/world/bundle and POST /api/world/rollback?seq=N with "Authorization: Bearer <WORLD_ADMIN_KEY>".
// Without WORLD_ADMIN_KEY (at least 24 characters) on the server, publishing is switched off.
const WORLD_KEY = process.env.WORLD_ADMIN_KEY || '';
const WORLD_MAX = 6 * 1024 * 1024;
let worldFile = { revs: [] }; // file mode: every revision kept in world.json next to the saves
const WFILE = process.env.WORLD_FILE || './world.json';
if (db) await db.query(`create table if not exists world_revisions (seq integer primary key, rev text not null, note text, data jsonb not null, live boolean default false, created timestamptz default now())`);
else { try { worldFile = JSON.parse(fs.readFileSync(WFILE, 'utf8')) } catch { worldFile = { revs: [] } } }
const worldSave = () => { if (!db) fs.writeFile(WFILE, JSON.stringify(worldFile), () => {}) };
async function worldLive(seq) {
  if (db) return (await db.query(seq ? 'select seq, rev, note, data, created from world_revisions where seq=$1' : 'select seq, rev, note, data, created from world_revisions where live order by seq desc limit 1', seq ? [seq] : [])).rows[0] || null;
  const r = seq ? worldFile.revs.find(x => x.seq === seq) : worldFile.revs.find(x => x.live);
  return r || null;
}
async function worldList() {
  if (db) return (await db.query('select seq, rev, note, live, created from world_revisions order by seq desc limit 50')).rows;
  return worldFile.revs.map(({ seq, rev, note, live, created }) => ({ seq, rev, note, live, created })).sort((a, b) => b.seq - a.seq).slice(0, 50);
}
async function worldPublish(b, note) {
  if (db) {
    // one publish at a time (advisory lock), seq from the table itself, live flag moved in the same transaction
    const c = await db.connect();
    try {
      await c.query('begin');
      await c.query('select pg_advisory_xact_lock(424242)');
      const last = (await c.query('select coalesce(max(seq), 0) as s from world_revisions')).rows[0].s;
      const seq = Math.max(b.seq | 0, last + 1), data = { ...b, seq };
      await c.query('update world_revisions set live=false where live');
      await c.query('insert into world_revisions(seq, rev, note, data, live) values($1,$2,$3,$4,true)', [seq, b.rev, note, data]);
      await c.query('commit');
      return { seq, rev: b.rev };
    } catch (e) { await c.query('rollback').catch(() => {}); throw e; } finally { c.release(); }
  }
  const last = worldFile.revs.reduce((m, r) => Math.max(m, r.seq), 0), seq = Math.max(b.seq | 0, last + 1);
  for (const r of worldFile.revs) r.live = false;
  worldFile.revs.push({ seq, rev: b.rev, note, data: { ...b, seq }, live: true, created: new Date().toISOString() });
  worldFile.revs = worldFile.revs.slice(-50); // the same 50 the revisions list shows
  worldSave();
  return { seq, rev: b.rev };
}
async function worldRollback(seq) {
  if (!Number.isInteger(seq) || seq < 1) return null; // never fall back to "the live one"
  const r = await worldLive(seq); if (!r) return null;
  // republish the old content as a NEW, higher revision: browsers only take a revision newer than the one they have
  const data = typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
  return worldPublish({ ...data, seq: 0 }, `rollback to rev ${seq}`);
}
const worldAdmin = req => { const h = req.headers.authorization || '', m = /^Bearer (.{24,512})$/.exec(h); if (!WORLD_KEY || WORLD_KEY.length < 24 || !m) return false;
  const a = crypto.createHash('sha256').update(m[1]).digest(), b = crypto.createHash('sha256').update(WORLD_KEY).digest(); return crypto.timingSafeEqual(a, b) };
// structural check (the CLI runs the full validator before it publishes)
function worldShapeErrors(b) {
  const e = [];
  if (!b || typeof b !== 'object') return ['not an object'];
  if (b.schema !== 1) e.push('schema must be 1');
  if (typeof b.rev !== 'string' || !/^[0-9a-f]{16}$/.test(b.rev)) e.push('rev must be a 16-digit hex hash');
  if (!b.catalog || !b.catalog.camps || !b.catalog.buildings || !b.catalog.loops) e.push('catalog needs camps, buildings and loops');
  if (!b.planets || typeof b.planets !== 'object' || !Object.keys(b.planets).length) e.push('planets missing');
  else for (const [id, p] of Object.entries(b.planets)) {
    if (!p || p.id !== id) e.push(`planet ${id}: id mismatch`);
    for (const k of ['towns', 'camps', 'landmarks', 'structures']) if (!Array.isArray(p && p[k])) e.push(`planet ${id}: ${k} must be a list`);
  }
  return e;
}
async function list(uid, path) {
  if (db) return (await db.query('select id, data from docs where uid=$1 and path=$2 order by updated', [uid, path])).rows;
  return Object.entries(mem[uid]?.[path] || {}).map(([id, data]) => ({ id, data }));
}
async function put(uid, path, id, data) {
  if (db) return db.query('insert into docs(uid,path,id,data) values($1,$2,$3,$4) on conflict (uid,path,id) do update set data=excluded.data, updated=now()', [uid, path, id, data]);
  ((mem[uid] ||= {})[path] ||= {})[id] = data; persist();
}
async function del(uid, path, id) {
  if (db) return db.query('delete from docs where uid=$1 and path=$2 and id=$3', [uid, path, id]);
  if (mem[uid]?.[path]) { delete mem[uid][path][id]; persist() }
}

// ---------- helpers ----------
const uidOf = token => crypto.createHash('sha256').update(String(token)).digest('hex').slice(0, 24);
const tokenFrom = req => { const h = req.headers.authorization || ''; const m = /^Bearer ([A-Za-z0-9_.-]{32,4096})$/.exec(h); return m ? m[1] : null };
// Grudge ID accounts: a JWT from id.grudge-studio.com is checked there (cached 10 min) and maps to a stable per-account folder.
// Anything else is the anonymous browser token, as before.
const ID_URL = (process.env.GRUDGE_ID_URL || 'https://id.grudge-studio.com').replace(/\/$/, '');
const idCache = new Map();
async function whoIs(token) {
  if (!token.includes('.')) return { uid: uidOf(token), name: '', grudge: false };
  const c = idCache.get(token); if (c && c.exp > Date.now()) return c.who;
  let who = null;
  try {
    const r = await fetch(ID_URL + '/api/auth/me', { headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(6000) });
    if (r.ok) { const j = await r.json(), u = j.user || j.data || j.account || j; const id = u.grudgeId || u.grudge_id || u.id || u.userId || u.user_id || u.sub;
      if (id) who = { uid: 'g' + crypto.createHash('sha256').update('grudge:' + id).digest('hex').slice(0, 23), name: String(u.username || u.displayName || u.name || '').slice(0, 40), grudge: true } }
  } catch { }
  idCache.set(token, { who, exp: Date.now() + (who ? 600000 : 30000) });
  if (idCache.size > 5000) for (const [k, v] of idCache) if (v.exp < Date.now()) idCache.delete(k);
  return who;
}
function cors(req, res) {
  const o = req.headers.origin;
  const allow = ORIGINS.includes('*') ? '*' : (o && ORIGINS.includes(o) ? o : ORIGINS[0]);
  res.setHeader('Access-Control-Allow-Origin', allow);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-World-Note');
  res.setHeader('Access-Control-Allow-Methods', 'GET, PUT, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Max-Age', '86400');
}
const send = (res, code, body) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)) };
const readBody = (req, max = MAX_DOC) => new Promise((ok, bad) => { let n = 0, chunks = []; req.on('data', c => { n += c.length; if (n > max) { bad(new Error('too large')); req.destroy() } else chunks.push(c) }); req.on('end', () => ok(Buffer.concat(chunks).toString('utf8'))); req.on('error', bad) });
// per-player write budget: 20 writes per 10 s, and at most 64 documents per folder
const writes = new Map();
const writeOk = uid => { const now = Date.now(), w = writes.get(uid) || { t: now, n: 0 }; if (now - w.t > 10000) { w.t = now; w.n = 0 } w.n++; writes.set(uid, w); return w.n <= 20 };
setInterval(() => { const cut = Date.now() - 60000; for (const [k, w] of writes) if (w.t < cut) writes.delete(k) }, 60000).unref();
const MAX_DOCS = 64;
async function count(uid, path) {
  if (db) return +(await db.query('select count(*) n from docs where uid=$1 and path=$2', [uid, path])).rows[0].n;
  return Object.keys(mem[uid]?.[path] || {}).length;
}
async function exists(uid, path, id) {
  if (db) return (await db.query('select 1 from docs where uid=$1 and path=$2 and id=$3', [uid, path, id])).rowCount > 0;
  return !!mem[uid]?.[path]?.[id];
}
// a player may only touch documents under data/users/<their uid>/
const ownPath = (uid, path) => typeof path === 'string' && path.length < 200 && path.startsWith(`data/users/${uid}/`) && !path.includes('..');

// ---------- HTTP ----------
const server = http.createServer(async (req, res) => {
  cors(req, res);
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end() }
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname === '/health') return send(res, 200, { ok: true, players: peers.size, storage: db ? 'postgres' : 'file' });
    if (!url.pathname.startsWith('/api/')) return send(res, 404, { error: 'not found' });
    if (url.pathname.startsWith('/api/world/')) {
      const route = url.pathname.slice(11);
      if (req.method === 'GET' && route === 'manifest') { const r = await worldLive(); return send(res, 200, r ? { seq: r.seq, rev: r.rev, note: r.note || '', created: r.created } : { seq: 0, rev: '' }) }
      if (req.method === 'GET' && route === 'bundle') { const s = +url.searchParams.get('seq') || 0, r = await worldLive(s); return r ? send(res, 200, r.data) : send(res, 404, { error: 'no published world' }) }
      if (req.method === 'GET' && route === 'revisions') return send(res, 200, { revisions: await worldList(), publishing: WORLD_KEY.length >= 24 });
      if (!worldAdmin(req)) return send(res, 401, { error: WORLD_KEY.length >= 24 ? 'bad admin key' : 'publishing is off (set WORLD_ADMIN_KEY on the server)' });
      if (req.method === 'PUT' && route === 'bundle') {
        let b; try { b = JSON.parse(await readBody(req, WORLD_MAX)) } catch { return send(res, 400, { error: 'bad JSON or too large' }) }
        const errs = worldShapeErrors(b); if (errs.length) return send(res, 422, { error: 'invalid bundle', issues: errs.map(m => ({ where: 'bundle', msg: m })) });
        return send(res, 200, await worldPublish(b, String(req.headers['x-world-note'] || '').slice(0, 200)));
      }
      if (req.method === 'POST' && route === 'rollback') { const r = await worldRollback(+url.searchParams.get('seq')); return r ? send(res, 200, r) : send(res, 404, { error: 'no such revision' }) }
      return send(res, 404, { error: 'not found' });
    }
    const token = tokenFrom(req); if (!token) return send(res, 401, { error: 'missing token' });
    const who = await whoIs(token); if (!who) return send(res, 401, { error: 'grudge sign-in expired' });
    const uid = who.uid;
    if (url.pathname === '/api/me') return send(res, 200, who);
    if (url.pathname === '/api/docs') {
      const path = url.searchParams.get('path'), id = url.searchParams.get('id');
      if (!ownPath(uid, path)) return send(res, 403, { error: 'forbidden path' });
      if (req.method === 'GET') return send(res, 200, { docs: await list(uid, path) });
      if (!id || id.length > 80) return send(res, 400, { error: 'bad id' });
      if (req.method !== 'GET' && !writeOk(uid)) return send(res, 429, { error: 'slow down' });
      if (req.method === 'PUT') {
        const data = JSON.parse(await readBody(req));
        if (!data || typeof data !== 'object') return send(res, 400, { error: 'bad document' });
        if (!(await exists(uid, path, id)) && await count(uid, path) >= MAX_DOCS) return send(res, 409, { error: 'folder full' });
        await put(uid, path, id, data); return send(res, 200, { ok: true });
      }
      if (req.method === 'DELETE') { await del(uid, path, id); return send(res, 200, { ok: true }) }
    }
    send(res, 404, { error: 'not found' });
  } catch (e) { send(res, 500, { error: String(e.message || e) }) }
});

// ---------- WebSocket lobby ----------
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 8 * 1024 });
const peers = new Map(); // ws -> {peer, presence, last, count}
let seq = 0;
wss.on('connection', (ws, req) => {
  const o = req.headers.origin;
  if (!ORIGINS.includes('*') && o && !ORIGINS.includes(o)) { ws.close(1008, 'origin'); return }
  const me = { peer: 'p' + (++seq).toString(36) + crypto.randomBytes(3).toString('hex'), presence: null, count: 0, window: Date.now() };
  peers.set(ws, me);
  ws.send(JSON.stringify({ t: 'hello', peer: me.peer }));
  ws.on('pong', () => { me.dead = false });
  ws.on('message', buf => {
    // simple flood guard: 40 messages per second
    const now = Date.now(); if (now - me.window > 1000) { me.window = now; me.count = 0 } if (++me.count > 40) return;
    let m; try { m = JSON.parse(buf) } catch { return }
    if (m.t === 'presence' && m.d && typeof m.d === 'object') me.presence = m.d;
    else if (m.t === 'emit' && typeof m.topic === 'string' && /^(chat|emote)$/.test(m.topic)) {
      if (m.topic === 'chat' && (!m.d || typeof m.d.m !== 'string' || m.d.m.length > 240)) return;
      const out = JSON.stringify({ t: 'event', topic: m.topic, peer: me.peer, data: m.d });
      for (const [c] of peers) if (c.readyState === 1) c.send(c === ws ? JSON.stringify({ t: 'event', topic: m.topic, peer: me.peer, data: m.d, sameTab: true }) : out);
    }
  });
  ws.on('close', () => { peers.delete(ws); const out = JSON.stringify({ t: 'left', peer: me.peer }); for (const [c] of peers) if (c.readyState === 1) c.send(out) });
});
// Sectors: every planet is split 3x3 (about 5.5 km a side). They are never drawn; they decide who hears whom.
// A player receives full positions only from players on the same planet in their own or a bordering sector,
// and just a planet tag for everyone else (enough for the online count). This keeps each update small however many log in.
const HALF = 8192, SECT = (HALF * 2) / 3;
const sectorOf = d => { const c = v => Math.max(0, Math.min(2, Math.floor(((+v || 0) + HALF) / SECT))); return [c(d.x), c(d.z)] };
setInterval(() => {
  if (!peers.size) return;
  const list = [];
  for (const p of peers.values()) { const d = p.presence, pl = d && d.pl; p.sec = pl ? sectorOf(d) : null; list.push(p) }
  const cache = new Map();
  for (const [c, me] of peers) {
    if (c.readyState !== 1) continue;
    const pl = me.presence && me.presence.pl || '', key = pl + (me.sec ? me.sec.join('') : '');
    if (!cache.has(key)) {
      const out = list.map(p => {
        const ppl = p.presence && p.presence.pl;
        const near = ppl && ppl === pl && me.sec && p.sec && Math.abs(p.sec[0] - me.sec[0]) <= 1 && Math.abs(p.sec[1] - me.sec[1]) <= 1;
        return { peer: p.peer, presence: near ? p.presence : ppl ? { pl: ppl } : null };
      });
      cache.set(key, JSON.stringify({ t: 'peers', peers: out }));
    }
    c.send(cache.get(key));
  }
}, 250);
// drop connections that stopped answering (closed laptops, dead mobile radios)
setInterval(() => { for (const [c, p] of peers) { if (p.dead) { c.terminate(); continue } p.dead = true; c.ping() } }, 30000);
const shutdown = () => { if (!db) try { fs.writeFileSync(FILE, JSON.stringify(mem)); fs.writeFileSync(WFILE, JSON.stringify(worldFile)) } catch {} process.exit(0) };
process.on('SIGTERM', shutdown); process.on('SIGINT', shutdown);

server.listen(PORT, () => console.log(`Grudge Galaxies server on :${PORT} (${db ? 'postgres' : 'file'} saves)`));
