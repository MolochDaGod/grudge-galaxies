/**
 * Yuka steering for NPCs near the player.
 *
 * The legacy mover walks every creature in a straight line to its target, so a pack chasing the player, a crowd at the
 * market or guards converging on a fight all stack into one spot. Within STEER_R of the player each creature gets a
 * Yuka Vehicle instead:
 *   - ArriveBehavior to the target the brain chose (scripted brain, townsfolk goal or colony shift), slowing on arrival
 *   - SeparationBehavior from neighbours (a cell-space partition keeps the neighbour query cheap), so they spread out
 *   - herds and packs get a little CohesionBehavior + AlignmentBehavior while moving, so they travel as a group
 * Brains still decide where and how fast; this only decides how the body gets there. Physics (src/physics/world.ts)
 * corrects the result around buildings afterwards, as it did for the legacy mover. Far creatures stay on the legacy
 * straight-line mover, which costs nothing.
 *
 * Coordinates are the legacy 2D ground plane: Vehicle.position = (u.pos.x, 0, u.pos.z); three's z is -u.pos.z.
 */
import {
  AlignmentBehavior, ArriveBehavior, CellSpacePartitioning, CohesionBehavior, EntityManager, SeparationBehavior, Vector3, Vehicle,
} from 'yuka';
import { bridge, type Bridge } from '../bridge';

const STEER_R = 140; // metres from the player inside which creatures are steered
const DROP_R = 170; // hysteresis: vehicles are dropped beyond this

interface Steered {
  v: Vehicle;
  arrive: ArriveBehavior;
  sep: SeparationBehavior;
  coh?: CohesionBehavior;
  ali?: AlignmentBehavior;
  holder: any;
  seen: number;
}

export const steerStats = { vehicles: 0, steps: 0, created: 0, dropped: 0, maxNeighbours: 0 };

export async function installSteer() {
  const B: Bridge = await bridge();
  const em = new EntityManager();
  // planet-wide partition with coarse 64 m cells: about 66k cells for a 16 km planet (8 m cells made 4.3 million).
  // Only creatures within STEER_R of the player are in it, and a neighbour query touches at most four cells.
  const half = (B.HALF || 2048) + 64, PART = 64;
  em.spatialIndex = new CellSpacePartitioning(half * 2, 200, half * 2, Math.ceil((half * 2) / PART), 1, Math.ceil((half * 2) / PART));
  const byHolder = new Map<any, Steered>();
  let frame = 0;

  const kindOf = (u: any) => {
    const g = u.p && u.p.g;
    if (!g) return 'thing';
    if (g.kind === 'friendly') return g.role === 'Guard' || g.role === 'Captain' ? 'guard' : 'folk';
    return g.cat === 'beasts' || g.cat === 'reptiles' || g.cat === 'minotaurs' ? 'herd' : 'hostile';
  };

  function make(c: any, u: any): Steered {
    const v = new Vehicle();
    v.position.set(u.pos.x, 0, u.pos.z);
    v.boundingRadius = 0.45 * (u.spec?.scale || 1);
    v.mass = 1;
    v.updateNeighborhood = true;
    v.neighborhoodRadius = 2.6 * Math.max(1, u.spec?.scale || 1);
    v.updateOrientation = false; // the creature's yaw is ours, set from velocity below
    const arrive = new ArriveBehavior(new Vector3(), 2.2, 0.2);
    const sep = new SeparationBehavior();
    sep.weight = 1.4;
    v.steering.add(arrive);
    v.steering.add(sep);
    const s: Steered = { v, arrive, sep, holder: c, seen: frame };
    if (kindOf(u) === 'herd' || kindOf(u) === 'hostile') {
      s.coh = new CohesionBehavior(); s.coh.weight = 0.25;
      s.ali = new AlignmentBehavior(); s.ali.weight = 0.2;
      v.steering.add(s.coh); v.steering.add(s.ali);
    }
    em.add(v);
    index(v);
    byHolder.set(c, s);
    steerStats.created++;
    return s;
  }

  // EntityManager.add/remove do not touch the spatial index (only em.update does), so keep it in step here
  const indexMap: Map<Vehicle, number> = (em as any)._indexMap;
  function index(v: Vehicle) {
    const cur = indexMap.has(v) ? indexMap.get(v)! : -1;
    indexMap.set(v, (em.spatialIndex as CellSpacePartitioning).updateEntity(v, cur));
  }
  function unindex(v: Vehicle) {
    const cur = indexMap.get(v);
    if (cur !== undefined && cur >= 0) (em.spatialIndex as CellSpacePartitioning).removeEntityFromPartition(v, cur);
    indexMap.delete(v);
  }

  function drop(c: any) {
    const s = byHolder.get(c);
    if (!s) return;
    unindex(s.v);
    em.remove(s.v);
    byHolder.delete(c);
    steerStats.dropped++;
  }

  const playing = () => B.level === 'ground' && !!B.groundWorld;

  /**
   * Called by the legacy mover for a creature that has a target and is not there yet. Returns true when it moved the
   * creature (position + yaw), false to fall back to the straight-line step.
   */
  (window as any).GG_STEER = (c: any, u: any, dt: number, speed: number): boolean => {
    if (!playing() || !u.target || !u.pos || dt <= 0) return false;
    const px = B.play?.x ?? 0, pz = B.play?.z ?? 0;
    const dP = Math.hypot(u.pos.x - px, u.pos.z - pz);
    let s = byHolder.get(c);
    if (dP > (s ? DROP_R : STEER_R)) { if (s) drop(c); return false; }
    if (!s) s = make(c, u);
    s.seen = frame;
    const v = s.v;
    // the brain may have teleported or the physics may have corrected the body since last frame: follow it
    if (Math.abs(v.position.x - u.pos.x) > 0.05 || Math.abs(v.position.z - u.pos.z) > 0.05) v.position.set(u.pos.x, 0, u.pos.z);
    v.maxSpeed = speed;
    v.maxForce = speed * 9;
    // the navmesh (src/nav/runtime.ts) turns a blocked straight line into the next corner of a path round the obstacle
    const NAV = (window as any).GG_NAV, aim = NAV && NAV.ready ? NAV.aim(c, u) : u.target;
    s.arrive.target.set(aim.x, 0, aim.z);
    const px0 = v.position.x, pz0 = v.position.z;
    // packs and herds hold together while travelling, not while fighting in melee range
    const group = !u.combat && !!s.coh;
    if (s.coh) s.coh.active = group;
    if (s.ali) s.ali.active = group;
    // neighbours from the spatial index, then one Yuka update for this body
    em.updateNeighborhood(v);
    if (v.neighbors.length > steerStats.maxNeighbours) steerStats.maxNeighbours = v.neighbors.length;
    v.update(dt);
    // keep the step on walkable ground: no pushing through walls, buildings or trees
    if (NAV && NAV.ready) {
      const ok = NAV.clamp(px0, pz0, v.position.x, v.position.z);
      if (ok && (Math.abs(ok.x - v.position.x) > 1e-3 || Math.abs(ok.z - v.position.z) > 1e-3)) { v.position.x = ok.x; v.position.z = ok.z; v.velocity.x *= 0.5; v.velocity.z *= 0.5; }
    }
    index(v);
    u.pos.x = v.position.x;
    u.pos.z = v.position.z;
    // a crowd cannot all stand on one point: count as arrived inside a radius that grows with the neighbours, by handing
    // the legacy mover a target it is already on (it then clears it, waits, or takes the next path waypoint as before)
    const crowd = v.neighbors.length;
    if (crowd) {
      const arriveR = 1 + 0.75 * Math.sqrt(crowd);
      if (Math.hypot(u.target.x - u.pos.x, u.target.z - u.pos.z) < arriveR) u.target = { x: u.pos.x, z: u.pos.z };
    }
    const vx = v.velocity.x, vz = v.velocity.z;
    if (vx * vx + vz * vz > 0.01) {
      const want = Math.atan2(vx, -vz);
      const dy = ((want - u.yaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
      u.yaw += dy * Math.min(1, dt * 6);
    }
    steerStats.steps++;
    return true;
  };

  // housekeeping once a second: drop vehicles whose creature is gone (despawned, dead, planet changed) or left the radius
  B.wrap('gameTick', (orig) => function (this: unknown, ...a: any[]) {
    const r = orig.apply(this, a);
    frame++;
    if (frame % 60 === 0) {
      for (const [c, s] of byHolder) {
        const gone = !c.parent || c.userData?.p?.dead || frame - s.seen > 120;
        if (gone) drop(c);
      }
      steerStats.vehicles = byHolder.size;
    }
    return r;
  });
  addEventListener('gg:planet', () => { for (const c of [...byHolder.keys()]) drop(c); });
  (window as any).GG_STEER_STATS = steerStats;
}
