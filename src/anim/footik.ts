/**
 * Foot IK on terrain: feet on the ground, on any slope, with any animation.
 *
 * Why characters floated: the body is placed at the bottom of the physics capsule, which on a slope sits above the ground
 * under the feet (the capsule touches the slope with its side), autostep leaves it on kerbs, and some animation clips
 * (retargeted from other skeletons, or with a raised root) hold both feet above the model's origin. So after the animation
 * and physics have run each frame:
 *   1. Pelvis: the whole model is lowered (or raised a little) to the planted foot whose ground is lowest, so that leg
 *      reaches; the other leg bends up to its higher ground.
 *      Smoothed, clamped (-0.7 m .. +0.3 m), and skipped while airborne, swimming, riding or on a mount.
 *   2. Legs: each leg is solved with two-bone IK (thigh, calf) so its foot lands on the ground under it, knee bending in
 *      the leg's own plane, length-safe (never over-extends), and blended in only for a foot near the ground (a foot lifted
 *      by the walk cycle stays lifted).
 *   3. Feet: each foot is turned to lie on the slope (ground normal), partly, so toes don't stab into hills.
 * Bone names: Bip001 (L Thigh / L Calf / L Foot), Mixamo (LeftUpLeg / LeftLeg / LeftFoot) and common variants.
 * ?nofootik turns it off; window.GG_FOOTIK has stats.
 */
import * as THREE from 'three';

export interface Leg { thigh: THREE.Object3D; calf: THREE.Object3D; foot: THREE.Object3D; toe?: THREE.Object3D | null }
export interface Rig { legs: [Leg, Leg]; ankle: number; height: number }
export interface IkState { dy: number }
export type GroundFn = (x: number, z3: number) => { y: number; n?: THREE.Vector3 };

const SIDE = { L: /(^|[^a-z])(l|left)([^a-z]|$)|left|_l$|\.l$|l_/i, R: /(^|[^a-z])(r|right)([^a-z]|$)|right|_r$|\.r$|r_/i };
const PART: Record<'thigh' | 'calf' | 'foot' | 'toe', RegExp> = {
  thigh: /thigh|upleg|upperleg|up_leg|leg_?upper|femur/i,
  calf: /calf|lowerleg|lower_leg|shin|knee|(^|[^p])leg$|leg_?lower|lefleg|leftleg$|rightleg$/i,
  foot: /foot$|foot_?[lr]$|ankle|[lr]_?foot|foot\.[lr]$/i,
  toe: /toe/i,
};

/** find the two leg chains of a skinned humanoid (null when it has no recognisable legs) */
export function findRig(model: THREE.Object3D): Rig | null {
  const bones: THREE.Object3D[] = [];
  model.traverse((o) => { if ((o as any).isBone) bones.push(o); });
  const pick = (part: keyof typeof PART, side: 'L' | 'R', under?: THREE.Object3D | null) => {
    const ok = bones.filter((b) => {
      const n = b.name.replace(/^mixamorig:?/i, '').replace(/^Bip\d*[ _]?/i, '');
      if (!PART[part].test(n) || /\d{3}$/.test(b.name)) return false;
      if (part === 'calf' && PART.thigh.test(n)) return false;
      if (part === 'foot' && PART.toe.test(n)) return false;
      const s = side === 'L' ? SIDE.L.test(n) || /^l/i.test(n) && !/^leg/i.test(n) : SIDE.R.test(n) || /^r/i.test(n);
      const o = side === 'L' ? SIDE.R.test(n) && !SIDE.L.test(n) : SIDE.L.test(n) && !SIDE.R.test(n);
      if (!s || o) return false;
      if (under) { let p = b.parent; while (p && p !== under) p = p.parent; if (!p) return false; }
      return true;
    });
    return ok[0] || null;
  };
  const leg = (side: 'L' | 'R'): Leg | null => {
    const thigh = pick('thigh', side); if (!thigh) return null;
    const calf = pick('calf', side, thigh); if (!calf) return null;
    const foot = pick('foot', side, calf); if (!foot) return null;
    return { thigh, calf, foot, toe: pick('toe', side, foot) };
  };
  const L = leg('L'), R = leg('R');
  if (!L || !R) return null;
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model), height = Math.max(0.3, box.max.y - box.min.y);
  // ankle height above the sole: the foot bone's rest height over the lowest point of the model
  const fy = new THREE.Vector3().setFromMatrixPosition(L.foot.matrixWorld).y;
  const ankle = THREE.MathUtils.clamp(fy - box.min.y, height * 0.02, height * 0.09);
  return { legs: [L, R], ankle, height };
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _t = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _pq = new THREE.Quaternion(), _wq = new THREE.Quaternion();
const _ax = new THREE.Vector3(), _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
const wpos = (o: THREE.Object3D, v: THREE.Vector3) => v.setFromMatrixPosition(o.matrixWorld);

/** rotate a bone by a world-space rotation (keeps its children attached) */
function rotateWorld(o: THREE.Object3D, q: THREE.Quaternion) {
  o.getWorldQuaternion(_wq);
  if (o.parent) o.parent.getWorldQuaternion(_pq); else _pq.identity();
  o.quaternion.copy(_pq.invert().multiply(q).multiply(_wq));
  o.updateMatrixWorld(true);
}

/** two-bone IK: move the leg so its foot reaches `target` (world), blending by `w` */
export function solveLeg(leg: Leg, target: THREE.Vector3, w: number, bendHint: THREE.Vector3) {
  if (w <= 0) return;
  const a = wpos(leg.thigh, _a), b = wpos(leg.calf, _b), c = wpos(leg.foot, _c);
  const lab = a.distanceTo(b), lcb = b.distanceTo(c);
  if (lab < 1e-4 || lcb < 1e-4) return;
  const t = _t.copy(c).lerp(target, w);
  const lat = THREE.MathUtils.clamp(a.distanceTo(t), Math.abs(lab - lcb) + 1e-3, lab + lcb - 1e-3);
  const ang = (u: THREE.Vector3, v: THREE.Vector3) => Math.acos(THREE.MathUtils.clamp(u.dot(v) / Math.max(1e-9, u.length() * v.length()), -1, 1));
  const ac_ab0 = ang(_v1.subVectors(c, a), _v2.subVectors(b, a));
  const ba_bc0 = ang(_v1.subVectors(a, b), _v2.subVectors(c, b));
  const ac_ab1 = Math.acos(THREE.MathUtils.clamp((lcb * lcb - lab * lab - lat * lat) / (-2 * lab * lat), -1, 1));
  const ba_bc1 = Math.acos(THREE.MathUtils.clamp((lat * lat - lab * lab - lcb * lcb) / (-2 * lab * lcb), -1, 1));
  // the knee bends in the plane of the leg; a straight leg uses the hint (the body's right axis)
  _ax.crossVectors(_v1.subVectors(c, a), _v2.subVectors(b, a));
  if (_ax.lengthSq() < 1e-8) _ax.copy(bendHint);
  _ax.normalize();
  const ft = leg.foot.getWorldQuaternion(new THREE.Quaternion());
  rotateWorld(leg.thigh, _q.setFromAxisAngle(_ax, ac_ab1 - ac_ab0));
  rotateWorld(leg.calf, _q.setFromAxisAngle(_ax, ba_bc1 - ba_bc0));
  // then swing the whole leg so the foot points at the target
  wpos(leg.thigh, a); wpos(leg.foot, c);
  _q2.setFromUnitVectors(_v1.subVectors(c, a).normalize(), _v2.subVectors(t, a).normalize());
  rotateWorld(leg.thigh, _q2);
  // keep the foot's world orientation from before (the caller tilts it to the slope)
  leg.foot.getWorldQuaternion(_wq);
  if (leg.foot.parent) leg.foot.parent.getWorldQuaternion(_pq); else _pq.identity();
  leg.foot.quaternion.copy(_pq.invert().multiply(ft));
  leg.foot.updateMatrixWorld(true);
}

/**
 * Ground the feet of `model` (already animated and placed this frame). Returns the pelvis offset applied.
 * `ground(x, z3)` gives the ground height (and optionally normal) at a three-space x/z.
 */
export function groundFeet(model: THREE.Object3D, rig: Rig, ground: GroundFn, st: IkState, dt: number, opts: { maxDown?: number; maxUp?: number; tilt?: number; enabled?: boolean } = {}): number {
  const maxDown = opts.maxDown ?? 0.7, maxUp = opts.maxUp ?? 0.3;
  model.updateMatrixWorld(true);
  const feet = rig.legs.map((leg) => {
    const p = wpos(leg.foot, new THREE.Vector3()), g = ground(p.x, p.z);
    return { leg, p, g, e: p.y - rig.ankle - g.y }; // height of the sole above the ground under it
  });
  // 1. pelvis: down to the foot whose ground is lowest among the planted feet (the other leg then bends to its higher
  //    ground); a foot the animation has lifted well clear is not planted and does not pull the body down
  const lift = rig.height * 0.12, minE = Math.min(feet[0].e, feet[1].e);
  const planted = feet.filter((f) => f.e - minE < lift);
  let want = opts.enabled === false ? 0 : -Math.max(...planted.map((f) => f.e));
  want = THREE.MathUtils.clamp(want, -maxDown, maxUp);
  st.dy += (want - st.dy) * Math.min(1, dt * 14);
  if (Math.abs(st.dy) > 1e-4) { model.position.y += st.dy; model.updateMatrixWorld(true); }
  if (opts.enabled === false) return st.dy;
  // 2. legs: each foot near the ground lands on it
  const right = _v1.set(1, 0, 0).applyQuaternion(model.getWorldQuaternion(_wq)).clone();
  for (const f of feet) {
    const p = wpos(f.leg.foot, new THREE.Vector3());
    const e = p.y - rig.ankle - f.g.y;
    // full weight for a planted foot, fading out as the walk cycle lifts it (no IK above 35% of the ankle-to-hip span)
    const w = e < 0 ? 1 : THREE.MathUtils.clamp(1 - e / lift, 0, 1);
    if (w <= 0.01 || Math.abs(e) < 0.004) continue;
    solveLeg(f.leg, new THREE.Vector3(p.x, f.g.y + rig.ankle + Math.max(0, e) * (1 - w), p.z), 1, right);
    // 3. foot on the slope
    if (f.g.n && (opts.tilt ?? 0.7) > 0) {
      const n = f.g.n.clone().normalize();
      _q.setFromUnitVectors(UP, n);
      _q2.identity().slerp(_q, (opts.tilt ?? 0.7) * w);
      rotateWorld(f.leg.foot, _q2);
    }
  }
  return st.dy;
}

/* ---- game install: the player character ---- */
export const footStats = { rig: '', frames: 0, dy: 0, err: 0 };

export async function installFootIk(): Promise<void> {
  if (/[?&]nofootik\b/.test(location.search)) return;
  const { bridge } = await import('../bridge');
  const B = await bridge();
  const st: IkState = { dy: 0 };
  let rigFor: any = null, rig: Rig | null = null;
  const n = new THREE.Vector3();
  const ground: GroundFn = (x, z3) => {
    const w = B.groundWorld, lx = x, lz = -z3, h = B.groundH(w, lx, lz), d = 0.35;
    n.set(B.groundH(w, lx - d, lz) - B.groundH(w, lx + d, lz), 2 * d, -(B.groundH(w, lx, lz - d) - B.groundH(w, lx, lz + d))).normalize();
    // three z = -legacy z: a legacy +z slope tilts the normal towards three -z
    return { y: h, n: n.clone() };
  };
  B.wrap('updatePlay', (orig) => function (this: unknown, dt: number) {
    const r = orig.call(this, dt);
    try {
      const p = B.play as any, m = p.model;
      if (!m || B.level !== 'ground' || !B.groundWorld || B.groundMode !== 'play') return r;
      if (m !== rigFor) { rigFor = m; rig = findRig(m); st.dy = 0; footStats.rig = rig ? `${rig.legs[0].thigh.name} / ${rig.legs[1].thigh.name}` : 'none'; }
      if (!rig) return r;
      // skipped in the air, swimming, riding; still eased back to zero so the model never jumps
      const swim = B.waterDepth(B.groundWorld, p.x, p.z) > 0.9;
      const on = !p.mount && !swim && p.grounded !== false && !(p.jy > 0) && !p.airborne;
      footStats.dy = groundFeet(m, rig, ground, st, Math.min(0.1, dt || 1 / 60), { enabled: on });
      footStats.frames++;
    } catch (e) { footStats.err++; if (footStats.err < 3) console.warn('foot ik', e); }
    return r;
  });
  (window as any).GG_FOOTIK = { stats: footStats, get rig() { return rig; } };
}
