/**
 * World DB at runtime: the compiled bundle (data/world/build/bundle.json, made by `npm run world -- build`) is inlined
 * in the client. The legacy boot calls window.GG_WORLDDB.apply(w) for every world right after lore curation; when the
 * DB has that planet, it deploys the planet from the DB (towns, camps, structures) instead of the procedural camp
 * deployment, and the colony sim takes its rules from the DB loops.
 *
 * Live revisions: when the page has a backend (window.GRUDGE_BACKEND), it asks the server for the latest published
 * revision in the background. A newer one that validates is kept in this browser and used from the next visit on
 * (a world never changes under a player mid-session).
 *
 * ?worlddb=off in the address runs the old procedural deployment (for comparison and for `world export --procedural`).
 */
import bundledRaw from '../../data/world/build/bundle.json?raw';
import { validateBundle, deepMerge, type Bundle, type Planet, type Loops, SCHEMA_VERSION } from './schema.ts';
import { setRules } from '../colony/sim';

const bundled: Bundle = JSON.parse(bundledRaw);
const LIVE_KEY = 'gg_worlddb_live';
const off = /[?&]worlddb=off\b/.test(location.search);

function readLive(): Bundle | null {
  try {
    const s = localStorage.getItem(LIVE_KEY);
    if (!s) return null;
    const b = JSON.parse(s) as Bundle;
    if (b.schema !== SCHEMA_VERSION || !(b.seq > bundled.seq)) return null;
    if (validateBundle(b).some((i) => i.level === 'error')) { localStorage.removeItem(LIVE_KEY); return null; }
    return b;
  } catch { return null; }
}

const DB: Bundle = readLive() || bundled;
export const worldDbStats = { rev: DB.rev, seq: DB.seq, source: DB === bundled ? 'build' : 'live', applied: [] as string[], skipped: [] as string[], structures: 0, camps: 0, liveCheck: '' };

export function loopsFor(planet?: string): Loops {
  const p = planet ? DB.planets[planet] : undefined;
  return deepMerge(DB.catalog.loops, p?.loops);
}

/** legacy POI record the rest of the game expects */
function poi(w: any, o: any) {
  const q = { members: [], n: 0, top: [], ...o, id: w.pois.length };
  w.pois.push(q);
  return q;
}

/**
 * Deploy one world from the DB. Returns false (and the legacy procedural deployment runs) when the DB has no such
 * planet or is switched off.
 */
export function applyWorld(w: any): boolean {
  if (off || !w) return false;
  // terrain seed: everything scattered on the planet follows the DB seed when it sets one
  const T0 = DB.planets[w.id]?.terrain;
  if (T0 && Number.isInteger(T0.seed) && !w._dbSeed) { w.seed = T0.seed; w._dbSeed = 1; }
  if (w._campsDone) return false;
  const P: Planet | undefined = DB.planets[w.id];
  if (!P) { worldDbStats.skipped.push(w.id); return false; }
  w._campsDone = 1;
  const byName = new Map<string, any>();
  for (const q of w.pois) byName.set(q.name, q);
  const find = (ref: string | undefined, name: string) => (ref && byName.get(ref)) || byName.get(name);
  const add = (q: any, p: any, kind: string) => { p.poi = q.id; p.deployed = kind; q.members.push(w.placements.length); w.placements.push(p); };

  // towns: rename, resize, faction, colony seed; DB-made towns become new city POIs
  const townPoi = new Map<string, any>();
  for (const t of P.towns) {
    let q = find(t.ref, t.name);
    if (!q && t.src === 'db') q = poi(w, { name: t.name, cat: 'city', x: t.x, z: t.z, r: t.r, town: true, db: true });
    if (!q) continue;
    q.name = t.name; q.r = t.r; q.x = t.x; q.z = t.z;
    if (t.sub) q.sub = t.sub;
    if (t.faction) q.faction = t.faction;
    if (t.colony?.pop) q.colonySeed = t.colony.pop;
    q.dbId = t.id;
    townPoi.set(t.id, q);
  }
  for (const l of P.landmarks) {
    let q = find(l.ref, l.name);
    if (!q && l.src === 'db') q = poi(w, { name: l.name, cat: l.cat, x: l.x, z: l.z, r: l.r, sub: l.sub, db: true });
    if (!q) continue;
    q.name = l.name; q.x = l.x; q.z = l.z; q.r = l.r; q.cat = l.cat;
    if (l.sub) q.sub = l.sub;
    q.dbId = l.id;
  }
  // camps: every garrison and prop exactly where the DB says
  const stats: Record<string, number> = { bandit: 0, dark: 0, research: 0 };
  for (const c of P.camps) {
    const A = DB.catalog.camps[c.archetype];
    let q = c.ref ? find(c.ref, c.name) : null;
    if (c.disabled) continue;
    if (!q) {
      if (c.src === 'core3') continue; // its SWG site is gone from the raw layer
      q = poi(w, { name: c.name, cat: 'camp', x: c.x, z: c.z, r: c.r, newCamp: 1, sub: c.sub || A?.label });
    }
    q.name = c.name; q.x = c.x; q.z = c.z; q.r = c.r; q.dbId = c.id;
    if (c.sub) q.sub = c.sub;
    if (A) q.colony = A.colony;
    if (c.props.length || c.garrison.length) {
      for (const p of c.props) add(q, { t: p.t, x: p.x, z: p.z, y: p.y ?? 0, r: p.r ?? 3 }, c.archetype);
      for (const p of c.garrison) add(q, { t: p.t, k: 'npc', x: p.x, z: p.z, r: 1 }, c.archetype);
      q.n = q.members.length;
      q.deployed = A && A.colony !== 'wild' ? (['bandit', 'dark', 'research'].includes(c.archetype) ? c.archetype : A.colony) : c.archetype;
      worldDbStats.camps++;
    }
    if (A && A.colony in stats && (c.garrison.length || c.src === 'core3' && A.colony === 'bandit')) stats[A.colony]++;
  }
  // dark presence native to the SWG layer (Nightsisters, dark adepts) counts, as in the legacy deployment
  if (!stats.dark && w.placements.some((p: any) => p.k === 'npc' && /nightsister|dark_adept|dark_side|witch/.test(String(p.t).toLowerCase()))) stats.dark = 1;
  w.campStats = stats;
  // structures: generated buildings (gen_<kind>, walk-in) and kit templates, as world placements
  for (const s of P.structures) {
    if (s.disabled) continue;
    const q = s.town ? townPoi.get(s.town) : null;
    const p: any = { t: s.kind ? 'gen_' + s.kind : s.t, k: s.kind ? 'building' : undefined, x: s.x, z: s.z, y: 0, yaw: s.yaw, w: s.w, d: s.d, r: Math.max(s.w, s.d) / 2, synthetic: true, dbId: s.id };
    if (q) { p.poi = q.id; q.members.push(w.placements.length); q.n = q.members.length; }
    w.placements.push(p);
    worldDbStats.structures++;
  }
  w.worldDb = { rev: DB.rev, seq: DB.seq };
  worldDbStats.applied.push(w.id);
  return true;
}

// game-loop rules: global colony rules now; per-planet overrides apply when the colony runtime asks with a planet id
setRules(DB.catalog.loops.colony);

/** background check for a newer published revision (backend sites only) */
function liveCheck() {
  const base = ((window as any).GRUDGE_BACKEND || '').replace(/\/$/, '');
  if (!base || off) { worldDbStats.liveCheck = 'no backend'; return; }
  fetch(base + '/api/world/manifest').then((r) => (r.ok ? r.json() : null)).then((m) => {
    if (!m || !m.seq || m.seq <= DB.seq || m.rev === DB.rev) { worldDbStats.liveCheck = 'current'; return; }
    return fetch(base + '/api/world/bundle').then((r) => r.json()).then((b: Bundle) => {
      const bad = validateBundle(b).filter((i) => i.level === 'error');
      if (bad.length) { worldDbStats.liveCheck = 'rejected: ' + bad[0].where + ' ' + bad[0].msg; return; }
      try { localStorage.setItem(LIVE_KEY, JSON.stringify(b)); worldDbStats.liveCheck = `downloaded rev ${b.seq}`; } catch { worldDbStats.liveCheck = 'no storage'; }
      const t = document.getElementById('toast');
      if (t) { t.textContent = 'A world update was downloaded. It takes effect next time you load the game.'; t.hidden = false; setTimeout(() => { t.hidden = true; }, 6000); }
    });
  }).catch(() => { worldDbStats.liveCheck = 'unreachable'; });
}
setTimeout(liveCheck, 8000);

/** the planet's terrain layer (seed, roads, tunnels, tree rules), or null */
export function terrainFor(planet: string) { return off ? null : DB.planets[planet]?.terrain || null; }
/**
 * Snapshot a running world's terrain as a DB terrain layer (for `npm run world -- import-terrain`): its seed, every road
 * of the current road plan, its tunnels, and the default tree rules. Run in the console on a planet: copy(GG_WORLDDB.exportTerrain())
 */
function exportTerrain(w?: any) {
  w = w || (window as any).GG_BRIDGE?.groundWorld;
  if (!w) return null;
  const plan = (window as any).GG_BRIDGE.fn.planRoads(w);
  let n = 0;
  return {
    seed: w.seed >>> 0,
    roads: plan.roads.map((r: any) => ({ id: `${r.kind}-${++n}`, kind: r.kind === 'street' ? 'street' : 'road', w: +r.w.toFixed(2), pts: r.pts.map((p: any) => ({ x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10 })) })),
    tunnels: (terrainFor(w.id)?.tunnels || []),
    trees: terrainFor(w.id)?.trees || { density: 1 },
  };
}
(window as any).GG_WORLDDB = { db: DB, apply: applyWorld, loopsFor, stats: worldDbStats, off, terrainFor, exportTerrain };
