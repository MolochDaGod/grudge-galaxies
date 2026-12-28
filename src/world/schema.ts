/**
 * Grudge World DB: the gameplay layer of every planet, as data.
 *
 * The SWG Core3 spawns and buildouts (inlined in index.html) stay the raw static layer: terrain samples, kit props,
 * spawn points. On top of that, this database is the single source of truth for what the game deploys:
 *
 *   towns       named settlements (rename, resize, faction, services they must offer, colony seed)
 *   camps       every hostile camp: archetype, garrison and props, placed exactly
 *   landmarks   named points of interest
 *   structures  extra buildings and kit structures placed by hand or by tools (generated kinds or any kit template)
 *   loops       game-loop rules (colony economy, raids, growth, camp quotas), global with per-planet overrides
 *
 * Source files live in data/world/ (one JSON per planet + catalogs), are checked by `npm run world -- check`, and are
 * compiled into one bundle that the client inlines and the server can publish as a live revision.
 *
 * Pure data + validation: no three.js, no DOM, no imports outside this folder (the CLI runs it straight from Node).
 */

export const SCHEMA_VERSION = 1;
/** legacy world half-size in metres (public/legacy/game.js HALF) */
export const WORLD_HALF = 8192;

export type Src = 'core3' | 'buildout' | 'realm' | 'deployed' | 'db';
export type BuildingKind = 'cantina' | 'hospital' | 'armoury' | 'market' | 'temple' | 'guild' | 'bank' | 'house';
export const BUILDING_KINDS: BuildingKind[] = ['cantina', 'hospital', 'armoury', 'market', 'temple', 'guild', 'bank', 'house'];
export type ColonyRole =
  | 'Laborer' | 'Artisan' | 'Merchant' | 'Guard' | 'Captain' | 'Innkeeper' | 'Bard' | 'Priest' | 'Healer' | 'Noble'
  | 'Traveler' | 'Villager' | 'Trainer' | 'Raider' | 'Adept' | 'Researcher';

/** one thing put in the world: a kit prop (SWG template), a mobile (k: 'npc') or a building */
export interface Placement {
  t: string;
  x: number;
  z: number;
  y?: number;
  r?: number;
  yaw?: number;
  w?: number;
  d?: number;
  k?: string;
}

export interface Town {
  id: string;
  name: string;
  /** the POI name this town was matched from (curated SWG name); absent for towns made in the DB */
  ref?: string;
  x: number;
  z: number;
  r: number;
  sub?: string;
  faction?: string;
  /** services the town must offer; `world check` warns when a town has fewer generated buildings of a kind */
  services?: BuildingKind[];
  /** colony seed: residents by role, overrides the count taken from the town's NPCs */
  colony?: { pop?: Partial<Record<ColonyRole, number>>; morale?: number };
  src: Src;
}

export interface Camp {
  id: string;
  name: string;
  ref?: string;
  /** key in catalog.camps */
  archetype: string;
  x: number;
  z: number;
  r: number;
  sub?: string;
  tier?: number;
  /** props (tents, fires, ruins) added to the world */
  props: Placement[];
  /** mobiles added to the world (t = SWG mobile template) */
  garrison: Placement[];
  /** a deployed or DB camp that is switched off keeps its record but places nothing */
  disabled?: boolean;
  src: Src;
}

export interface Landmark {
  id: string;
  name: string;
  ref?: string;
  cat: string;
  x: number;
  z: number;
  r: number;
  sub?: string;
  lore?: string;
  src: Src;
}

export interface Structure {
  id: string;
  /** a generated, walk-in building kind... */
  kind?: BuildingKind;
  /** ...or any kit/SWG template */
  t?: string;
  /** town id it belongs to (its colony and map) */
  town?: string;
  x: number;
  z: number;
  /** degrees, SWG convention (same as world placements) */
  yaw: number;
  w: number;
  d: number;
  note?: string;
  disabled?: boolean;
}

/** a road in the DB: polyline in legacy metres; kind 'road' (dirt) or 'street' (cobble) */
export interface Road { id: string; kind: 'road' | 'street'; w: number; pts: { x: number; z: number }[]; disabled?: boolean }
/** a cut-and-cover tunnel: the detail terrain cuts a trench a..b and roofs it (src/terrain/detail.ts) */
export interface Tunnel { id: string; a: { x: number; z: number }; b: { x: number; z: number }; w?: number; depth?: number; disabled?: boolean; note?: string }
/** the terrain layer of a planet: the seed everything is scattered from, roads, tunnels and tree-spread rules */
export interface Terrain {
  /** overrides the planet's generated seed (every scatter, road plan and placement follows it) */
  seed?: number;
  /** when present, these are the planet's roads (replacing the generated road plan) */
  roads?: Road[];
  tunnels?: Tunnel[];
  trees?: { density?: number; minGap?: number; clear?: { road?: number; town?: number; camp?: number } };
}

export interface Planet {
  schema: number;
  id: string;
  name: string;
  towns: Town[];
  camps: Camp[];
  landmarks: Landmark[];
  structures: Structure[];
  loops?: DeepPartial<Loops>;
  terrain?: Terrain;
}

export interface CampArchetype {
  label: string;
  /** colony behaviour: bandit and dark camps raid towns, research camps gather */
  colony: 'bandit' | 'dark' | 'research' | 'wild';
  names: string[];
  /** mobile templates by planet id (or 'default') */
  mobs: Record<string, string[]>;
  /** [template, prop radius, count] */
  build: [string, number, number][];
  garrison: number;
  radius: number;
  tier: number;
  /** seconds before a cleared camp's garrison returns */
  respawnS: number;
}

export interface BuildingArchetype {
  label: string;
  min: [number, number];
  max: [number, number];
  /** what a player finds inside */
  services: string[];
}

export interface Loops {
  clock: { daySeconds: number };
  colony: {
    residentsPerNpc: number;
    raidRadius: number;
    catchUpHours: number;
    shifts: { morning: number; market: number; afternoon: number; evening: number; night: number };
    produce: { laborerFood: number; villagerFood: number; artisanMaterials: number; merchantCredits: number; nobleCredits: number };
    eat: { city: number; camp: number };
    raidHour: number;
    raidSuccess: number;
    raidLootFood: number;
    raidLootMaterials: number;
    darkPower: number;
    growthHour: number;
    growthChance: number;
    securityPerGuard: number;
  };
  camps: { want: Record<string, number>; minDistFromSites: number };
}

export interface Catalog {
  camps: Record<string, CampArchetype>;
  buildings: Record<BuildingKind, BuildingArchetype>;
  loops: Loops;
}

export interface Bundle {
  schema: number;
  /** content hash of catalog + planets */
  rev: string;
  /** increases with every published revision */
  seq: number;
  built: string;
  catalog: Catalog;
  planets: Record<string, Planet>;
}

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

/* ---------------- helpers ---------------- */

export function slug(s: string): string {
  return s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'x';
}

/** FNV-1a over a string, hex: stable content hashes for revisions */
export function fnv(s: string): string {
  let h1 = 0x811c9dc5, h2 = 0x01000193 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul(h2 ^ c, 2246822507) ^ (h2 >>> 13);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

/** JSON with sorted keys, so the hash ignores key order */
export function stable(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v as object).sort().map((k) => JSON.stringify(k) + ':' + stable((v as any)[k])).join(',') + '}';
  return JSON.stringify(v);
}

export function deepMerge<T>(base: T, over?: DeepPartial<T>): T {
  if (!over) return base;
  const out: any = Array.isArray(base) ? [...(base as any)] : { ...(base as any) };
  for (const [k, v] of Object.entries(over)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object') out[k] = deepMerge(out[k], v as any);
    else if (v !== undefined) out[k] = v;
  }
  return out;
}

export function makeBundle(catalog: Catalog, planets: Record<string, Planet>, seq: number, built = new Date().toISOString()): Bundle {
  const rev = fnv(stable({ catalog, planets }));
  return { schema: SCHEMA_VERSION, rev, seq, built, catalog, planets };
}

/* ---------------- validation ---------------- */

export interface Issue {
  level: 'error' | 'warn';
  where: string;
  msg: string;
}

const fin = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
const str = (v: unknown) => typeof v === 'string' && v.length > 0;

export function validateCatalog(c: Catalog): Issue[] {
  const out: Issue[] = [];
  const E = (where: string, msg: string) => out.push({ level: 'error', where: 'catalog.' + where, msg });
  if (!c || typeof c !== 'object') return [{ level: 'error', where: 'catalog', msg: 'missing' }];
  for (const [k, a] of Object.entries(c.camps || {})) {
    if (!str(a.label)) E(`camps.${k}`, 'label missing');
    if (!['bandit', 'dark', 'research', 'wild'].includes(a.colony)) E(`camps.${k}`, `colony must be bandit|dark|research|wild, got ${a.colony}`);
    if (!Array.isArray(a.names) || !a.names.length) E(`camps.${k}`, 'needs at least one name');
    if (!a.mobs || !Object.values(a.mobs).some((l) => Array.isArray(l) && l.length)) E(`camps.${k}`, 'needs mobs');
    if (!Array.isArray(a.build)) E(`camps.${k}`, 'build must be a list');
    else a.build.forEach((b, i) => { if (!str(b[0]) || !fin(b[1]) || !fin(b[2]) || b[2] < 0 || b[2] > 40) E(`camps.${k}.build[${i}]`, 'must be [template, radius, count 0..40]'); });
    if (!fin(a.garrison) || a.garrison < 0 || a.garrison > 40) E(`camps.${k}`, 'garrison must be 0..40');
    if (!fin(a.radius) || a.radius < 8 || a.radius > 400) E(`camps.${k}`, 'radius must be 8..400');
    if (!fin(a.respawnS) || a.respawnS < 0) E(`camps.${k}`, 'respawnS must be >= 0');
  }
  for (const k of BUILDING_KINDS) if (!c.buildings || !c.buildings[k]) E('buildings', `kind ${k} missing`);
  const L = c.loops;
  if (!L) E('loops', 'missing');
  else {
    const C = L.colony;
    const rng = (path: string, v: unknown, a: number, b: number) => { if (!fin(v) || (v as number) < a || (v as number) > b) E('loops.' + path, `must be a number in ${a}..${b}, got ${v}`); };
    // the game clock (legacy DAY_SECONDS) is not data-driven yet: refuse an edit that would silently do nothing
    if (L.clock?.daySeconds !== 2400) E('loops.clock.daySeconds', 'must be 2400 (the game clock is fixed for now)');
    rng('colony.residentsPerNpc', C?.residentsPerNpc, 1, 50);
    rng('colony.raidRadius', C?.raidRadius, 0, 20000);
    rng('colony.catchUpHours', C?.catchUpHours, 0, 24 * 14);
    rng('colony.raidHour', C?.raidHour, 0, 23);
    rng('colony.growthHour', C?.growthHour, 0, 23);
    rng('colony.raidSuccess', C?.raidSuccess, 0.05, 5);
    rng('colony.growthChance', C?.growthChance, 0, 1);
    rng('colony.securityPerGuard', C?.securityPerGuard, 1, 5000);
    rng('colony.darkPower', C?.darkPower, 0.1, 10);
    if (C?.shifts) {
      const s = C.shifts, order = [s.morning, s.market, s.afternoon, s.evening, s.night];
      if (!order.every((h) => fin(h) && h >= 0 && h < 24)) E('loops.colony.shifts', 'every shift start must be an hour 0..23');
      else if (!(s.morning < s.market && s.market < s.afternoon && s.afternoon < s.evening && s.evening < s.night)) E('loops.colony.shifts', 'shift starts must run morning < market < afternoon < evening < night');
    } else E('loops.colony.shifts', 'missing');
    for (const [k, v] of Object.entries(C?.produce || {})) rng('colony.produce.' + k, v, 0, 100);
    rng('colony.eat.city', C?.eat?.city, 0, 10);
    rng('colony.eat.camp', C?.eat?.camp, 0, 10);
    for (const [k, v] of Object.entries(L.camps?.want || {})) { if (!c.camps?.[k]) E('loops.camps.want', `unknown archetype ${k}`); rng('camps.want.' + k, v, 0, 20); }
  }
  return out;
}

/**
 * Everything a planet file can get wrong. `known` (optional) lists templates and mobiles the game can resolve, so a
 * typo in a hand-placed camp fails here and not as an invisible tent in play.
 */
export function validatePlanet(p: Planet, c: Catalog, known?: { templates?: Set<string>; mobiles?: Set<string> }): Issue[] {
  const out: Issue[] = [];
  const at = (s: string) => `${p?.id || '?'}.${s}`;
  const E = (where: string, msg: string) => out.push({ level: 'error', where: at(where), msg });
  const W = (where: string, msg: string) => out.push({ level: 'warn', where: at(where), msg });
  if (!p || typeof p !== 'object') return [{ level: 'error', where: '?', msg: 'not an object' }];
  if (p.schema !== SCHEMA_VERSION) E('schema', `schema ${p.schema} is not ${SCHEMA_VERSION}`);
  if (!str(p.id) || slug(p.id).replace(/-/g, '') !== p.id.replace(/[-_]/g, '')) E('id', 'id must be a lowercase planet key');
  for (const k of ['towns', 'camps', 'landmarks', 'structures'] as const) if (!Array.isArray(p[k])) E(k, 'must be a list');
  if (out.length) return out;

  const ids = new Map<string, string>();
  const names = new Map<string, string>();
  const inWorld = (x: number, z: number) => Math.abs(x) <= WORLD_HALF * 1.05 && Math.abs(z) <= WORLD_HALF * 1.05;
  const site = (kind: string, i: number, s: { id: string; name?: string; x: number; z: number; r?: number }) => {
    const w = `${kind}[${i}]${s.id ? ' ' + s.id : ''}`;
    if (!str(s.id)) E(w, 'id missing');
    else if (ids.has(s.id)) E(w, `duplicate id (also ${ids.get(s.id)})`);
    else ids.set(s.id, w);
    // names, subtitles and lore are shown in the HUD: no markup and no control characters (defence in depth for live revisions)
    for (const k of ['name', 'sub', 'lore', 'note'] as const) {
      const v = (s as any)[k];
      if (typeof v === 'string' && /[<>\u0000-\u001f]/.test(v)) E(w, `${k} must not contain < > or control characters`);
    }
    if (s.name !== undefined) {
      if (!str(s.name)) E(w, 'name missing');
      else { const k = s.name.toLowerCase(); if (names.has(k)) E(w, `duplicate name "${s.name}" (also ${names.get(k)})`); else names.set(k, w); }
    }
    if (!fin(s.x) || !fin(s.z)) E(w, 'x and z must be numbers');
    else if (!inWorld(s.x, s.z)) E(w, `(${s.x}, ${s.z}) is outside the world (±${WORLD_HALF} m)`);
    if (s.r !== undefined && (!fin(s.r) || s.r <= 0 || s.r > 1500)) E(w, `radius ${s.r} must be 0..1500`);
    return w;
  };
  const place = (w: string, list: Placement[], cx: number, cz: number, r: number, npc: boolean) => {
    list.forEach((q, j) => {
      if (!str(q.t)) E(`${w}.${npc ? 'garrison' : 'props'}[${j}]`, 'template missing');
      if (!fin(q.x) || !fin(q.z)) E(`${w}.${npc ? 'garrison' : 'props'}[${j}]`, 'x and z must be numbers');
      else if (Math.hypot(q.x - cx, q.z - cz) > r * 1.6 + 20) E(`${w}.${npc ? 'garrison' : 'props'}[${j}]`, `${q.t} is ${Math.round(Math.hypot(q.x - cx, q.z - cz))} m from the camp centre (radius ${r})`);
      if (npc && q.k !== 'npc') E(`${w}.garrison[${j}]`, 'garrison entries need k: "npc"');
      if (known?.mobiles && npc && !known.mobiles.has(q.t)) W(`${w}.garrison[${j}]`, `mobile ${q.t} is not in the game's mobile list`);
      if (known?.templates && !npc && !known.templates.has(q.t)) W(`${w}.props[${j}]`, `template ${q.t} is not a known kit template`);
    });
  };

  p.towns.forEach((t, i) => {
    const w = site('towns', i, t);
    if (!['core3', 'buildout', 'realm', 'db'].includes(t.src)) E(w, `src ${t.src} is not valid for a town`);
    for (const s of t.services || []) if (!BUILDING_KINDS.includes(s)) E(w, `service ${s} is not a building kind`);
    if (t.colony?.pop) for (const [k, v] of Object.entries(t.colony.pop)) if (!fin(v) || (v as number) < 0) E(w, `colony.pop.${k} must be >= 0`);
  });
  p.landmarks.forEach((l, i) => { const w = site('landmarks', i, l); if (!str(l.cat)) E(w, 'cat missing'); });
  p.camps.forEach((cp, i) => {
    const w = site('camps', i, cp);
    const a = c.camps[cp.archetype];
    if (!a) E(w, `archetype ${cp.archetype} is not in catalog/camps.json`);
    if (!Array.isArray(cp.props) || !Array.isArray(cp.garrison)) { E(w, 'props and garrison must be lists'); return; }
    if (fin(cp.x) && fin(cp.z) && fin(cp.r)) { place(w, cp.props, cp.x, cp.z, cp.r, false); place(w, cp.garrison, cp.x, cp.z, cp.r, true); }
    if (cp.src !== 'core3' && !cp.disabled && !cp.garrison.length && a && a.colony !== 'wild') W(w, 'a hostile camp with no garrison');
    for (const t of p.towns) if (!cp.disabled && cp.src !== 'core3' && Math.hypot(t.x - cp.x, t.z - cp.z) < t.r + cp.r) E(w, `inside town ${t.name}`);
  });
  const st: { s: Structure; w: string }[] = [];
  p.structures.forEach((s, i) => {
    const w = site('structures', i, s);
    if (!s.kind && !s.t) E(w, 'needs kind (generated building) or t (kit template)');
    if (s.kind && !BUILDING_KINDS.includes(s.kind)) E(w, `kind ${s.kind} is not a building kind`);
    if (s.kind && !s.town) E(w, 'a generated building needs a town (its door, vendors and colony belong to one)');
    if (!fin(s.yaw)) E(w, 'yaw must be a number (degrees)');
    if (!fin(s.w) || !fin(s.d) || s.w < 2 || s.d < 2 || s.w > 400 || s.d > 400) E(w, 'w and d must be 2..400 m');
    if (s.kind && c.buildings[s.kind]) {
      const A = c.buildings[s.kind];
      if (s.w < A.min[0] - 0.01 || s.d < A.min[1] - 0.01) E(w, `${s.kind} needs at least ${A.min[0]} x ${A.min[1]} m`);
    }
    if (s.town) {
      const t = p.towns.find((t) => t.id === s.town);
      if (!t) E(w, `town ${s.town} does not exist`);
      else if (Math.hypot(t.x - s.x, t.z - s.z) > t.r + 50) W(w, `is ${Math.round(Math.hypot(t.x - s.x, t.z - s.z))} m from ${t.name} (radius ${t.r})`);
    }
    if (known?.templates && s.t && !known.templates.has(s.t) && !s.t.startsWith('gen_')) W(w, `template ${s.t} is not a known kit template`);
    if (!s.disabled) {
      for (const o of st) {
        const rr = (Math.hypot(s.w, s.d) + Math.hypot(o.s.w, o.s.d)) / 2;
        if (Math.hypot(o.s.x - s.x, o.s.z - s.z) < rr * 0.7) E(w, `overlaps ${o.s.id}`);
      }
      st.push({ s, w });
    }
  });
  // terrain layer
  const T = p.terrain;
  if (T !== undefined) {
    if (typeof T !== 'object' || T === null) E('terrain', 'must be an object');
    else {
      if (T.seed !== undefined && (!Number.isInteger(T.seed) || T.seed < 0 || T.seed > 0xffffffff)) E('terrain.seed', 'must be a 32-bit unsigned integer');
      const tids = new Set<string>();
      (T.roads || []).forEach((r, i) => {
        const w = `terrain.roads[${i}]${r?.id ? ' ' + r.id : ''}`;
        if (!str(r?.id)) E(w, 'needs an id'); else if (tids.has(r.id)) E(w, `duplicate id ${r.id}`); else tids.add(r.id);
        if (r.kind !== 'road' && r.kind !== 'street') E(w, "kind must be 'road' or 'street'");
        if (!(r.w > 1 && r.w <= 16)) E(w, 'width w must be 1..16 m');
        if (!Array.isArray(r.pts) || r.pts.length < 2) E(w, 'needs at least 2 points');
        else r.pts.forEach((q, k) => { if (!Number.isFinite(q?.x) || !Number.isFinite(q?.z)) E(`${w}.pts[${k}]`, 'x and z must be numbers'); else if (!inWorld(q.x, q.z)) E(`${w}.pts[${k}]`, 'outside the world'); });
      });
      (T.tunnels || []).forEach((t, i) => {
        const w = `terrain.tunnels[${i}]${t?.id ? ' ' + t.id : ''}`;
        if (!str(t?.id)) E(w, 'needs an id'); else if (tids.has(t.id)) E(w, `duplicate id ${t.id}`); else tids.add(t.id);
        for (const k of ['a', 'b'] as const) { const q = t?.[k]; if (!q || !Number.isFinite(q.x) || !Number.isFinite(q.z)) E(`${w}.${k}`, 'x and z must be numbers'); else if (!inWorld(q.x, q.z)) E(`${w}.${k}`, 'outside the world'); }
        if (t?.a && t?.b) { const L = Math.hypot(t.b.x - t.a.x, t.b.z - t.a.z); if (L < 30) E(w, 'shorter than 30 m'); if (L > 2000) W(w, 'longer than 2 km'); }
        if (t?.w !== undefined && !(t.w >= 3 && t.w <= 16)) E(w, 'width w must be 3..16 m');
        if (t?.depth !== undefined && !(t.depth >= 3 && t.depth <= 30)) E(w, 'depth must be 3..30 m');
      });
      const tr = T.trees;
      if (tr) {
        if (tr.density !== undefined && !(tr.density >= 0 && tr.density <= 4)) E('terrain.trees.density', 'must be 0..4 (1 = normal)');
        if (tr.minGap !== undefined && !(tr.minGap >= 0 && tr.minGap <= 60)) E('terrain.trees.minGap', 'must be 0..60 m');
        for (const k of ['road', 'town', 'camp'] as const) { const v = tr.clear?.[k]; if (v !== undefined && !(v >= 0 && v <= 400)) E(`terrain.trees.clear.${k}`, 'must be 0..400 m'); }
      }
    }
  }
  return out;
}

export function validateBundle(b: Bundle, known?: { templates?: Set<string>; mobiles?: Set<string> }): Issue[] {
  if (!b || b.schema !== SCHEMA_VERSION) return [{ level: 'error', where: 'bundle', msg: `schema must be ${SCHEMA_VERSION}` }];
  const out = validateCatalog(b.catalog);
  for (const p of Object.values(b.planets || {})) out.push(...validatePlanet(p, b.catalog, known));
  return out;
}
