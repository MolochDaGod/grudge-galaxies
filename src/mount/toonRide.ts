/**
 * Riding on the purchased Toon RTS mounts with their own cavalry animations (best case, store builds only).
 *
 * When the store has the Toon RTS mount (kits/store/units.js) and its cavalry clips (kits/store/toon_ride.js, made by
 * tools/pack_ride_clips.cjs from the Unity project's originals), the game's horse, wolf, war ram and bone steed are
 * the Toon RTS models playing the clips Polygon Blacksmith made for them, and the rider plays the matching rider half
 * of the same clip. Without either file the owned (CC0) animals and the IK rig in rig.ts stand in, unchanged.
 *
 * Placement uses the rig itself, no guessing: the clip moves the mount's built-in rider skeleton (Bip002 on
 * Bone_Mount), and every frame the player's Bip001 takes Bip002's world rotation and the player's pelvis is put on
 * the mount rider's pelvis. The mount's own rider meshes stay hidden.
 */
import * as THREE from 'three';
import type { Bridge } from '../bridge';

type ClipJSON = any;
interface RidePack {
  mounts: Record<string, Record<string, { mount: ClipJSON; rider: ClipJSON }> | string>;
  rider: Record<string, ClipJSON>;
}

const pack = (): RidePack | null => (window as any).GG_TOON_RIDE || null;
const parsed = new Map<ClipJSON, THREE.AnimationClip>(), fitted = new Map<string, THREE.AnimationClip>();
const clip = (j: ClipJSON) => { let c = parsed.get(j); if (!c) { c = THREE.AnimationClip.parse(j); parsed.set(j, c); } return c; };
function clipsFor(k: string) {
  const P = pack();
  if (!P) return null;
  let e = P.mounts[k];
  if (typeof e === 'string') e = P.mounts[e];
  return e && typeof e === 'object' && e.idle && e.run ? e : null;
}

/** a store mount playing its own cavalry clips, or null to let the game build its usual mount */
export function makeToonMount(B: Bridge, id: string): THREE.Object3D | null {
  ownTex('WK_Horse_A'); ownTex('ORC_Wolf_A'); // load early: a texture still loading draws black
  const M = B.fn.mountDef(id);
  if (!M || !M.k || M.cart || M.dragon || M.veh) return null;
  const C = clipsFor(M.k), g = B.fn.kitSync(M.k), SU = (window as any).THREE?.SkeletonUtils;
  if (!C || !g || !SU) return null;
  const m: THREE.Object3D = SU.clone(g.scene);
  m.scale.setScalar(M.scale || 1);
  m.traverse((o: any) => {
    if (!o.isMesh) return;
    // the cavalry GLB carries a whole rider (WK_Units_Body_A ...): the player rides instead
    o.visible = !/_Units_/i.test(o.name);
    if (!o.visible) return;
    // the packed store GLB painted the horse and the wolf with the units atlas; their own textures (from the
    // Unity project's originals) sit next to it in kits/store/tex, on the same 0-1 UVs
    const own = /WK_Horse|horse_Seat/i.test(o.name) ? 'WK_Horse_A' : /Mount_Wolf/i.test(o.name) ? 'ORC_Wolf_A' : null;
    if (own) { o.material = o.material.clone(); o.material.map = ownTex(own); }
    try { o.material = B.fn.toonMaterial(o); } catch { /* keep the kit material */ }
    o.castShadow = true;
  });
  const obj = new THREE.Group();
  obj.add(m);
  const mixer = new THREE.AnimationMixer(m);
  // only tracks whose bone the store mount has (the GLB drops a few toe bones the FBX animates)
  const nodes = new Map<string, THREE.Object3D>(); m.traverse((o) => nodes.set(o.name, o));
  const fit = (c: THREE.AnimationClip) => {
    const k = c.uuid + '|' + M.k;
    let f = fitted.get(k);
    if (f) return f;
    f = c.clone();
    f.tracks = f.tracks.filter((t) => nodes.has(t.name.split('.')[0]));
    // the FBX clips are in centimetres; the store GLB has metres and an inch-scaled Bip001 (2.54). Measure one
    // world-space unit ratio from the rig itself (each bone's rest offset, scaled by its parent, against the clip's
    // first key), then give each track that ratio divided by its own parent's scale. A re-export in other units fits too.
    m.updateMatrixWorld(true);
    const _s = new THREE.Vector3(), ms = m.getWorldScale(_s).x || 1;
    const pws = (n: THREE.Object3D) => (n.parent ? n.parent.getWorldScale(_s).x : ms) / ms;
    const ratios: number[] = [];
    for (const t of f.tracks) {
      if (!t.name.endsWith('.position')) continue;
      const n = nodes.get(t.name.split('.')[0])!, rest = n.position.length() * pws(n), key = Math.hypot(t.values[0], t.values[1], t.values[2]);
      if (rest > 1e-4 && key > 1e-4) ratios.push(rest / key);
    }
    ratios.sort((a, b) => a - b);
    const ratio = ratios.length ? ratios[ratios.length >> 1] : 1;
    for (const t of f.tracks) {
      if (!t.name.endsWith('.position')) continue;
      const k2 = ratio / pws(nodes.get(t.name.split('.')[0])!);
      if (Math.abs(k2 - 1) > 0.02) { t.values = t.values.slice(); for (let i = 0; i < t.values.length; i++) t.values[i] *= k2; }
    }
    (f as any).unitRatio = ratio;
    fitted.set(k, f);
    return f;
  };
  const act = (s: string) => (C as any)[s] ? mixer.clipAction(fit(clip((C as any)[s].mount))) : null;
  const idle = act('idle')!, run = act('run')!;
  idle.play();
  obj.updateMatrixWorld(true);
  const seatBone = m.getObjectByName('Bone_Mount');
  const seat = seatBone ? seatBone.getWorldPosition(new THREE.Vector3()).y : new THREE.Box3().setFromObject(m).max.y * 0.72;
  obj.userData = { seat, seatZ: 0, mx: { mixer, run, walk: null, idle, cur: idle }, toonRide: { k: M.k, root: m, b2: m.getObjectByName('Bip002'), pelvis: m.getObjectByName('Bip001_Pelvis001') } };
  return obj;
}

const texCache = new Map<string, THREE.Texture>();
function ownTex(name: string) {
  let t = texCache.get(name);
  if (!t) { t = new THREE.TextureLoader().load(`kits/store/tex/${name}.png`); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; texCache.set(name, t); }
  return t;
}

/*
 * Rider retarget. The mount clip already animates the mount's own rider skeleton (Bip002 and the *001 bones), so the
 * player copies that pose: each limb bone is swung to point the same way as the mount rider's (parents first). Aiming
 * by direction, not copying rotations, holds even though the two rigs give the same bone different local axes and
 * rest poses. Combat from the saddle plays the elf cavalry rider clips on the mount's rider skeleton first.
 */
interface Pair { dst: THREE.Object3D; src: THREE.Object3D; child?: Pair }
interface RideState { model: THREE.Object3D; mount: THREE.Object3D; pairs: Pair[]; pelvis: Pair | null; fx: THREE.AnimationMixer; acts: Record<string, THREE.AnimationAction>; cur: string; last: number }
let R: RideState | null = null;
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _a = new THREE.Vector3(), _b = new THREE.Vector3();

const srcName = (n: string) => (n === 'Bip001' ? 'Bip002' : /_Toe0$/.test(n) ? n.replace(/0$/, '001') : n + '001');

function setup(model: THREE.Object3D, mountObj: THREE.Object3D, T: any, P: RidePack): RideState {
  const pairs: Pair[] = [];
  model.traverse((o) => {
    if (!/^Bip001($|_)/.test(o.name)) return;
    const src = T.root.getObjectByName(srcName(o.name));
    if (src) pairs.push({ dst: o, src });
  });
  // each bone aims at this child (the limb chain), as both rigs name them
  const CHILD: Record<string, string> = { Spine: 'Neck', Neck: 'Head', L_Clavicle: 'L_UpperArm', R_Clavicle: 'R_UpperArm', L_UpperArm: 'L_Forearm', R_UpperArm: 'R_Forearm',
    L_Forearm: 'L_Hand', R_Forearm: 'R_Hand', L_Hand: 'L_Finger0', R_Hand: 'R_Finger0', L_Thigh: 'L_Calf', R_Thigh: 'R_Calf', L_Calf: 'L_Foot', R_Calf: 'R_Foot', L_Foot: 'L_Toe0', R_Foot: 'R_Toe0' };
  for (const p of pairs) { const c = CHILD[p.dst.name.replace(/^Bip001_/, '')]; if (c) p.child = pairs.find((q) => q.dst.name === 'Bip001_' + c); }
  // saddle combat on the mount's own rider skeleton (clips were packed onto the standing rig's names)
  const fx = new THREE.AnimationMixer(T.root), acts: Record<string, THREE.AnimationAction> = {};
  for (const [k, j] of Object.entries(P.rider)) {
    const c = clip(j).clone();
    c.tracks = c.tracks.map((t) => { const [n, pr] = t.name.split('.'); const u = t.clone(); u.name = srcName(n) + '.' + pr; return u; });
    acts[k] = fx.clipAction(c);
    if (k === 'attack' || k === 'cast') { acts[k].setLoop(THREE.LoopOnce, 1); acts[k].clampWhenFinished = true; }
  }
  return { model, mount: mountObj, pairs, pelvis: pairs.find((p) => /Pelvis$/.test(p.dst.name)) || null, fx, acts, cur: '', last: performance.now() };
}

/** pose and seat the rider from the mount's cavalry rig; true when it handled the frame */
export function rideToon(B: Bridge, model: THREE.Object3D, mountObj: THREE.Object3D): boolean {
  const T = (mountObj.userData as any).toonRide, P = pack();
  if (!T || !T.b2 || !P || !clipsFor(T.k)) return false;
  if (!R || R.model !== model || R.mount !== mountObj) R = setup(model, mountObj, T, P);
  if (R.pairs.length < 10 || !R.pelvis) return false;
  const now = performance.now(), dt = Math.min(0.1, (now - R.last) / 1000);
  R.last = now;
  // saddle combat: a swing or a cast for a fresh attack, the spear stances while in a fight; the gait otherwise
  const mx = (mountObj.userData as any).mx, running = mx && mx.cur === mx.run;
  const swing = now - ((model.userData as any).lastOneShot || 0) < 1100;
  const caster = /mage|wizard|priest|shaman|druid|warlock|cleric|medic|doctor/i.test(String(B.CH?.cls || ''));
  const want = swing ? (caster && R.acts.cast ? 'cast' : 'attack') : B.combat?.p ? (running ? 'charge' : 'combat') : '';
  if (want !== R.cur) {
    if (R.cur && R.acts[R.cur]) R.acts[R.cur].stop();
    if (want && R.acts[want]) R.acts[want].reset().play();
    R.cur = want;
  }
  if (R.cur) R.fx.update(dt); // overrides the gait on the rider bones only
  T.root.updateMatrixWorld(true);
  // aim each rider bone along the same direction as the mount rider's bone (parents first), so the pose matches
  // even though the two rigs were bound in different poses (the cavalry rider is bound seated, the player standing)
  // mount space -> rider space (both face the same way, but say so rather than assume)
  const toModel = T.root.getWorldQuaternion(new THREE.Quaternion()).invert().premultiply(model.getWorldQuaternion(new THREE.Quaternion()));
  for (const p of R.pairs) {
    if (!p.child) continue;
    p.dst.getWorldPosition(_a); p.child.dst.getWorldPosition(_b);
    const cur = _b.sub(_a).normalize().clone();
    p.src.getWorldPosition(_a); p.child.src.getWorldPosition(_b);
    const want = _b.sub(_a).normalize().applyQuaternion(toModel);
    if (cur.lengthSq() < 1e-8 || want.lengthSq() < 1e-8) continue;
    _q.setFromUnitVectors(cur, want);                    // world-space swing
    p.dst.getWorldQuaternion(_q2);
    const world = _q.multiply(_q2);
    p.dst.parent!.getWorldQuaternion(_q2);
    p.dst.quaternion.copy(_q2.invert().multiply(world));
    p.dst.updateMatrixWorld(true);
  }
  // seat: the rider's pelvis on the mount rider's pelvis
  R.pelvis.src.getWorldPosition(_a);
  R.pelvis.dst.getWorldPosition(_b);
  model.position.add(_a.sub(_b));
  model.updateMatrixWorld(true);
  return true;
}

export const toonRideStats = () => ({ pack: !!pack(), mounts: pack() ? Object.keys(pack()!.mounts) : [], riderClip: R ? (R.cur || ((R.mount.userData as any).mx?.cur === (R.mount.userData as any).mx?.run ? 'run' : 'idle')) : null, bones: R?.pairs.length || 0 });
