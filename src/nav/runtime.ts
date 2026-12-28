/**
 * Navmesh at runtime: one streaming tiled Detour navmesh per planet.
 *
 *  - Tiles (32 m) within LOAD_R of the player are built in a Web Worker from the same solids the physics uses: terrain
 *    sampled from groundH (generated building floors included), kit instances (baked boxes, src/physics/world.ts
 *    instanceBoxes), generated buildings (their drawn boxes, doorways open) and tree trunks. Deep water is left out.
 *  - Built tiles are cached in IndexedDB under a hash of their input geometry, so a revisit or a reload adds them
 *    straight back; a change in the world (World DB edit, new kit bake) changes the hash and rebuilds just those tiles.
 *  - Tiles beyond UNLOAD_R leave the navmesh (kept in the cache).
 *
 * Who uses it:
 *  - townsfolk daily routes: legacy navPath (the GPU-rendered town grid + main-thread A*) answers from the navmesh when
 *    it covers both ends, so routes go through doors into generated buildings instead of treating them as walls;
 *  - creatures steered near the player (src/ai/steer.ts): when the straight line to their target is blocked, they follow
 *    a Detour path; every steered step is clamped to the navmesh surface (moveAlongSurface), so separation pushes and
 *    chases no longer walk NPCs through walls, buildings or trees.
 *
 * window.GG_NAV: { ready, stats, path, blocked, clamp, aim, tiles }. ?navdebug draws the navmesh; ?nonav switches it off.
 */
import * as THREE from 'three';
import { NavMesh, NavMeshQuery, getNavMeshPositionsAndIndices } from '@recast-navigation/core';
import { bridge, type Bridge } from '../bridge';
import { initRecast, navMeshParams, tileBounds, tileOf, TILE_M, TILE_PAD, TriSoup, hashGeometry, addTileBytes, RECAST } from './tilegen';
import { fnv, stable } from '../world/schema.ts';
import { instanceBoxes, kitBakeFor } from '../physics/world';

const LOAD_R = 176;     // metres around the player that get navmesh (NPC steering works within 140 m)
const UNLOAD_R = 280;
const TERRAIN_STEP = 2; // metres between terrain samples
const MAX_IN_FLIGHT = 3;
// any change to the Recast settings (or the terrain sampling) gives new cache keys, so old tiles are never reused
const NAV_VERSION = 'v1:' + fnv(stable({ RECAST, TERRAIN_STEP: 2 }));

export const navStats = { ready: false, tiles: 0, built: 0, cached: 0, empty: 0, failed: 0, buildMs: 0, collectMs: 0, paths: 0, meshPaths: 0, legacyPaths: 0, clamps: 0, detours: 0, planet: '', lastError: '' };

/* ---------------- IndexedDB tile cache ---------------- */
let idb: Promise<IDBDatabase | null> | null = null;
function db(): Promise<IDBDatabase | null> {
  return (idb ||= new Promise((res) => {
    try {
      const r = indexedDB.open('gg-nav', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('tiles');
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(null);
    } catch { res(null); }
  }));
}
async function cacheGet(key: string): Promise<Uint8Array | null | undefined> {
  const d = await db();
  if (!d) return undefined;
  return new Promise((res) => {
    try {
      const q = d.transaction('tiles').objectStore('tiles').get(key);
      q.onsuccess = () => res(q.result === undefined ? undefined : q.result ? new Uint8Array(q.result) : null);
      q.onerror = () => res(undefined);
    } catch { res(undefined); }
  });
}
async function cachePut(key: string, v: Uint8Array | null) {
  const d = await db();
  if (!d) return;
  try { d.transaction('tiles', 'readwrite').objectStore('tiles').put(v ? v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength) : null, key); } catch { /* quota */ }
}

/* ---------------- geometry for one tile ---------------- */
type KitRef = [THREE.InstancedMesh, number, any];
interface Planet {
  w: any;
  nm: NavMesh;
  q: NavMeshQuery;
  tiles: Map<string, { ref: number; hash: string }>;
  pending: Set<string>;
  kitIndex: Map<string, KitRef[]> | null;
  nature: { x: number; y: number; z: number; r: number; h: number }[] | null;
  debug: THREE.Mesh | null;
  debugDirty: boolean;
  kitCount: number;
  kitStable: number;
  /** bumped whenever the tile set is thrown away: a build started before then is discarded when it lands */
  gen: number;
}

function buildKitIndex(B: Bridge): Map<string, KitRef[]> {
  const idx = new Map<string, KitRef[]>();
  const M = new THREE.Matrix4(), pos = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(), half = new THREE.Vector3();
  for (const im of B.kitMeshes as THREE.InstancedMesh[]) {
    const { bake, skip } = kitBakeFor(B, im);
    if (skip) continue;
    const inst = bake ? (im.userData.inst as number[][]) : null, n = inst ? inst.length : im.count;
    if (!im.geometry.boundingBox) im.geometry.computeBoundingBox();
    const gr = im.geometry.boundingBox!.getSize(half).length() / 2;
    for (let i = 0; i < n; i++) {
      if (inst) M.fromArray(inst[i]); else im.getMatrixAt(i, M);
      M.decompose(pos, q, s);
      const r = gr * Math.max(Math.abs(s.x), Math.abs(s.z), 0.001) + 1;
      if (!Number.isFinite(pos.x) || !Number.isFinite(pos.z) || r > 400) continue;
      const [a, c] = tileOf(pos.x - r, pos.z - r), [b, d] = tileOf(pos.x + r, pos.z + r);
      for (let tx = a; tx <= b; tx++) for (let ty = c; ty <= d; ty++) {
        const k = tx + ',' + ty;
        (idx.get(k) || idx.set(k, []).get(k)!).push([im, i, bake]);
      }
    }
  }
  return idx;
}

function collect(B: Bridge, P: Planet, tx: number, ty: number) {
  const w = P.w, t = tileBounds(tx, ty);
  const x0 = t.x0 - TILE_PAD, x1 = t.x1 + TILE_PAD, z0 = t.z0 - TILE_PAD, z1 = t.z1 + TILE_PAD; // three space
  const S = new TriSoup();
  // terrain (three z = -legacy z)
  const nx = Math.ceil((x1 - x0) / TERRAIN_STEP), nz = Math.ceil((z1 - z0) / TERRAIN_STEP);
  const H = new Float32Array((nx + 1) * (nz + 1));
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const x = x0 + i * TERRAIN_STEP, z = z0 + j * TERRAIN_STEP;
    const h = B.groundH(w, x, -z);
    H[j * (nx + 1) + i] = Number.isFinite(h) ? h : 0;
  }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const xa = x0 + i * TERRAIN_STEP, za = z0 + j * TERRAIN_STEP, xb = xa + TERRAIN_STEP, zb = za + TERRAIN_STEP;
    if (B.waterDepth(w, (xa + xb) / 2, -(za + zb) / 2) > 0.9) continue; // deep water: not walkable
    const h = (ii: number, jj: number) => H[(j + jj) * (nx + 1) + i + ii];
    S.quad([xa, h(0, 0), za], [xb, h(1, 0), za], [xb, h(1, 1), zb], [xa, h(0, 1), zb]);
  }
  // kit instances: the boxes the physics would create
  P.kitIndex ||= buildKitIndex(B);
  for (const [im, i, bake] of P.kitIndex.get(tx + ',' + ty) || [])
    instanceBoxes(im, i, bake, (cx, cy, cz, hx, hy, hz, q) => {
      if (cx + hx < x0 - 50 || cx - hx > x1 + 50 || cz + hz < z0 - 50 || cz - hz > z1 + 50) return;
      S.box(cx, cy, cz, hx, hy, hz, q.x, q.y, q.z, q.w);
    });
  // generated buildings (legacy coords x, z; local -> three as the physics does)
  for (const G of w.genBuildings || []) {
    if (G.x + G.r < x0 || G.x - G.r > x1 || -G.z + G.r < z0 || -G.z - G.r > z1) continue;
    const qy = Math.sin(G.rot / 2), qw = Math.cos(G.rot / 2);
    for (const b of G.b.boxes) {
      if (!b.solid) continue;
      const wx = G.x + b.x * G.cos + b.z * G.sin, wz = -G.z - b.x * G.sin + b.z * G.cos, wy = G.y + b.y;
      if (![wx, wy, wz, b.hx, b.hy, b.hz].every(Number.isFinite)) continue;
      S.box(wx, wy, wz, b.hx, b.hy, b.hz, 0, qy, 0, qw);
    }
  }
  // tree trunks (as src/physics/world.ts streamNature sizes them)
  const grid: Map<string, any[]> | undefined = w._treeGrid;
  if (grid) {
    const lx0 = x0, lx1 = x1, lz0 = -z1, lz1 = -z0; // legacy z range
    for (let gx = Math.floor(lx0 / 200); gx <= Math.floor(lx1 / 200); gx++)
      for (let gz = Math.floor(lz0 / 200); gz <= Math.floor(lz1 / 200); gz++)
        for (const tr of grid.get(gx + ',' + gz) || []) {
          if (tr.x < lx0 - 1 || tr.x > lx1 + 1 || tr.z < lz0 - 1 || tr.z > lz1 + 1 || !Number.isFinite(tr.x)) continue;
          const h = Number.isFinite(tr.h) ? tr.h : 10 * Math.max(0.5, Math.min(3, (tr.b && tr.b.ts) || 1));
          const gy = Number.isFinite(tr.y) ? tr.y : B.groundH(w, tr.x, tr.z);
          const r = Math.max(0.16, Math.min(0.85, 0.08 + h * 0.022)), hh = Math.min(h * 0.32, 5) + r;
          S.box(tr.x, gy + hh, -tr.z, r, hh, r);
        }
  }
  // boulders and mesa pillars: solid in the physics (streamNature), so solid here too
  P.nature ||= natureInstances(B);
  for (const n of P.nature) {
    if (n.x + n.r < x0 || n.x - n.r > x1 || n.z + n.r < z0 || n.z - n.r > z1) continue;
    S.box(n.x, n.y + n.h / 2, n.z, n.r, n.h / 2, n.r);
  }
  return S.arrays();
}

/** the planet's boulders and pillars, as the physics finds and sizes them (three space) */
function natureInstances(B: Bridge): { x: number; y: number; z: number; r: number; h: number }[] {
  const out: { x: number; y: number; z: number; r: number; h: number }[] = [];
  const M = new THREE.Matrix4(), pos = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  B.G.ground.traverse((o: any) => {
    if (!o.isInstancedMesh) return;
    const g = o.geometry, p = g.parameters || {};
    const kind = g.type === 'DodecahedronGeometry' ? 'boulder' : g.type === 'CylinderGeometry' && p.radiusTop === 0.55 && p.radiusBottom === 1 ? 'pillar' : null;
    if (!kind) return;
    for (let i = 0; i < o.count; i++) {
      o.getMatrixAt(i, M);
      M.decompose(pos, q, s);
      if (![pos.x, pos.y, pos.z, s.x, s.y, s.z].every(Number.isFinite) || s.y < 0.8) continue;
      if (kind === 'boulder') { const r = Math.max(0.4, Math.min(s.x, s.z) * 0.75); out.push({ x: pos.x, y: pos.y - r, z: pos.z, r, h: r * 2 }); }
      else out.push({ x: pos.x, y: pos.y, z: pos.z, r: Math.max(s.x, s.z) * 0.8, h: s.y });
    }
  });
  return out;
}

/* ---------------- the service ---------------- */
export async function installNav(): Promise<void> {
  if (/[?&]nonav\b/.test(location.search)) return;
  const debugOn = /[?&]navdebug\b/.test(location.search);
  const B = await bridge();
  await initRecast();
  let worker: Worker | null = null;
  try { worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }); } catch (e) { navStats.lastError = 'no worker: ' + e; }
  let P: Planet | null = null, seq = 0;
  const waiting = new Map<number, (d: any) => void>();
  if (worker) worker.onmessage = (e) => { const f = waiting.get(e.data.id); waiting.delete(e.data.id); f?.(e.data); };
  const buildInWorker = (tx: number, ty: number, positions: Float32Array, indices: Uint32Array) => new Promise<any>((res) => {
    if (!worker) {
      // no worker (very old browser): build on the main thread, once per tile
      import('./tilegen').then((m) => { const t0 = performance.now(); res({ data: m.buildTile(tx, ty, positions, indices), ms: performance.now() - t0 }); });
      return;
    }
    const id = ++seq;
    waiting.set(id, res);
    worker.postMessage({ id, tx, ty, positions, indices }, [positions.buffer, indices.buffer]);
  });

  function reset(w: any) {
    if (P) { if (P.debug) { P.debug.parent?.remove(P.debug); P.debug.geometry.dispose(); } P.q.destroy(); P.nm.destroy(); }
    P = null;
    navStats.ready = false; navStats.tiles = 0;
    if (!w) return;
    const nm = new NavMesh();
    if (!nm.initTiled(navMeshParams())) { navStats.lastError = 'initTiled failed'; return; }
    P = { w, nm, q: new NavMeshQuery(nm, { maxNodes: 4096 }), tiles: new Map(), pending: new Set(), kitIndex: null, nature: null, debug: null, debugDirty: false, kitCount: -1, kitStable: 0, gen: 0 };
    navStats.planet = w.id;
  }

  async function loadTile(tx: number, ty: number) {
    const Pl = P!, key = tx + ',' + ty, gen = Pl.gen;
    Pl.pending.add(key);
    try {
      const t0 = performance.now();
      const { positions, indices } = collect(B, Pl, tx, ty);
      navStats.collectMs += performance.now() - t0;
      const hash = hashGeometry(positions, indices), ck = `${NAV_VERSION}|${Pl.w.id}|${key}|${hash}`;
      let data: Uint8Array | null | undefined = await cacheGet(ck);
      if (data === undefined) {
        const r = await buildInWorker(tx, ty, positions, indices);
        if (r.err) { navStats.failed++; navStats.lastError = r.err; }
        const built: Uint8Array | null = r.data || null;
        data = built;
        navStats.built++; navStats.buildMs += r.ms || 0;
        if (!r.err) cachePut(ck, built);
      } else navStats.cached++;
      if (P !== Pl || Pl.gen !== gen) return; // planet changed, or the kit set changed and the tiles were reset meanwhile
      if (!data) { navStats.empty++; Pl.tiles.set(key, { ref: 0, hash }); return; }
      const ref = addTileBytes(Pl.nm, tx, ty, data);
      Pl.tiles.set(key, { ref, hash });
      Pl.debugDirty = true;
    } catch (e) {
      navStats.failed++; navStats.lastError = String((e as Error)?.message || e);
    } finally {
      if (Pl.gen === gen) Pl.pending.delete(key);
      navStats.tiles = Pl.tiles.size;
      navStats.ready = [...Pl.tiles.values()].some((t) => t.ref);
      if (P === Pl) stream(); // keep the pipeline full
    }
  }

  // detail terrain swapped (src/terrain/detail.ts): ground and props moved under the old and new patch, so drop those tiles
  // (they rebuild from the new heights on the next stream) and anything in flight, which may have read the old ground
  addEventListener('gg:terrain-detail', (e: Event) => {
    const rects = ((e as CustomEvent).detail?.rects || []) as { x0: number; z0: number; x1: number; z1: number }[];
    if (!P || !rects.length) return;
    P.nature = null; P.kitIndex = null;
    for (const [k, t] of P.tiles) {
      const [tx, ty] = k.split(',').map(Number), b = tileBounds(tx, ty);
      // tile bounds are three space (z = -legacy z)
      const hit = rects.some((r) => b.x1 >= r.x0 && b.x0 <= r.x1 && -b.z0 >= r.z0 && -b.z1 <= r.z1);
      if (hit) { if (t.ref) P.nm.removeTile(t.ref); P.tiles.delete(k); }
    }
    if (P.pending.size) { P.gen++; P.pending.clear(); }
    P.debugDirty = true;
    navStats.tiles = P.tiles.size;
    navStats.ready = [...P.tiles.values()].some((t) => t.ref);
  });

  function stream() {
    const w = B.groundWorld;
    if (B.level !== 'ground' || !w) { if (P) reset(null); return; }
    if (!P || P.w !== w) reset(w);
    if (!P) return;
    // wait until the kits and generated buildings exist: tiles built before them would miss every wall
    if (!w.kitsApplied || !w.genBuildings) return;
    // kits finish loading over a few seconds: when the set of kit meshes changes, start again once it has settled
    const now = performance.now();
    if ((B.kitMeshes as any[]).length !== P.kitCount) {
      P.kitCount = (B.kitMeshes as any[]).length; P.kitStable = now; P.kitIndex = null; P.nature = null;
      for (const t of P.tiles.values()) if (t.ref) P.nm.removeTile(t.ref);
      P.tiles.clear(); P.pending.clear(); P.gen++; P.debugDirty = true; navStats.tiles = 0; navStats.ready = false;
    }
    if (now - P.kitStable < 1500) return;
    const p = B.play, x3 = p.x, z3 = -p.z;
    // unload far tiles
    for (const [k, t] of P.tiles) {
      const [tx, ty] = k.split(',').map(Number), b = tileBounds(tx, ty);
      if (Math.hypot((b.x0 + b.x1) / 2 - x3, (b.z0 + b.z1) / 2 - z3) > UNLOAD_R) { if (t.ref) P.nm.removeTile(t.ref); P.tiles.delete(k); P.debugDirty = true; }
    }
    if (P.pending.size >= MAX_IN_FLIGHT) return;
    // nearest missing tiles first, up to MAX_IN_FLIGHT builds at a time
    const [cx, cy] = tileOf(x3, z3), R = Math.ceil(LOAD_R / TILE_M) + 1, want: [number, number, number][] = [];
    for (let tx = cx - R; tx <= cx + R; tx++) for (let ty = cy - R; ty <= cy + R; ty++) {
      const k = tx + ',' + ty;
      if (P.tiles.has(k) || P.pending.has(k)) continue;
      const b = tileBounds(tx, ty), d = Math.hypot(Math.max(b.x0 - x3, 0, x3 - b.x1), Math.max(b.z0 - z3, 0, z3 - b.z1));
      if (d <= LOAD_R) want.push([d, tx, ty]);
    }
    want.sort((a, b) => a[0] - b[0]);
    for (const [, tx, ty] of want.slice(0, MAX_IN_FLIGHT - P.pending.size)) loadTile(tx, ty);
  }

  /* ---- queries (legacy coords in and out: x east, z north) ---- */
  const H = { x: 1.5, y: 4, z: 1.5 };
  const v3 = (w: any, x: number, z: number) => ({ x, y: B.groundH(w, x, z), z: -z });
  function covered(x: number, z: number) {
    if (!P) return false;
    const [tx, ty] = tileOf(x, -z), t = P.tiles.get(tx + ',' + ty);
    return !!(t && t.ref);
  }
  function path(x0: number, z0: number, x1: number, z1: number): { x: number; z: number }[] | null {
    if (!P || !covered(x0, z0) || !covered(x1, z1)) return null;
    navStats.paths++;
    const r = P.q.computePath(v3(P.w, x0, z0), v3(P.w, x1, z1), { halfExtents: H, maxPathPolys: 512 });
    if (!r.success || r.path.length < 1) return null;
    const end = r.path[r.path.length - 1];
    if (Math.hypot(end.x - x1, -end.z - z1) > 2.5) return null; // partial: the goal is off the mesh or not connected
    return r.path.slice(1).map((p) => ({ x: p.x, z: -p.z }));
  }
  function blocked(x0: number, z0: number, x1: number, z1: number): boolean {
    if (!P || !covered(x0, z0)) return false;
    const s = P.q.findNearestPoly(v3(P.w, x0, z0), { halfExtents: H });
    if (!s.success || !s.nearestRef) return false;
    const r = P.q.raycast(s.nearestRef, s.nearestPoint, { x: x1, y: s.nearestPoint.y, z: -z1 });
    return r.success && r.t < 0.999;
  }
  /** move from a to b along the navmesh surface: returns where the body may actually stand */
  function clamp(x0: number, z0: number, x1: number, z1: number): { x: number; z: number } | null {
    if (!P || !covered(x0, z0) || !covered(x1, z1)) return null;
    const s = P.q.findNearestPoly(v3(P.w, x0, z0), { halfExtents: H });
    if (!s.success || !s.nearestRef) return null;
    const r = P.q.moveAlongSurface(s.nearestRef, s.nearestPoint, { x: x1, y: s.nearestPoint.y, z: -z1 }, { maxVisitedSize: 16 });
    if (!r.success) return null;
    navStats.clamps++;
    return { x: r.resultPosition.x, z: -r.resultPosition.z };
  }
  /** for a steered creature: the point to head for now (its target, or the next corner of a path round what blocks it) */
  const plans = new WeakMap<object, { gx: number; gz: number; pts: { x: number; z: number }[]; t: number; bt: number; blocked: boolean }>();
  function aim(holder: object, u: any): { x: number; z: number } {
    const tg = u.target, now = performance.now();
    if (!P || !tg) return tg;
    let pl = plans.get(holder);
    if (!pl) { pl = { gx: NaN, gz: NaN, pts: [], t: 0, bt: 0, blocked: false }; plans.set(holder, pl); }
    if (now - pl.bt > 250) { pl.bt = now; pl.blocked = blocked(u.pos.x, u.pos.z, tg.x, tg.z); }
    if (!pl.blocked) { pl.pts.length = 0; return tg; }
    // re-plan when the goal moved or the plan is old; a failed plan (empty) also waits out the 1.5 s before retrying
    if (Math.hypot(pl.gx - tg.x, pl.gz - tg.z) > 2 || now - pl.t > 1500 || (!pl.pts.length && Number.isNaN(pl.gx))) {
      pl.t = now; pl.gx = tg.x; pl.gz = tg.z;
      const pts = path(u.pos.x, u.pos.z, tg.x, tg.z);
      pl.pts = pts || [];
      if (pts) navStats.detours++;
    }
    while (pl.pts.length > 1 && Math.hypot(pl.pts[0].x - u.pos.x, pl.pts[0].z - u.pos.z) < 1.2) pl.pts.shift();
    return pl.pts.length > 1 ? pl.pts[0] : tg;
  }

  /* ---- legacy hooks ---- */
  // townsfolk routes: the navmesh answers when it covers both ends; else the town grid as before
  B.wrap('navPath', (orig) => function (this: unknown, nav: any, x0: number, z0: number, x1: number, z1: number) {
    const p = path(x0, z0, x1, z1);
    if (p && p.length) { navStats.meshPaths++; return p; }
    navStats.legacyPaths++;
    return orig.call(this, nav, x0, z0, x1, z1);
  });
  let frame = 0;
  B.wrap('gameTick', (orig) => function (this: unknown, ...a: any[]) {
    const r = orig.apply(this, a);
    ++frame;
    if (debugOn && P && P.debugDirty && (frame & 31) === 0) drawDebug();
    return r;
  });

  function drawDebug() {
    if (!P) return;
    P.debugDirty = false;
    if (P.debug) { P.debug.parent?.remove(P.debug); P.debug.geometry.dispose(); }
    const [pos, idx] = getNavMeshPositionsAndIndices(P.nm);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos.map((v, i) => (i % 3 === 1 ? v + 0.12 : v)), 3));
    g.setIndex(idx);
    P.debug = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.38, depthWrite: false, wireframe: false }));
    const wire = new THREE.LineSegments(new THREE.WireframeGeometry(g), new THREE.LineBasicMaterial({ color: 0x0e7490, transparent: true, opacity: 0.7 }));
    P.debug.add(wire);
    P.debug.renderOrder = 4;
    B.G.ground.add(P.debug);
  }

  // streaming runs on its own clock (not the frame rate): a tile finishing starts the next one straight away
  setInterval(() => { try { stream(); } catch (e) { navStats.lastError = String(e); } }, 100);

  (window as any).GG_NAV = {
    get ready() { return navStats.ready; }, stats: navStats, path, blocked, clamp, aim, covered,
    get tiles() { return P ? [...P.tiles.keys()] : []; },
    get planet() { return P; },
  };
}
