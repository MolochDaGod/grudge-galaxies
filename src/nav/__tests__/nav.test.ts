import { describe, it, expect, beforeAll } from 'vitest';
import { NavMesh, NavMeshQuery } from '@recast-navigation/core';
import { initRecast, buildTile, navMeshParams, tileOf, TriSoup, TILE_M, hashGeometry, addTileBytes } from '../tilegen';
import { generate } from '../../buildings/generate';
import { validate } from '../../buildings/validate';

/** flat ground + one generated building at the origin (three space; building front door faces +z) */
function scene(kind: any, seed: number) {
  const b = generate(kind, 'sarrak', 20, 16, seed);
  expect(validate(b).ok).toBe(true);
  const s = new TriSoup();
  const G = 48;
  s.quad([-G, 0, -G], [G, 0, -G], [G, 0, G], [-G, 0, G]);
  for (const x of b.boxes) if (x.solid) s.box(x.x, x.y, x.z, x.hx, x.hy, x.hz);
  return { b, ...s.arrays() };
}
function navFor(positions: Float32Array, indices: Uint32Array, x0: number, z0: number, x1: number, z1: number) {
  const nm = new NavMesh();
  expect(nm.initTiled(navMeshParams())).toBe(true);
  const [a, c] = tileOf(x0, z0), [b, d] = tileOf(x1, z1);
  let tiles = 0;
  for (let tx = a; tx <= b; tx++) for (let ty = c; ty <= d; ty++) {
    const data = buildTile(tx, ty, positions, indices);
    if (!data) continue;
    expect(addTileBytes(nm, tx, ty, data)).toBeTruthy();
    tiles++;
  }
  return { nm, q: new NavMeshQuery(nm), tiles };
}

beforeAll(async () => { await initRecast(); });

describe('navmesh tiles', () => {
  it('a tile is 32 m on a fixed planet grid', () => {
    expect(TILE_M).toBe(32);
    expect(tileOf(0, 0)).toEqual([256, 256]);
    expect(tileOf(-0.01, 31.99)).toEqual([255, 256]);
  });

  it.each(['cantina', 'hospital', 'temple', 'house'])('%s: the street leads through the front door into every room', (kind) => {
    const { b, positions, indices } = scene(kind, 7);
    const { q, tiles } = navFor(positions, indices, -40, -40, 40, 40);
    expect(tiles).toBeGreaterThan(0);
    const street = { x: 0, y: 0, z: b.d / 2 + 6 };
    for (const r of b.rooms) {
      // the walkable point nearest the room centre (a bar counter or an altar may stand on the centre itself)
      const c = q.findClosestPoint({ x: (r.x0 + r.x1) / 2, y: 0, z: (r.z0 + r.z1) / 2 }, { halfExtents: { x: 3, y: 2, z: 3 } });
      expect(c.success, `${kind} ${r.name} has floor`).toBe(true);
      const goal = c.point;
      expect(goal.x > r.x0 && goal.x < r.x1 && goal.z > r.z0 && goal.z < r.z1, `${kind} ${r.name}: walkable floor inside the room`).toBe(true);
      const p = q.computePath(street, goal, { halfExtents: { x: 1, y: 2, z: 1 } });
      expect(p.success, `${kind} ${r.name}`).toBe(true);
      const end = p.path[p.path.length - 1];
      expect(Math.hypot(end.x - goal.x, end.z - goal.z), `${kind} ${r.name} reached`).toBeLessThan(0.3);
      // never through a wall: every leg crosses the front wall line only inside the door opening
      const front = b.doors.find((d) => d.exterior && d.axis === 'x' && d.z > 0)!;
      for (let i = 1; i < p.path.length; i++) {
        const A = p.path[i - 1], B = p.path[i];
        if ((A.z - front.z) * (B.z - front.z) < 0) {
          const t = (front.z - A.z) / (B.z - A.z), x = A.x + (B.x - A.x) * t;
          expect(Math.abs(x - front.x), `${kind} crosses the front wall at x=${x.toFixed(2)}`).toBeLessThan(front.w / 2);
        }
      }
    }
  });

  it('a path goes round a building instead of through it', () => {
    const { positions, indices } = scene('market', 3);
    const { q } = navFor(positions, indices, -40, -40, 40, 40);
    const p = q.computePath({ x: -30, y: 0, z: -2 }, { x: 30, y: 0, z: -2 }, { halfExtents: { x: 1, y: 2, z: 1 } });
    expect(p.success).toBe(true);
    expect(p.path.length).toBeGreaterThan(2); // it bends
    let L = 0;
    for (let i = 1; i < p.path.length; i++) L += Math.hypot(p.path[i].x - p.path[i - 1].x, p.path[i].z - p.path[i - 1].z);
    expect(L).toBeGreaterThan(60.5);
  });

  it('the content hash ignores sub-millimetre noise and catches real changes', () => {
    const a = new Float32Array([1, 2, 3, 4, 5, 6]), i = new Uint32Array([0, 1, 2]);
    expect(hashGeometry(a, i)).toBe(hashGeometry(new Float32Array([1, 2, 3, 4, 5, 6.0000001]), i));
    expect(hashGeometry(a, i)).not.toBe(hashGeometry(new Float32Array([1, 2, 3, 4, 5, 6.5]), i));
  });
});
