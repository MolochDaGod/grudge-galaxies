/**
 * Detail terrain: a 640 m patch of ground at 2.5 m resolution that follows the player.
 *
 * The planet's ground mesh is one 16 km plane with ~57 m cells, so hills are faceted, roads are draped over coarse
 * triangles and nothing narrower than a cell (a road bed, a ditch, a tunnel trench) can exist. Inside the patch:
 *   - heights come from the full-detail terrain function (B.fn.groundRaw: noise, SWG height samples, town plateaus,
 *     building pads), plus road beds cut along every road (a smoothed grade across the road and its shoulders), plus
 *     tunnel trenches from the World DB, plus fine relief away from towns and roads;
 *   - the last 40 m blend into the coarse mesh, so the patch meets it exactly at its edge (no seam, no crack);
 *   - the coarse ground and coarse road ribbons cut a hole where the patch is (shader discard), and the patch draws
 *     its own road ribbons lying on the beds;
 *   - every height query (hGridAt / groundH: feet, NPCs, props, the navmesh) and the player's physics heightfield use
 *     the patch, so what you see is what you stand on;
 *   - trees and kit props inside the patch are re-seated on the new ground, and the patch's physics colliders rebuilt.
 *
 * A new patch is built a few rows per frame when the player is 112 m from the current centre, then swapped in at once.
 * ?nodetail switches it off. window.GG_DETAIL has stats.
 */
import * as THREE from 'three';
import { bridge } from '../bridge';

const SIZE = 640;             // metres
const STEP = 2.5;             // metres between vertices
const N = SIZE / STEP + 1;    // 257
const HALF = SIZE / 2;
const BAND = 40;              // metres blended into the coarse mesh at the edge
const RECENTRE = 112;         // metres from the centre before a new patch is built
const SNAP = 32;              // patch centres sit on a 32 m grid
const SLICE_MS = 3;
const BIN = 16, NB = Math.ceil(SIZE / BIN) + 1;          // build budget per frame

export const detailStats = { builds: 0, lastBuildMs: 0, swapMs: 0, sliceMsMax: 0, swaps: 0, roadsInPatch: 0, reseatedTrees: 0, reseatedProps: 0, centre: [0, 0] as [number, number], active: false };

interface Seg { ax: number; az: number; ah: number; bx: number; bz: number; bh: number; w: number }
interface Tunnel { ax: number; az: number; bx: number; bz: number; w: number; depth: number; ha: number; hb: number }
interface Patch {
  w: any; cx: number; cz: number; H: Float32Array; BW: Float32Array; segs: Seg[]; bins: Map<number, Seg[]>; tunnels: Tunnel[];
  mesh: THREE.Mesh | null; roads: THREE.Mesh[]; roofs: THREE.Object3D | null;
  roofBoxes: { x: number; y: number; z: number; hx: number; hy: number; hz: number; yaw: number }[];
}

/**
 * Smooth base height: Catmull-Rom bicubic through the coarse ground grid. The raw terrain function swings tens of metres
 * inside one 57 m cell (SWG height samples, ridge noise), which the coarse grid has always low-passed away and which
 * every placement, town and NPC is tuned to; the bicubic keeps those heights at the grid points but replaces the flat
 * facets and creases between them with curved ground.
 */
function cubicH(w: any, x: number, z: number, HALFW: number): number {
  const G = w.hGrid, N = G.N, H = G.H as Float32Array;
  const fx = (x + HALFW) / G.cell, fy = (HALFW - z) / G.cell;
  const ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
  const at = (c: number, r: number) => H[Math.max(0, Math.min(N - 1, r)) * N + Math.max(0, Math.min(N - 1, c))];
  const cr = (p0: number, p1: number, p2: number, p3: number, t: number) => p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
  const row = (r: number) => cr(at(ix - 1, r), at(ix, r), at(ix + 1, r), at(ix + 2, r), tx);
  return cr(row(iy - 1), row(iy), row(iy + 1), row(iy + 2), ty);
}

const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** distance from p to segment ab, with the parameter along it */
function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / L));
  return { d: Math.hypot(ax + dx * t - px, az + dz * t - pz), t };
}

/** add a rectangular hole (three-space xz) to a material, keeping whatever onBeforeCompile it already has */
function addHole(mat: THREE.Material, hole: { value: THREE.Vector4 }) {
  const m = mat as any;
  if (m.userData.detailHole) return;
  m.userData.detailHole = true;
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh: any, r: any) => {
    if (prev) prev.call(m, sh, r);
    sh.uniforms.uHole = hole;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vHoleXZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHoleXZ=(modelMatrix*vec4(transformed,1.)).xz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec4 uHole;varying vec2 vHoleXZ;')
      .replace('#include <clipping_planes_fragment>', 'if(vHoleXZ.x>uHole.x&&vHoleXZ.x<uHole.z&&vHoleXZ.y>uHole.y&&vHoleXZ.y<uHole.w)discard;\n#include <clipping_planes_fragment>');
  };
  const key = m.customProgramCacheKey ? m.customProgramCacheKey.bind(m) : () => '';
  m.customProgramCacheKey = () => key() + '|hole';
  m.needsUpdate = true;
}

export async function installDetailTerrain(): Promise<void> {
  if (/[?&]nodetail\b/.test(location.search)) return;
  const B = await bridge();
  const hole = { value: new THREE.Vector4(1e9, 1e9, -1e9, -1e9) };
  let cur: Patch | null = null, job: { p: Patch; row: number; t0: number } | null = null, world: any = null, physApplied: any = null;
  // kit part instances with their placement height, the ground under their kit's base, and the shared base matrix
  type KitRec = { im: THREE.InstancedMesh; i: number; bx: number; bz: number; y0: number; g0: number; base: number[] | null; b0: number };
  let kitIdx: { w: any; first: any; n: number; list: KitRec[] } | null = null;

  /* ---- roads and tunnels near a centre ---- */
  function roadSegs(w: any, cx: number, cz: number): Seg[] {
    const out: Seg[] = [], R = HALF + 60;
    let roads: { kind: string; w: number; pts: { x: number; z: number }[] }[] = [];
    try { roads = B.fn.planRoads(w).roads || []; } catch { return out; }
    for (const r of roads) {
      if (!r.pts || r.pts.length < 2) continue;
      // resample every 4 m inside the window (+ a margin so the grade is smooth at the patch edge)
      const pts: { x: number; z: number }[] = [];
      for (let i = 1; i < r.pts.length; i++) {
        const a = r.pts[i - 1], b = r.pts[i], L = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(1, Math.ceil(L / 4));
        for (let k = 0; k < n; k++) { const x = a.x + (b.x - a.x) * k / n, z = a.z + (b.z - a.z) * k / n; if (Math.abs(x - cx) < R + 60 && Math.abs(z - cz) < R + 60) pts.push({ x, z }); else if (pts.length && pts[pts.length - 1] !== null) pts.push({ x: NaN, z: NaN }); }
      }
      const last = r.pts[r.pts.length - 1];
      if (Math.abs(last.x - cx) < R + 60 && Math.abs(last.z - cz) < R + 60) pts.push({ x: last.x, z: last.z });
      // runs of consecutive valid points
      let run: { x: number; z: number }[] = [];
      const flush = () => {
        if (run.length >= 2) {
          const raw = run.map((p) => cubicH(w, p.x, p.z, B.HALF));
          // smoothed grade: a 7-sample (24 m) moving average, so the bed follows the land without every bump
          const sm = raw.map((_, i) => { let s = 0, n = 0; for (let k = -3; k <= 3; k++) { const j = i + k; if (j >= 0 && j < raw.length) { s += raw[j]; n++; } } return s / n; });
          for (let i = 1; i < run.length; i++) out.push({ ax: run[i - 1].x, az: run[i - 1].z, ah: sm[i - 1], bx: run[i].x, bz: run[i].z, bh: sm[i], w: r.w || 4 });
        }
        run = [];
      };
      for (const p of pts) { if (Number.isFinite(p.x)) run.push(p); else flush(); }
      flush();
    }
    return out;
  }
  function tunnelsNear(w: any, cx: number, cz: number): Tunnel[] {
    const WDB = (window as any).GG_WORLDDB, T = WDB?.db?.planets?.[w.id]?.terrain?.tunnels || [];
    // keep a tunnel when its segment's box overlaps the patch (plus a margin): a long tunnel can cross the patch with both
    // portals far outside it; vertexH then measures the real distance to the segment
    const M = HALF + 100;
    return T.filter((t: any) => !t.disabled && Math.max(t.a.x, t.b.x) > cx - M && Math.min(t.a.x, t.b.x) < cx + M && Math.max(t.a.z, t.b.z) > cz - M && Math.min(t.a.z, t.b.z) < cz + M)
      .map((t: any) => ({ ax: t.a.x, az: t.a.z, bx: t.b.x, bz: t.b.z, w: t.w || 6, depth: t.depth || 8, ha: cubicH(w, t.a.x, t.a.z, B.HALF), hb: cubicH(w, t.b.x, t.b.z, B.HALF) }));
  }

  /* ---- one vertex ---- */
  function vertexH(p: Patch, x: number, z: number, flat: { x: number; z: number; r: number }[], seed: number): number {
    const w = p.w;
    let h = cubicH(w, x, z, B.HALF);
    // building pads stay exactly level (the analytic pad heights; pads are what kits stand on)
    const pad = B.fn.padAt(w, x, z);
    if (pad) h += (pad.base - h) * pad.k;
    // road bed: the nearest road's smoothed grade across its width, easing out over 3.5 m of shoulder
    let kr = 0, bed = h;
    const bl = p.bins.get(Math.floor((z - p.cz + HALF) / BIN) * NB + Math.floor((x - p.cx + HALF) / BIN));
    if (bl) for (const s of bl) {
      const m = s.w / 2 + 4;
      if (x < Math.min(s.ax, s.bx) - m || x > Math.max(s.ax, s.bx) + m || z < Math.min(s.az, s.bz) - m || z > Math.max(s.az, s.bz) + m) continue;
      const { d, t } = segDist(x, z, s.ax, s.az, s.bx, s.bz), k = 1 - smooth(s.w / 2 + 0.4, s.w / 2 + 4, d);
      if (k > kr) { kr = k; bed = s.ah + (s.bh - s.ah) * t; }
    }
    h = h + (bed - h) * kr;
    // tunnel trench: the road dives under the hill; its arched roof is drawn (and walkable) at the old surface
    for (const tn of p.tunnels) {
      const { d, t } = segDist(x, z, tn.ax, tn.az, tn.bx, tn.bz);
      if (d > tn.w / 2 + 3) continue;
      const along = Math.min(t, 1 - t) * Math.hypot(tn.bx - tn.ax, tn.bz - tn.az); // metres from the nearer portal
      // the floor runs on the straight grade between the portals (through the hill), at least `depth` below the
      // surface, never more than 30 m down; it eases in over the first 14 m from each portal
      const grade = tn.ha + (tn.hb - tn.ha) * t, ramp = smooth(0, 14, along);
      const floor = Math.max(h - 30, Math.min(h - tn.depth * ramp, grade + (h - grade) * (1 - ramp)));
      const k = 1 - smooth(tn.w / 2, tn.w / 2 + 3, d);
      h += (floor - h) * k;
    }
    // fine relief, faded out on roads and inside towns and camps
    let calm = kr;
    for (const f of flat) { const d = Math.hypot(x - f.x, z - f.z); if (d < f.r + 60) calm = Math.max(calm, 1 - smooth(f.r, f.r + 60, d)); }
    if (calm < 1) h += ((B.fn.fbm(x / 23, 0.37, z / 23, seed, 3) - 0.5) * 1.3 + (B.fn.fbm(x / 6.5, 1.7, z / 6.5, seed + 9, 2) - 0.5) * 0.3) * (1 - calm);
    // blend into the coarse mesh at the edge
    const e = Math.min(x - (p.cx - HALF), p.cx + HALF - x, z - (p.cz - HALF), p.cz + HALF - z);
    if (e < BAND) { const c = B.fn.hGridCoarse(w, x, z), k = smooth(0, BAND, e); h = c + (h - c) * k; }
    return Number.isFinite(h) ? h : B.fn.hGridCoarse(w, x, z);
  }

  function startBuild(w: any, cx: number, cz: number) {
    const segs = roadSegs(w, cx, cz), bins = new Map<number, Seg[]>();
    // 16 m buckets: each vertex only tests the road segments whose shoulders reach its bucket
    for (const sg of segs) {
      const m = sg.w / 2 + 4;
      const b0x = Math.floor((Math.min(sg.ax, sg.bx) - m - cx + HALF) / BIN), b1x = Math.floor((Math.max(sg.ax, sg.bx) + m - cx + HALF) / BIN);
      const b0z = Math.floor((Math.min(sg.az, sg.bz) - m - cz + HALF) / BIN), b1z = Math.floor((Math.max(sg.az, sg.bz) + m - cz + HALF) / BIN);
      for (let bx = Math.max(0, b0x); bx <= Math.min(NB - 1, b1x); bx++) for (let bz = Math.max(0, b0z); bz <= Math.min(NB - 1, b1z); bz++) {
        const k = bz * NB + bx; let L = bins.get(k); if (!L) bins.set(k, (L = [])); L.push(sg);
      }
    }
    const p: Patch = { w, cx, cz, H: new Float32Array(N * N), BW: new Float32Array(N * N * 4), segs, bins, tunnels: tunnelsNear(w, cx, cz), mesh: null, roads: [], roofs: null, roofBoxes: [] };
    job = { p, row: 0, t0: performance.now() };
  }
  function stepBuild() {
    if (!job) return;
    const { p } = job, w = p.w, x0 = p.cx - HALF, z0 = p.cz - HALF, seed = (w.seed || 1) % 100000 + 77;
    const flat = (w.pois || []).filter((q: any) => (q.cat === 'city' || q.cat === 'camp') && Math.abs(q.x - p.cx) < HALF + q.r + 60 && Math.abs(q.z - p.cz) < HALF + q.r + 60).map((q: any) => ({ x: q.x, z: q.z, r: q.r }));
    const t0 = performance.now();
    let r = job.row;
    while (r < N) {
      for (let c = 0; c < N; c++) {
        const x = x0 + c * STEP, z = z0 + r * STEP, i = r * N + c;
        p.H[i] = vertexH(p, x, z, flat, seed);
        // biome splat weights for the ground shader, done here so the swap frame does not pay for 66k lookups
        if ((c & 1) === 0 || c === N - 1) { const W = B.fn.biomeWeights(w, x, z); for (let k = 0; k < 4; k++) p.BW[i * 4 + k] = W[k] || 0; }
        else for (let k = 0; k < 4; k++) p.BW[i * 4 + k] = -1; // filled from neighbours below
      }
      for (let c = 1; c < N - 1; c += 2) for (let k = 0; k < 4; k++) { const i = r * N + c; p.BW[i * 4 + k] = (p.BW[(i - 1) * 4 + k] + p.BW[(i + 1) * 4 + k]) / 2; }
      r++;
      if (performance.now() - t0 > SLICE_MS) break;
    }
    const end = r;
    job.row = end;
    detailStats.sliceMsMax = Math.max(detailStats.sliceMsMax, Math.round(performance.now() - t0));
    if (end >= N) { detailStats.lastBuildMs = Math.round(performance.now() - job.t0); detailStats.builds++; swapIn(p); job = null; }
  }

  /* ---- draw ---- */
  function makeMesh(p: Patch): THREE.Mesh {
    const w = p.w, x0 = p.cx - HALF, z0 = p.cz - HALF, pos = new Float32Array(N * N * 3), col = new Float32Array(N * N * 3);
    const G = w.surfGrid;
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const i = r * N + c, x = x0 + c * STEP, z = z0 + r * STEP;
      pos[i * 3] = x; pos[i * 3 + 1] = p.H[i]; pos[i * 3 + 2] = -z;
      // surface colour: bilinear from the coarse surface grid (the same colours the far ground uses)
      if (G) {
        const fx = (x + G.cell * (G.N - 1) / 2) / G.cell, fy = (z * -1 + G.cell * (G.N - 1) / 2) / G.cell;
        const ix = Math.max(0, Math.min(G.N - 2, Math.floor(fx))), iy = Math.max(0, Math.min(G.N - 2, Math.floor(fy))), tx = fx - ix, ty = fy - iy;
        for (let k = 0; k < 3; k++) {
          const a = G.cols[(iy * G.N + ix) * 3 + k], b = G.cols[(iy * G.N + ix + 1) * 3 + k], cc = G.cols[((iy + 1) * G.N + ix) * 3 + k], d = G.cols[((iy + 1) * G.N + ix + 1) * 3 + k];
          col[i * 3 + k] = (a * (1 - tx) + b * tx) * (1 - ty) + (cc * (1 - tx) + d * tx) * ty;
        }
      } else col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = 0.6;
    }
    const idx = new Uint32Array((N - 1) * (N - 1) * 6);
    let o = 0;
    // the same split as sample(): triangles (r,c)(r,c+1)(r+1,c) and (r+1,c+1)(r+1,c)(r,c+1); wound so normals face up
    for (let r = 0; r < N - 1; r++) for (let c = 0; c < N - 1; c++) {
      const a = r * N + c, b = a + 1, d = a + N, e = d + 1;
      idx[o++] = a; idx[o++] = d; idx[o++] = b; idx[o++] = e; idx[o++] = b; idx[o++] = d;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeVertexNormals();
    const nrm = g.getAttribute('normal');
    if (nrm.getY(Math.floor(N * N / 2)) < 0) { for (let k = 0; k < idx.length; k += 3) { const t = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = t; } g.index!.needsUpdate = true; g.computeVertexNormals(); }
    g.computeBoundingSphere();
    // the planet's ground material (biome splat textures), built on an empty stand-in so it does not recompute the weights
    const stub = new THREE.BufferGeometry(), sp = new THREE.BufferAttribute(new Float32Array(0), 3);
    const mat = B.fn.groundMaterial(w, stub, sp);
    g.setAttribute('aBw', new THREE.BufferAttribute(p.BW, 4));
    const m = new THREE.Mesh(g, mat);
    m.name = 'detail-terrain';
    m.receiveShadow = true;
    return m;
  }
  function makeRoads(p: Patch): THREE.Mesh[] {
    const w = p.w, byKind: Record<string, { pos: number[]; uv: number[]; idx: number[] }> = {};
    let roads: { kind: string; w: number; pts: { x: number; z: number }[] }[] = [];
    try { roads = B.fn.planRoads(w).roads || []; } catch { return []; }
    const inside = (x: number, z: number) => Math.abs(x - p.cx) < HALF - 1 && Math.abs(z - p.cz) < HALF - 1;
    let count = 0;
    for (const r of roads) {
      const kind = r.kind === 'street' ? 'street' : 'road';
      const G = byKind[kind] || (byKind[kind] = { pos: [], uv: [], idx: [] });
      // densify every 3 m and keep runs inside the patch
      const pts: ({ x: number; z: number } | null)[] = [];
      for (let i = 1; i < r.pts.length; i++) {
        const a = r.pts[i - 1], b = r.pts[i], L = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(1, Math.ceil(L / 3));
        for (let k = 0; k <= n; k++) { const x = a.x + (b.x - a.x) * k / n, z = a.z + (b.z - a.z) * k / n; pts.push(inside(x, z) ? { x, z } : null); }
      }
      let run: { x: number; z: number }[] = [];
      const flush = () => {
        if (run.length >= 2) {
          count++;
          let v = 0;
          const base = G.pos.length / 3;
          run.forEach((pt, i) => {
            const a = run[Math.max(0, i - 1)], b = run[Math.min(run.length - 1, i + 1)], L = Math.hypot(b.x - a.x, b.z - a.z) || 1, nx = -(b.z - a.z) / L, nz = (b.x - a.x) / L;
            if (i) v += Math.hypot(pt.x - run[i - 1].x, pt.z - run[i - 1].z) / (r.w * 2);
            for (const s of [-1, 1]) { const x = pt.x + nx * s * r.w / 2, z = pt.z + nz * s * r.w / 2; const sh = sample(p, x, z); G.pos.push(x, (sh ?? B.fn.hGridCoarse(w, x, z)) + 0.06, -z); /* a ribbon edge can poke past the patch */ G.uv.push(s < 0 ? 0 : 1, v); }
            if (i) { const k = base + i * 2; G.idx.push(k - 2, k - 1, k, k - 1, k + 1, k); }
          });
        }
        run = [];
      };
      for (const pt of pts) { if (pt) run.push(pt); else flush(); }
      flush();
    }
    detailStats.roadsInPatch = count;
    const out: THREE.Mesh[] = [];
    for (const kind in byKind) {
      const G = byKind[kind];
      if (!G.idx.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(G.pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(G.uv, 2));
      g.setIndex(G.idx);
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: B.fn.roadTexture(w, kind === 'street' ? 'cobble' : 'dirt'), side: THREE.DoubleSide, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
      m.renderOrder = 1;
      m.name = 'detail-road';
      out.push(m);
    }
    return out;
  }
  /** cut-and-cover tunnels: an arched roof over the trench at the old surface, with portal rings */
  function makeRoofs(p: Patch): THREE.Object3D | null {
    if (!p.tunnels.length) return null;
    const grp = new THREE.Group();
    grp.name = 'detail-tunnels';
    const mat = new THREE.MeshLambertMaterial({ color: 0x6b6258, side: THREE.DoubleSide });
    const ring = new THREE.MeshLambertMaterial({ color: 0x8a7f70 });
    for (const t of p.tunnels) {
      // yaw in three space (z = -legacy z): a rotation about +y that points local +z along the tunnel
      const L = Math.hypot(t.bx - t.ax, t.bz - t.az), yaw = Math.atan2(t.bx - t.ax, -(t.bz - t.az)), n = Math.max(2, Math.ceil(L / 6));
      for (let k = 0; k < n; k++) {
        const f0 = k / n, f1 = (k + 1) / n, fm = (f0 + f1) / 2, x = t.ax + (t.bx - t.ax) * fm, z = t.az + (t.bz - t.az) * fm;
        const floor = sample(p, x, z), top = B.fn.groundRaw(p.w, x, z);
        if (floor === null || top - floor < 3.2) continue; // open cutting near the portals: no roof
        const arch = new THREE.Mesh(new THREE.CylinderGeometry(t.w / 2 + 0.4, t.w / 2 + 0.4, L / n + 0.05, 14, 1, true, Math.PI / 2, Math.PI), mat);
        arch.rotation.set(Math.PI / 2, 0, 0);
        const holder = new THREE.Group();
        holder.add(arch);
        holder.position.set(x, floor + Math.min(top - floor - 0.6, 4.6) - t.w / 2 * 0.2, -z);
        holder.rotation.y = yaw;
        grp.add(holder);
        // a solid slab on the vault (its stone thickness): you can walk along the top of the gallery, and not fall in
        const crown = holder.position.y + t.w / 2 + 0.4, ht = 0.6;
        p.roofBoxes.push({ x, y: crown + ht / 2, z: -z, hx: t.w / 2 + 1.2, hy: ht / 2, hz: L / n / 2 + 0.05, yaw });
      }
      for (const [x, z] of [[t.ax, t.az], [t.bx, t.bz]]) {
        const floor = sample(p, x, z);
        if (floor === null) continue;
        const r = new THREE.Mesh(new THREE.TorusGeometry(t.w / 2 + 0.6, 0.55, 8, 20, Math.PI), ring);
        r.position.set(x, floor, -z);
        r.rotation.y = yaw;
        grp.add(r);
      }
    }
    return grp;
  }

  /** height inside a patch (same triangle split as the mesh); null outside */
  function sample(p: Patch, x: number, z: number): number | null {
    const fx = (x - (p.cx - HALF)) / STEP, fy = (z - (p.cz - HALF)) / STEP;
    if (fx < 0 || fy < 0 || fx > N - 1 || fy > N - 1) return null;
    const ix = Math.min(N - 2, Math.floor(fx)), iy = Math.min(N - 2, Math.floor(fy)), tx = fx - ix, ty = fy - iy, H = p.H;
    const a = H[iy * N + ix], b = H[iy * N + ix + 1], c = H[(iy + 1) * N + ix], d = H[(iy + 1) * N + ix + 1];
    return tx + ty < 1 ? a + (b - a) * tx + (c - a) * ty : d + (c - d) * (1 - tx) + (b - d) * (1 - ty);
  }

  /** remove a retired patch's objects and free what it owns (geometries, its own materials; shared textures stay) */
  function retire(pp: Patch) {
    for (const o of [pp.mesh, ...pp.roads, pp.roofs]) {
      if (!o) continue;
      B.G.ground.remove(o);
      o.traverse((c: any) => {
        c.geometry?.dispose?.();
        for (const m of ([] as any[]).concat(c.material || [])) { B.fn.unregisterMaterial?.(m); m.dispose?.(); }
      });
    }
  }

  /* ---- re-seat trees and kit props on the new ground ---- */
  function kitIndexFor(w: any): KitRec[] {
    const K = B.kitMeshes as THREE.InstancedMesh[];
    // buildGround recreates the kit meshes on every visit: the index is only good for the exact set it was built from
    if (kitIdx && kitIdx.w === w && kitIdx.first === K[0] && kitIdx.n === K.length) return kitIdx.list;
    const L: KitRec[] = [], b0s = new Map<number[], number>();
    const M = new THREE.Matrix4();
    for (const im of K) {
      if (!im || !im.isInstancedMesh) continue;
      const inst = im.userData.inst as number[][] | undefined;
      for (let i = 0; i < im.count; i++) {
        im.getMatrixAt(i, M);
        const y = M.elements[13], base = inst && inst[i] ? inst[i] : null;
        const bx = base ? base[12] : M.elements[12], bz = base ? -base[14] : -M.elements[14];
        if (!Number.isFinite(bx) || !Number.isFinite(bz)) continue;
        if (base && !b0s.has(base)) b0s.set(base, base[13]);
        L.push({ im, i, bx, bz, y0: y, g0: B.fn.hGridCoarse(w, bx, bz), base, b0: base ? b0s.get(base)! : 0 });
      }
    }
    kitIdx = { w, first: K[0], n: K.length, list: L };
    return L;
  }
  function reseat(w: any, rects: { x0: number; z0: number; x1: number; z1: number }[]) {
    const inR = (x: number, z: number) => rects.some((r) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1);
    // trees: near models read t.y each refresh; impostors keep a cached matrix
    let nt = 0;
    const dirty = new Set<THREE.InstancedMesh>();
    for (const t of w._trees || []) {
      if (!inR(t.x, t.z)) continue;
      const y = B.groundH(w, t.x, t.z);
      if (Math.abs(y - t.y) < 0.02) continue;
      t.y = y; nt++;
      if (t.cm && t.im) { t.cm.elements[13] = y - 0.1; t.im.setMatrixAt(t.i, t.cm); dirty.add(t.im); }
    }
    // kit props: keep each prop's height above the ground it was placed on
    let np = 0;
    const M = new THREE.Matrix4();
    for (const k of kitIndexFor(w)) {
      if (!inR(k.bx, k.bz)) continue;
      // one ground change per kit instance, measured under its base: every part moves by it, the shared base too
      const dg = B.groundH(w, k.bx, k.bz) - k.g0, y = k.y0 + dg;
      k.im.getMatrixAt(k.i, M);
      if (Math.abs(M.elements[13] - y) < 0.02) continue;
      M.elements[13] = y;
      k.im.setMatrixAt(k.i, M);
      if (k.base) k.base[13] = k.b0 + dg;
      dirty.add(k.im); np++;
    }
    // talus boulders (collider source, scanned meshes) and mesa pillars: same rule, so rocks and their colliders stay on the ground
    for (const r of (w._boulders || []) as any[]) {
      if (!inR(r.x, r.z)) continue;
      const y = B.groundH(w, r.x, r.z) + r.sz * 0.15, dy = y - r.y;
      if (Math.abs(dy) < 0.02) continue;
      r.y = y; np++;
      for (const [im, k] of [[w._boulderMesh, r.i], ...(r.scan || [])] as [THREE.InstancedMesh, number][]) {
        if (!im) continue;
        im.getMatrixAt(k, M); M.elements[13] += dy; im.setMatrixAt(k, M); dirty.add(im);
      }
    }
    const PM = w._pillarMesh as THREE.InstancedMesh | undefined;
    for (const r of (w._pillars || []) as any[]) {
      if (!PM || !inR(r.x, r.z)) continue;
      const y = B.groundH(w, r.x, r.z) - 1;
      PM.getMatrixAt(r.i, M);
      if (Math.abs(M.elements[13] - y) < 0.02) continue;
      M.elements[13] = y; PM.setMatrixAt(r.i, M); dirty.add(PM); np++;
    }
    for (const m of dirty) m.instanceMatrix.needsUpdate = true;
    detailStats.reseatedTrees += nt; detailStats.reseatedProps += np;
    return nt + np;
  }

  function swapIn(p: Patch) {
    const w = p.w, old = cur, ts = performance.now();
    p.mesh = makeMesh(p);
    B.G.ground.add(p.mesh);
    cur = p;
    // height queries read the patch from now on
    w.detail = { ready: true, cx: p.cx, cz: p.cz, size: SIZE, step: STEP, N, H: p.H, sample: (x: number, z: number) => (Math.abs(x - p.cx) < HALF - 0.5 && Math.abs(z - p.cz) < HALF - 0.5 ? sample(p, x, z) : null) };
    p.roads = makeRoads(p);
    for (const m of p.roads) B.G.ground.add(m);
    p.roofs = makeRoofs(p);
    if (p.roofs) B.G.ground.add(p.roofs);
    // the coarse ground and coarse roads cut a hole where the patch is
    hole.value.set(p.cx - HALF + 0.5, -(p.cz + HALF) + 0.5, p.cx + HALF - 0.5, -(p.cz - HALF) - 0.5);
    if (w.groundMesh) addHole(w.groundMesh.material, hole);
    for (const m of w.roadMeshes || []) addHole(m.material, hole);
    if (old) retire(old);
    const rects = [{ x0: p.cx - HALF, z0: p.cz - HALF, x1: p.cx + HALF, z1: p.cz + HALF }];
    if (old) rects.push({ x0: old.cx - HALF, z0: old.cz - HALF, x1: old.cx + HALF, z1: old.cz + HALF });
    const moved = reseat(w, rects);
    applyPhysics(moved > 0);
    detailStats.swapMs = Math.round(performance.now() - ts);
    detailStats.swaps++; detailStats.centre = [p.cx, p.cz]; detailStats.active = true;
    // the navmesh rebuilds its tiles under the old and the new patch (src/nav/runtime.ts)
    window.dispatchEvent(new CustomEvent('gg:terrain-detail', { detail: { cx: p.cx, cz: p.cz, size: SIZE, rects } }));
  }
  function applyPhysics(restatic: boolean) {
    const PH = (window as any).GG_PHYSICS?.planet;
    if (!PH || !cur) return;
    PH.setTerrainPatch({ cx: cur.cx, cz: cur.cz, size: SIZE, N, H: cur.H });
    PH.setTunnelRoofs?.(cur.roofBoxes);
    if (restatic && PH.restatic) PH.restatic();
    physApplied = PH;
  }
  function reset() {
    if (cur) { const rects = [{ x0: cur.cx - HALF, z0: cur.cz - HALF, x1: cur.cx + HALF, z1: cur.cz + HALF }]; retire(cur); dispatchEvent(new CustomEvent('gg:terrain-detail', { detail: { rects } })); }
    if (physApplied && physApplied.setTunnelRoofs) { try { physApplied.setTunnelRoofs([]); } catch { /* gone */ } }
    // hand the ground back to the coarse collider (drops the patch collider), on the physics the patch was applied to
    if (physApplied && physApplied.setTerrainPatch) { try { physApplied.setTerrainPatch(null); } catch { /* that physics world is gone */ } }
    if (world) world.detail = null;
    cur = null; job = null; physApplied = null; detailStats.active = false;
    hole.value.set(1e9, 1e9, -1e9, -1e9);
  }

  let frame = 0;
  B.wrap('gameTick', (orig) => function (this: unknown, ...a: any[]) {
    const r = orig.apply(this, a);
    try {
      const w = B.groundWorld;
      if (B.level !== 'ground' || !w || !w.hGrid) { if (cur || job) reset(); world = null; return r; }
      if (w !== world) { reset(); world = w; }
      if (job) { stepBuild(); return r; }
      if ((++frame & 7) !== 0) return r;
      const PH = (window as any).GG_PHYSICS?.planet;
      if (cur && PH && PH !== physApplied) applyPhysics(false);
      if (!w.kitsApplied) return r;
      if (B.groundMode === 'overhead') return r; // the far view needs no detail
      const px = B.groundMode === 'play' ? B.play.x : B.cam.position.x;
      const pz = B.groundMode === 'play' ? B.play.z : -B.cam.position.z;
      if (!Number.isFinite(px) || !Number.isFinite(pz)) return r;
      if (!cur || Math.hypot(px - cur.cx, pz - cur.cz) > RECENTRE) startBuild(w, Math.round(px / SNAP) * SNAP, Math.round(pz / SNAP) * SNAP);
    } catch (e) { console.warn('detail terrain', e); }
    return r;
  });

  (window as any).GG_DETAIL = { stats: detailStats, get patch() { return cur; }, sample: (x: number, z: number) => (cur ? sample(cur, x, z) : null), rebuild: () => { if (world) { reset(); } } };
}
