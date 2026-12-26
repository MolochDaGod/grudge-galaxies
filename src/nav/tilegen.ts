/**
 * Navmesh tile generation (Recast), shared by the Web Worker and the tests.
 *
 * One tiled Detour navmesh per planet, in three.js world space (x east, y up, z = -legacy z). Tiles are TILE_M metres
 * square on a fixed grid anchored at the planet's south-west corner, so a tile's (tx, ty) never changes and a built tile
 * can be cached and re-added at any time. Each tile is built only from the geometry around it (terrain samples + the
 * solid boxes the physics uses), so tiles stream in around the player like the colliders do.
 */
import { init, NavMeshParams, UnsignedCharArray, type NavMesh, type RecastConfig } from '@recast-navigation/core';
import { buildTiledNavMeshRcConfig, generateTileNavMeshData } from '@recast-navigation/generators';
import { RecastChunkyTriMesh, TrianglesArray, VerticesArray } from '@recast-navigation/core';

export const PLANET_HALF = 8192;
/** agent: a 1.8 m human, 0.4 m radius (doors are at least 1.2 m wide, so 0.4 m of clearance each side still leaves a lane) */
export const AGENT = { radius: 0.4, height: 1.8, climb: 0.45, slope: 46 };
export const RECAST: Partial<RecastConfig> = {
  cs: 0.2,
  ch: 0.1,
  tileSize: 160, // cells: 160 x 0.2 m = 32 m tiles
  walkableRadius: Math.ceil(AGENT.radius / 0.2),
  walkableHeight: Math.ceil(AGENT.height / 0.1),
  walkableClimb: Math.floor(AGENT.climb / 0.1),
  walkableSlopeAngle: AGENT.slope,
  maxEdgeLen: 12 / 0.2,
  maxSimplificationError: 1.3,
  minRegionArea: 8,
  mergeRegionArea: 20,
  maxVertsPerPoly: 6,
  detailSampleDist: 6,
  detailSampleMaxError: 1,
};
export const TILE_M = (RECAST.tileSize as number) * (RECAST.cs as number);
/** geometry needed around a tile: Recast's border (walkableRadius + 3 cells) plus a little */
export const TILE_PAD = ((RECAST.walkableRadius as number) + 4) * (RECAST.cs as number);
export const BOUNDS: [[number, number, number], [number, number, number]] = [[-PLANET_HALF, -1000, -PLANET_HALF], [PLANET_HALF, 4000, PLANET_HALF]];

let ready: Promise<void> | null = null;
export function initRecast(): Promise<void> {
  return (ready ||= init());
}

let rc: ReturnType<typeof buildTiledNavMeshRcConfig> | null = null;
export function rcConfig() {
  return (rc ||= buildTiledNavMeshRcConfig({ recastConfig: { ...(RECAST as RecastConfig) }, navMeshBounds: BOUNDS }));
}

/** params for NavMesh.initTiled: tile ids stay stable across sessions because the grid never moves */
export function navMeshParams(): NavMeshParams {
  const c = rcConfig();
  // a planet is 512 x 512 tiles but only a few hundred are ever live: 12 tile bits (4096 live tiles), 10 poly bits
  return NavMeshParams.create({ orig: c.orig, tileWidth: TILE_M, tileHeight: TILE_M, maxTiles: 4096, maxPolys: 1024 });
}

export function tileOf(x3: number, z3: number): [number, number] {
  return [Math.floor((x3 + PLANET_HALF) / TILE_M), Math.floor((z3 + PLANET_HALF) / TILE_M)];
}
export function tileBounds(tx: number, ty: number) {
  const x0 = -PLANET_HALF + tx * TILE_M, z0 = -PLANET_HALF + ty * TILE_M;
  return { x0, z0, x1: x0 + TILE_M, z1: z0 + TILE_M };
}

/**
 * Build one tile's Detour data from triangles (three space). Returns the raw tile bytes (copied out of WASM), or null
 * when nothing in the tile is walkable.
 */
export function buildTile(tx: number, ty: number, positions: Float32Array, indices: Uint32Array): Uint8Array | null {
  if (!indices.length) return null;
  const c = rcConfig();
  let ymin = Infinity, ymax = -Infinity;
  for (let i = 1; i < positions.length; i += 3) { const y = positions[i]; if (y < ymin) ymin = y; if (y > ymax) ymax = y; }
  const b = tileBounds(tx, ty);
  const verts = new VerticesArray(), tris = new TrianglesArray(), chunky = new RecastChunkyTriMesh();
  try {
    verts.copy(positions);
    tris.copy(new Int32Array(indices.buffer, indices.byteOffset, indices.length));
    if (!chunky.init(verts, tris, indices.length / 3, 256)) return null;
    const r = generateTileNavMeshData(verts, tris, c.config, chunky, { x: tx, y: ty, bmin: [b.x0, ymin - 1, b.z0], bmax: [b.x1, ymax + 1, b.z1] }, { buildBvTree: true });
    if (!r.success || !r.data) return null;
    const out = r.data.toTypedArray().slice();
    r.data.destroy();
    return out;
  } finally {
    chunky.destroy();
    verts.destroy();
    tris.destroy();
  }
}

/**
 * Add built tile bytes to a navmesh (replacing what was there). Detour takes ownership of the copy (DT_TILE_FREE_DATA),
 * so it is freed when the tile is removed. Returns the tile ref, or 0 on failure.
 */
export function addTileBytes(nm: NavMesh, tx: number, ty: number, bytes: Uint8Array): number {
  const old = nm.getTileRefAt(tx, ty, 0);
  if (old) nm.removeTile(old);
  const u = new UnsignedCharArray();
  u.copy(bytes);
  const r = nm.addTile(u, 1 /* DT_TILE_FREE_DATA */, 0);
  if (!(r.status & 0x40000000)) { u.destroy(); return 0; }
  return r.tileRef;
}

/* ---------------- geometry helpers (pure) ---------------- */

export class TriSoup {
  pos: number[] = [];
  idx: number[] = [];
  quad(a: number[], b: number[], c: number[], d: number[]) {
    const o = this.pos.length / 3;
    this.pos.push(...a, ...b, ...c, ...d);
    this.idx.push(o, o + 2, o + 1, o, o + 3, o + 2);
  }
  /** oriented box: centre, half extents, rotation quaternion (three space) */
  box(cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, qx = 0, qy = 0, qz = 0, qw = 1) {
    const o = this.pos.length / 3;
    // rotation matrix from the quaternion, then the 8 corners
    const xx = qx * qx, yy = qy * qy, zz = qz * qz, xy = qx * qy, xz = qx * qz, yz = qy * qz, wx = qw * qx, wy = qw * qy, wz = qw * qz;
    const m = [1 - 2 * (yy + zz), 2 * (xy - wz), 2 * (xz + wy), 2 * (xy + wz), 1 - 2 * (xx + zz), 2 * (yz - wx), 2 * (xz - wy), 2 * (yz + wx), 1 - 2 * (xx + yy)];
    for (let i = 0; i < 8; i++) {
      const x = i & 1 ? hx : -hx, y = i & 2 ? hy : -hy, z = i & 4 ? hz : -hz;
      this.pos.push(cx + m[0] * x + m[1] * y + m[2] * z, cy + m[3] * x + m[4] * y + m[5] * z, cz + m[6] * x + m[7] * y + m[8] * z);
    }
    // 12 triangles, outward winding (counter-clockwise seen from outside)
    const F = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]];
    for (const [a, b, c, d] of F) this.idx.push(o + a, o + b, o + c, o + a, o + c, o + d);
  }
  arrays(): { positions: Float32Array; indices: Uint32Array } {
    return { positions: new Float32Array(this.pos), indices: new Uint32Array(this.idx) };
  }
}

/** FNV over the float bits: tile content hash for the cache */
export function hashGeometry(p: Float32Array, i: Uint32Array): string {
  let h = 2166136261 ^ i.length;
  const u = new Uint32Array(p.buffer, p.byteOffset, p.length);
  for (let k = 0; k < u.length; k++) h = Math.imul(h ^ (u[k] >>> 4), 16777619); // ignore the lowest float bits (sub-mm noise)
  for (let k = 0; k < i.length; k += 7) h = Math.imul(h ^ i[k], 16777619);
  return (h >>> 0).toString(36) + '.' + p.length.toString(36);
}
