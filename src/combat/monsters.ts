/**
 * Monster behaviours on top of the creature AI: flyers, tunnellers, rare giants, boss slams, telegraphed attacks you can
 * dodge, and knockback.
 *
 *  - Every heavy attack is telegraphed: a red circle on the ground fills up for about a second, then hits whatever is still
 *    inside it. Step out and it misses. A hit throws you back (and up, for giants and eruptions); walls still stop you.
 *  - Flyers (drakes, wasps, bats, harpies, wraiths...) hover above the ground, and dive at you: the circle marks where.
 *  - Tunnellers (worms, burrowers, scorpions, crawlers, mites...) dig in when you keep your distance, a dust trail runs at
 *    you underground, and they erupt under your feet (circle first).
 *  - Rare giants: about one hostile in 35, drawn 2.4x, with 6x health, two tiers higher, a body you cannot walk through
 *    (a physics box that follows it) and a ground slam.
 *  - Bosses slam, then send a ring outward you have to get clear of.
 *  - Your crits and heavy hits shove the creature back.
 * Deterministic per creature (from its placement), so every player sees the same giants. window.GG_MONSTERS has stats.
 */
import * as THREE from 'three';
import { bridge, type Bridge } from '../bridge';

export const monsterStats = { flyers: 0, tunnellers: 0, giants: 0, telegraphs: 0, hits: 0, dodged: 0, knockbacks: 0 };

type Kind = 'flyer' | 'tunneller' | 'giant' | 'boss' | null;
const FLY = /wasp|bat|harpy|drake|wyvern|hawk|bird|phantom|wraith|gull|raptor|moth|dragonfly|vulture|griffin|spirit|banshee|specter|spectre/i;
const DIG = /worm|burrow|maw|crawler|sarlacc|scorpion|mite|digger|mole|krayt|sand|beetle|grub|larva|tunnel/i;

function hash(s: string) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; }

interface Tele { x: number; z: number; r: number; t: number; dur: number; dmg: number; up: boolean; kind: string; mesh: THREE.Group; fill: THREE.Mesh; src: any }

export async function installMonsters(): Promise<void> {
  const B: Bridge = await bridge();
  const teles: Tele[] = [];
  const telG = new THREE.Group(); telG.name = 'telegraphs';
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xff3020, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
  const fillMat = new THREE.MeshBasicMaterial({ color: 0xff5a2a, transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false });
  const ringGeo = new THREE.RingGeometry(0.93, 1, 64), discGeo = new THREE.CircleGeometry(1, 48);

  const kindOf = (p: any): Kind => {
    const g = p.g;
    if (!g || g.kind === 'friendly') return null;
    if (g.kind === 'boss') return 'boss';
    if (g.mkind !== undefined) return g.mkind;
    const name = (g.name || '') + ' ' + (p.t || '') + ' ' + (g.cat || '');
    const h = hash((p.t || '') + p.x.toFixed(0) + p.z.toFixed(0));
    let k: Kind = null;
    if (h % 35 === 0) k = 'giant';
    else if (FLY.test(name) || g.cat === 'dragons') k = 'flyer';
    else if (DIG.test(name)) k = 'tunneller';
    g.mkind = k;
    if (k === 'giant' && !g.giant) {
      // a rare giant: bigger, tougher, two tiers higher, and named for it
      g.giant = true; g.tier = (g.tier || 1) + 2; g.name = 'Giant ' + (g.name || 'beast');
      if (g.maxHp != null) { g.maxHp *= 6; g.hp = (g.hp ?? g.maxHp / 6) * 6; } g.hpMul = 6; // npcStats applies hpMul when it sizes them first
      monsterStats.giants++;
    }
    if (k === 'flyer') monsterStats.flyers++;
    if (k === 'tunneller') monsterStats.tunnellers++;
    return k;
  };

  function telegraph(src: any, x: number, z: number, r: number, dur: number, dmg: number, up: boolean, kind: string) {
    const w = B.groundWorld;
    const mesh = new THREE.Group(), ring = new THREE.Mesh(ringGeo, ringMat), fill = new THREE.Mesh(discGeo, fillMat);
    ring.rotation.x = fill.rotation.x = -Math.PI / 2; ring.renderOrder = fill.renderOrder = 8;
    mesh.add(ring, fill); mesh.scale.setScalar(r); fill.scale.setScalar(0.01);
    mesh.position.set(x, B.groundH(w, x, z) + 0.15, -z);
    telG.add(mesh);
    teles.push({ x, z, r, t: 0, dur, dmg, up, kind, mesh, fill, src });
    monsterStats.telegraphs++;
  }

  function knock(fromX: number, fromZ: number, power: number, up: boolean) {
    const p = B.play as any;
    if (p.mount) return; // a rider is not thrown (the mount soaks it)
    const dx = p.x - fromX, dz = p.z - fromZ, L = Math.hypot(dx, dz) || 1;
    p.kb = { vx: (dx / L) * power, vz: (dz / L) * power, up, jumped: false };
    monsterStats.knockbacks++;
  }

  // per-creature state, kept on its userData
  const st = (u: any) => u._mon || (u._mon = { cd: 2 + Math.random() * 3, burrow: 0, trail: 0, hover: 0, sink: 0, scale: 1 });

  const dmgFor = (g: any, mul: number) => (24 + (g.tier || 1) * 16) * mul;

  B.wrap('gameTick', (orig) => function (this: unknown, ...a: any[]) {
    const r = orig.apply(this, a);
    const dt = typeof a[0] === 'number' ? a[0] : 1 / 60;
    try {
      const w = B.groundWorld;
      if (!telG.parent && B.G.ground) B.G.ground.add(telG);
      if (B.level !== 'ground' || !w) return r;
      const playing = B.groundMode === 'play' && !B.fn.incapacitated(), px = B.play.x, pz = B.play.z;
      const giants: any[] = [];
      for (const [i, obj] of B.npcToons as Map<number, any>) {
        const p = w.placements[i], u = obj.userData;
        if (!p || !u || !u.pos || p.dead) continue;
        const k = kindOf(p);
        if (!k) continue;
        const S = st(u), d = Math.hypot(u.pos.x - px, u.pos.z - pz), fighting = !!u.combat || (B.fn.combatTarget?.()?.p === p), active = playing && d < (fighting ? 40 : 16);
        if (k === 'giant') giants.push({ x: u.pos.x, z: u.pos.z, r: 1.4 * (u._tfx?.r || 1.2), h: 4 });
        S.cd -= dt;
        if (!active) { S.burrow = 0; continue; }
        if (S.cd > 0 || S.burrow > 0) {
          if (S.burrow > 0) {
            S.burrow -= dt;
            // the dust trail runs at you underground
            u.pos.x += (px - u.pos.x) * Math.min(1, dt * 1.8); u.pos.z += (pz - u.pos.z) * Math.min(1, dt * 1.8);
            if ((S.trail -= dt) <= 0) { S.trail = 0.12; B.fn.vfx?.('impacts', u.pos.x, B.groundH(w, u.pos.x, u.pos.z) + 0.2, u.pos.z, 3, { color: '#b89a72', scale: 0.8 }); }
            if (S.burrow <= 0) { telegraph(p, px, pz, 3.2, 0.9, dmgFor(p.g, 1.3), true, 'erupt'); S.cd = 7; }
          }
          continue;
        }
        if (k === 'tunneller' && d > 6) { S.burrow = 2.2; B.fn.mmLog(`The ${p.g.name} burrows into the ground…`, 'combat'); continue; }
        if (k === 'flyer') { telegraph(p, px, pz, 3.4, 1.1, dmgFor(p.g, 1.1), false, 'dive'); S.cd = 7 + Math.random() * 3; S.dive = 1.1; continue; }
        if (k === 'giant' && d < 14) { telegraph(p, u.pos.x + (px - u.pos.x) * 0.5, u.pos.z + (pz - u.pos.z) * 0.5, 6.5, 1.4, dmgFor(p.g, 1.8), true, 'slam'); S.cd = 6.5; continue; }
        if (k === 'boss' && d < 22) {
          telegraph(p, px, pz, 5, 1.3, dmgFor(p.g, 1.6), true, 'slam');
          // the shockwave: a wide ring round the boss a moment later
          setTimeout(() => { if (!p.dead && u.pos) telegraph(p, u.pos.x, u.pos.z, 11, 1.0, dmgFor(p.g, 1.0), false, 'wave'); }, 1500);
          S.cd = 9; continue;
        }
      }
      (window as any).GG_PHYSICS?.planet?.setSolids?.('giants', giants.map((g) => ({ x: g.x, y: B.groundH(w, g.x, g.z) + g.h / 2, z: -g.z, hx: g.r, hy: g.h / 2, hz: g.r, yaw: 0 })));
      // telegraphs fill, then land
      for (let n = teles.length - 1; n >= 0; n--) {
        const T = teles[n];
        T.t += dt;
        const f = Math.min(1, T.t / T.dur);
        T.fill.scale.setScalar(Math.max(0.01, f));
        if (T.t < T.dur) continue;
        telG.remove(T.mesh); teles.splice(n, 1);
        const inside = Math.hypot(B.play.x - T.x, B.play.z - T.z) < T.r;
        const name = T.src?.g?.name || 'enemy';
        B.fn.vfx?.('impacts', T.x, B.groundH(w, T.x, T.z) + 0.4, T.z, 14, { color: T.kind === 'erupt' ? '#c9a070' : '#ff7a3a', scale: T.r * 0.35 });
        if (!playing || T.src?.dead) continue;
        if (inside) {
          B.fn.hurtPlayer(T.dmg, `${T.kind === 'erupt' ? 'Erupting from below, the' : T.kind === 'dive' ? 'Diving, the' : 'The'} ${name} ${T.kind === 'wave' ? 'shockwave hits you' : 'hits you'} for ${Math.round(T.dmg)}`);
          knock(T.x, T.z, T.kind === 'slam' || T.kind === 'erupt' ? 15 : 10, T.up);
          monsterStats.hits++;
        } else { monsterStats.dodged++; B.floatMsg('Dodged!'); }
      }
    } catch (e) { console.warn('monsters', e); }
    return r;
  });

  // drawing: flyers hover (and swoop on a dive), tunnellers sink while underground, giants are drawn big
  B.wrap('drawCreature', (orig) => function (this: unknown, c: any, dt: number, w: any) {
    const r = orig.call(this, c, dt, w);
    try {
      const u = c.userData, S = u && u._mon;
      if (!S || !u.pos) return r;
      const k = u._monKind ?? (u._monKind = (() => { for (const [i, obj] of B.npcToons as Map<number, any>) if (obj === c) return (w.placements[i]?.g?.mkind) ?? null; return null; })());
      if (k === 'flyer') {
        if (S.dive > 0) S.dive -= dt;
        const target = S.dive > 0 ? 0.6 : 5.5 + Math.sin((u.t || 0) * 1.3) * 0.8;
        S.hover += (target - S.hover) * Math.min(1, dt * (S.dive > 0 ? 6 : 2));
        c.position.y += S.hover;
      } else if (k === 'tunneller') {
        S.sink += ((S.burrow > 0 ? 1 : 0) - S.sink) * Math.min(1, dt * 5);
        c.position.y -= S.sink * 3.2;
        c.visible = S.sink < 0.95;
      } else if (k === 'giant') {
        if (S.scale === 1) { c.scale.multiplyScalar(2.4); S.scale = 2.4; }
      }
    } catch { /* drawing extras are best-effort */ }
    return r;
  });

  // your heavy hits shove the creature back
  B.wrap('useAbility', (orig) => function (this: unknown, ...a: any[]) {
    const r = orig.apply(this, a);
    try {
      const t = B.fn.combatTarget?.();
      if (t && t.u && t.u.pos && Math.random() < 0.35 && t.p?.g?.mkind !== 'giant' && t.p?.g?.kind !== 'boss') {
        const dx = t.u.pos.x - B.play.x, dz = t.u.pos.z - B.play.z, L = Math.hypot(dx, dz) || 1;
        t.u.pos.x += (dx / L) * 1.6; t.u.pos.z += (dz / L) * 1.6;
      }
    } catch { /* ignore */ }
    return r;
  });

  (window as any).GG_MONSTERS = { stats: monsterStats, get telegraphs() { return teles.length; }, kindOf };
}
