import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { findRig, groundFeet, type GroundFn } from '../footik';

/** a Bip001-style biped: hips 0.95 m, thighs 0.42 m, calves 0.42 m, ankles 0.08 m above the soles, toes */
function biped(names: (s: 'L' | 'R', part: string) => string) {
  const root = new THREE.Group();
  const hips = new THREE.Bone(); hips.name = 'Bip001 Pelvis'; hips.position.set(0, 0.95, 0); root.add(hips);
  for (const s of ['L', 'R'] as const) {
    const x = s === 'L' ? 0.12 : -0.12;
    const thigh = new THREE.Bone(); thigh.name = names(s, 'thigh'); thigh.position.set(x, -0.03, 0); hips.add(thigh);
    const calf = new THREE.Bone(); calf.name = names(s, 'calf'); calf.position.set(0, -0.42, 0.01); thigh.add(calf);
    const foot = new THREE.Bone(); foot.name = names(s, 'foot'); foot.position.set(0, -0.42, -0.01); calf.add(foot);
    const toe = new THREE.Bone(); toe.name = names(s, 'toe'); toe.position.set(0, -0.06, 0.14); foot.add(toe);
  }
  // a sole-level marker so the bounding box reaches the ground (a skinned mesh would)
  const sole = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.02, 0.3)); sole.position.set(0, 0.01, 0.05); root.add(sole);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2)); head.position.set(0, 1.7, 0); root.add(head);
  root.updateMatrixWorld(true);
  return root;
}
const bip = (s: 'L' | 'R', part: string) => `Bip001 ${s} ${({ thigh: 'Thigh', calf: 'Calf', foot: 'Foot', toe: 'Toe0' } as any)[part]}`;
const mixamo = (s: 'L' | 'R', part: string) => `mixamorig:${s === 'L' ? 'Left' : 'Right'}${({ thigh: 'UpLeg', calf: 'Leg', foot: 'Foot', toe: 'ToeBase' } as any)[part]}`;

const soleHeights = (m: THREE.Object3D, rig: any, ground: GroundFn) => rig.legs.map((l: any) => {
  const p = new THREE.Vector3().setFromMatrixPosition(l.foot.matrixWorld);
  return p.y - rig.ankle - ground(p.x, p.z).y;
});
const run = (m: THREE.Object3D, rig: any, ground: GroundFn, place: () => void) => {
  const st = { dy: 0 };
  for (let i = 0; i < 120; i++) { place(); groundFeet(m, rig, ground, st, 1 / 60); }
  return st;
};

describe('foot IK', () => {
  it('finds Bip001 and Mixamo leg chains', () => {
    for (const n of [bip, mixamo]) {
      const rig = findRig(biped(n))!;
      expect(rig).toBeTruthy();
      expect(rig.legs[0].thigh.name).toMatch(/L|Left/);
      expect(rig.legs[1].foot.name).toMatch(/R|Right/);
      expect(rig.ankle).toBeGreaterThan(0.03);
      expect(rig.ankle).toBeLessThan(0.15);
    }
  });

  it('a model floating 0.3 m above flat ground comes down onto it', () => {
    const m = biped(bip), rig = findRig(m)!, flat: GroundFn = () => ({ y: 10, n: new THREE.Vector3(0, 1, 0) });
    run(m, rig, flat, () => { m.position.set(0, 10.3, 0); });
    const e = soleHeights(m, rig, flat);
    expect(Math.min(...e)).toBeLessThan(0.02);
    expect(Math.min(...e)).toBeGreaterThan(-0.02);
  });

  it('on a 25 degree side slope both feet land on the ground, the knee never over-extends', () => {
    const m = biped(mixamo), rig = findRig(m)!, k = Math.tan((25 * Math.PI) / 180);
    const slope: GroundFn = (x) => ({ y: x * k, n: new THREE.Vector3(-k, 1, 0).normalize() });
    // the capsule would leave the body above the uphill side; the IK fixes both feet
    run(m, rig, slope, () => { m.position.set(0, 0.12, 0); });
    const e = soleHeights(m, rig, slope);
    for (const v of e) { expect(v).toBeLessThan(0.03); expect(v).toBeGreaterThan(-0.03); }
    for (const l of rig.legs) {
      const a = new THREE.Vector3().setFromMatrixPosition(l.thigh.matrixWorld), b = new THREE.Vector3().setFromMatrixPosition(l.calf.matrixWorld), c = new THREE.Vector3().setFromMatrixPosition(l.foot.matrixWorld);
      expect(a.distanceTo(c)).toBeLessThanOrEqual(a.distanceTo(b) + b.distanceTo(c) + 1e-6);
      expect(Math.abs(a.distanceTo(b) - 0.42)).toBeLessThan(0.02); // bone lengths kept
    }
  });

  it('a foot lifted high by the walk cycle stays lifted', () => {
    const m = biped(bip), rig = findRig(m)!, flat: GroundFn = () => ({ y: 0, n: new THREE.Vector3(0, 1, 0) });
    const L = rig.legs[0];
    run(m, rig, flat, () => { m.position.set(0, 0, 0); L.thigh.rotation.set(-0.9, 0, 0); L.calf.rotation.set(1.4, 0, 0); m.updateMatrixWorld(true); });
    const e = soleHeights(m, rig, flat);
    expect(e[0]).toBeGreaterThan(0.15); // the lifted foot
    expect(Math.abs(e[1])).toBeLessThan(0.02); // the planted foot
  });
});
