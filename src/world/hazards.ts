/**
 * Places worth going to: lava fields, frozen caves and boss arenas.
 *
 * All seeded from the planet, so every player sees the same ones without a server.
 *  - Lava fields: on worlds with a volcanic biome, pools of moving, glowing lava in the low flat ground of that biome (never
 *    in towns, camps or on roads). Standing in one burns (a share of your health per second); embers rise off them.
 *  - Frozen caves: on ice worlds, at ruins and landmarks, an ice grotto: a ring of tall ice crystals (solid) around a frosted
 *    floor with one way in, cold light inside, and a boss waiting in it.
 *  - Boss arenas: every boss on the planet (the ones the game already places at large ruins and military sites, plus the cave
 *    bosses) stands in an arena: a glowing rune circle and burning braziers. Walking in shows the boss's name and tier.
 * window.GG_HAZARDS has stats; ?nohazards turns it all off.
 */
import * as THREE from 'three';
import { bridge, type Bridge } from '../bridge';

export const hazardStats = { planet: '', lava: 0, caves: 0, arenas: 0, burns: 0 };

function mulberry(a: number) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function hashStr(s: string) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; }

const lavaMat = () => new THREE.ShaderMaterial({
  side: THREE.DoubleSide,
  uniforms: { t: { value: 0 } },
  vertexShader: 'varying vec2 vP;varying float vE;attribute float edge;void main(){vP=position.xz;vE=edge;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: `uniform float t;varying vec2 vP;varying float vE;
    float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
    float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
    float fb(vec2 p){float v=0.,a=.5;for(int i=0;i<5;i++){v+=a*n(p);p*=2.03;a*=.5;}return v;}
    void main(){vec2 p=vP*.09;float flow=fb(p+vec2(t*.05,t*.03)+fb(p*1.7-t*.04));float crust=smoothstep(.52,.62,flow);
      vec3 hot=mix(vec3(1.,.85,.35),vec3(1.,.36,.05),smoothstep(.2,.5,flow));vec3 col=mix(hot*2.2,vec3(.09,.05,.04),crust*.9);
      col=mix(col,vec3(.12,.07,.05),smoothstep(.55,1.,vE));gl_FragColor=vec4(col,1.);}`,
});

interface Pool { x: number; z: number; r: number; pts: number[] }

export async function installHazards(): Promise<void> {
  if (/[?&]nohazards\b/.test(location.search)) return;
  const B: Bridge = await bridge();
  let world: any = null, group: THREE.Group | null = null, pools: Pool[] = [], arenas: { x: number; z: number; r: number; name: string; tier: number; seen: boolean }[] = [];
  const lmats: THREE.ShaderMaterial[] = [];
  let burnT = 0, emberT = 0;

  const groundY = (x: number, z: number) => B.groundH(world, x, z);
  const nearTown = (w: any, x: number, z: number, pad: number) => w.pois.some((q: any) => Math.hypot(q.x - x, q.z - z) < q.r + pad);

  /* ---- lava ---- */
  function planLava(w: any, R: () => number): Pool[] {
    const out: Pool[] = [];
    const isVolc = (x: number, z: number) => { const b = B.fn.biomeAt(w, x, z); return !!(b && b.surf && b.surf.lava); };
    for (let tries = 0; tries < 6000 && out.length < 34; tries++) {
      const x = (R() * 2 - 1) * B.HALF * 0.95, z = (R() * 2 - 1) * B.HALF * 0.95;
      if (!isVolc(x, z) || nearTown(w, x, z, 120)) continue;
      const r = 14 + R() * R() * 46;
      if (out.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + r + 60)) continue;
      // flat enough (lava pools in the low ground, not on cliffs)
      const h0 = groundY(x, z); let ok = true;
      for (let k = 0; k < 8 && ok; k++) { const a = (k / 8) * Math.PI * 2; if (Math.abs(groundY(x + Math.cos(a) * r, z + Math.sin(a) * r) - h0) > r * 0.35) ok = false; }
      if (!ok) continue;
      const pts: number[] = []; for (let k = 0; k < 24; k++) pts.push(0.7 + R() * 0.45);
      out.push({ x, z, r, pts });
    }
    return out;
  }
  function lavaMesh(p: Pool): THREE.Mesh {
    // a disc of rings draped on the ground, edge radius wobbled; the outer ring cools to crust
    const rings = 10, seg = 48, pos: number[] = [], edge: number[] = [], idx: number[] = [];
    const rad = (a: number) => { const f = (a / (Math.PI * 2)) * p.pts.length, i = Math.floor(f), t = f - i; return p.r * (p.pts[i % p.pts.length] * (1 - t) + p.pts[(i + 1) % p.pts.length] * t); };
    pos.push(p.x, groundY(p.x, p.z) + 0.3, -p.z); edge.push(0);
    for (let r = 1; r <= rings; r++) for (let s = 0; s < seg; s++) {
      const a = (s / seg) * Math.PI * 2, rr = (r / rings) * rad(a), x = p.x + Math.cos(a) * rr, z = p.z + Math.sin(a) * rr;
      pos.push(x, groundY(x, z) + 0.3 + (r === rings ? 0.06 : 0), -z); edge.push(r / rings);
    }
    for (let s = 0; s < seg; s++) idx.push(0, 1 + ((s + 1) % seg), 1 + s);
    for (let r = 1; r < rings; r++) for (let s = 0; s < seg; s++) {
      const a = 1 + (r - 1) * seg + s, b = 1 + (r - 1) * seg + ((s + 1) % seg), c = 1 + r * seg + s, d = 1 + r * seg + ((s + 1) % seg);
      idx.push(a, b, c, b, d, c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('edge', new THREE.Float32BufferAttribute(edge, 1));
    g.setIndex(idx);
    const m = lavaMat(); lmats.push(m);
    const mesh = new THREE.Mesh(g, m); mesh.name = 'lava'; mesh.renderOrder = 2;
    return mesh;
  }
  const inPool = (p: Pool, x: number, z: number) => { const d = Math.hypot(x - p.x, z - p.z); if (d > p.r * 1.2) return false; const a = (Math.atan2(z - p.z, x - p.x) + Math.PI * 2) % (Math.PI * 2), f = (a / (Math.PI * 2)) * p.pts.length, i = Math.floor(f), t = f - i; return d < p.r * (p.pts[i % p.pts.length] * (1 - t) + p.pts[(i + 1) % p.pts.length] * t) * 0.92; };

  /* ---- frozen caves ---- */
  const iceMat = new THREE.MeshStandardMaterial({ color: 0xbfe4ff, roughness: 0.15, metalness: 0.05, transparent: true, opacity: 0.82, emissive: 0x2a5b80, emissiveIntensity: 0.35 });
  const frostMat = new THREE.MeshStandardMaterial({ color: 0xe8f6ff, roughness: 0.6, emissive: 0x3f7fb0, emissiveIntensity: 0.25 });
  function cave(w: any, q: any, R: () => number, solids: any[]): THREE.Group {
    const gp = new THREE.Group(); gp.name = 'frozen-cave';
    const r = 16 + R() * 6, gy = groundY(q.x, q.z), door = R() * Math.PI * 2, n = 22;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      if (Math.abs(((a - door + Math.PI * 3) % (Math.PI * 2)) - Math.PI) < 0.28) continue; // the way in
      for (let layer = 0; layer < 2; layer++) {
        const rr = r + layer * 2.4 + R() * 1.2, x = q.x + Math.cos(a) * rr, z = q.z + Math.sin(a) * rr, h = 9 + R() * 11 - layer * 3, w0 = 1.6 + R() * 1.4;
        const spire = new THREE.Mesh(new THREE.ConeGeometry(w0, h, 6), iceMat);
        const y = groundY(x, z);
        spire.position.set(x, y + h / 2 - 0.4, -z);
        spire.rotation.set((R() - 0.5) * 0.25 - Math.cos(a) * 0.18 * (1 - layer), R() * 3, (R() - 0.5) * 0.25 + Math.sin(a) * 0.18 * (1 - layer));
        gp.add(spire);
        if (layer === 0) solids.push({ x, y: y + h * 0.35, z: -z, hx: w0 * 0.7, hy: h * 0.35, hz: w0 * 0.7, yaw: 0 });
      }
    }
    // a vault of leaning crystals across the top, a frosted floor and a cold light
    for (let k = 0; k < 9; k++) {
      const a = R() * Math.PI * 2, x = q.x + Math.cos(a) * r * 0.5, z = q.z + Math.sin(a) * r * 0.5, h = r * 1.2;
      const c = new THREE.Mesh(new THREE.ConeGeometry(1.1, h, 5), iceMat);
      c.position.set(x, gy + 14 + R() * 4, -z); c.rotation.set(Math.PI / 2 + (R() - 0.5) * 0.6, a, (R() - 0.5) * 0.6); gp.add(c);
    }
    const floor = new THREE.Mesh(new THREE.CircleGeometry(r + 1, 40), frostMat);
    floor.rotation.x = -Math.PI / 2; floor.position.set(q.x, gy + 0.08, -q.z); gp.add(floor);
    const light = new THREE.PointLight(0x9fd8ff, 2.2, r * 3, 1.6); light.position.set(q.x, gy + 6, -q.z); gp.add(light);
    return gp;
  }

  /* ---- arenas ---- */
  function arena(x: number, z: number, r: number, R: () => number): THREE.Group {
    const gp = new THREE.Group(); gp.name = 'boss-arena';
    const gy = groundY(x, z);
    const runes = new THREE.Mesh(new THREE.RingGeometry(r * 0.94, r, 96), new THREE.MeshBasicMaterial({ color: 0xff6a3a, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false }));
    runes.rotation.x = -Math.PI / 2; runes.position.set(x, gy + 0.2, -z); runes.renderOrder = 3; gp.add(runes);
    const inner = new THREE.Mesh(new THREE.RingGeometry(r * 0.6, r * 0.62, 6), new THREE.MeshBasicMaterial({ color: 0xffa060, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }));
    inner.rotation.x = -Math.PI / 2; inner.position.set(x, gy + 0.21, -z); gp.add(inner);
    const stone = new THREE.MeshStandardMaterial({ color: 0x4a423a, roughness: 0.9 }), fire = new THREE.MeshBasicMaterial({ color: 0xffa040 });
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2 + R() * 0.2, bx = x + Math.cos(a) * r, bz = z + Math.sin(a) * r, by = groundY(bx, bz);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, 2.2, 8), stone); post.position.set(bx, by + 1.1, -bz); gp.add(post);
      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.4, 0.4, 10), stone); bowl.position.set(bx, by + 2.3, -bz); gp.add(bowl);
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.1, 8), fire); flame.position.set(bx, by + 3, -bz); flame.userData.flame = 1; gp.add(flame);
    }
    return gp;
  }

  function clear() {
    if (group) { group.parent?.remove(group); group.traverse((o: any) => { o.geometry?.dispose?.(); }); }
    group = null; pools = []; arenas = []; lmats.length = 0;
    (window as any).GG_PHYSICS?.planet?.setSolids?.('hazards', []);
  }

  function build(w: any) {
    clear();
    world = w;
    const R = mulberry(hashStr(w.id + ':hazards'));
    group = new THREE.Group(); group.name = 'hazards';
    pools = planLava(w, R);
    for (const p of pools) group.add(lavaMesh(p));
    const solids: any[] = [];
    // frozen caves on ice worlds: at up to three ruins and landmarks
    const icy = (B.fn.planetBiomes ? B.fn.planetBiomes(w) : []).some((b: any) => b.key === 'ice') || /hoth|frost|rime/i.test(w.id + w.name);
    let caves = 0;
    // any non-town place away from the cities (ruins and landmarks first), up to three
    const caveSites = w.pois.filter((q: any) => q.cat !== 'city' && !w.pois.some((c: any) => c.cat === 'city' && Math.hypot(c.x - q.x, c.z - q.z) < c.r + 300))
      .sort((a: any, b: any) => (+(b.cat === 'ruin' || b.cat === 'landmark') - +(a.cat === 'ruin' || a.cat === 'landmark')) || a.id - b.id);
    if (icy) for (const q of caveSites.slice(0, 3)) {
      const cx = q.x + q.r * 0.2, cz = q.z;
      group.add(cave(w, { x: cx, z: cz }, R, solids));
      caves++;
      if (!w.placements.some((p: any) => p.frozenBoss === q.id)) {
        const tier = Math.min(10, 4 + caves);
        w.placements.push({ k: 'npc', t: 'object/mobile/frozen_cave_guardian.iff', x: cx, z: cz, gy: groundY(cx, cz), frozenBoss: q.id, poi: q.id,
          g: { kind: 'boss', boss: { name: `Frost Warden of ${q.name}`, tier, hp: 6000 + tier * 1800 }, name: `Frost Warden of ${q.name}`, tier } });
      }
    }
    // arenas round every boss
    for (const p of w.placements) {
      if (!p.g || p.g.kind !== 'boss' || p.dead) continue;
      const r = 16;
      group.add(arena(p.x, p.z, r, R));
      arenas.push({ x: p.x, z: p.z, r, name: p.g.name || 'Boss', tier: p.g.tier || (p.g.boss && p.g.boss.tier) || 1, seen: false });
    }
    B.G.ground.add(group);
    (window as any).GG_PHYSICS?.planet?.setSolids?.('hazards', solids);
    Object.assign(hazardStats, { planet: w.id, lava: pools.length, caves, arenas: arenas.length });
  }

  B.wrap('gameTick', (orig) => function (this: unknown, ...a: any[]) {
    const r = orig.apply(this, a);
    const dt = typeof a[0] === 'number' ? a[0] : 1 / 60;
    try {
      const w = B.groundWorld;
      if (B.level !== 'ground' || !w) { if (group) clear(); world = null; return r; }
      if (w !== world && w.kitsApplied) build(w);
      if (!group) return r;
      const t = performance.now() / 1000;
      for (const m of lmats) m.uniforms.t.value = t;
      group.traverse((o: any) => { if (o.userData.flame) o.scale.set(1, 0.85 + Math.sin(t * 9 + o.position.x) * 0.15, 1); });
      if (B.groundMode !== 'play') return r;
      const px = B.play.x, pz = B.play.z;
      // burning: 6% of health per second while you stand in lava
      if ((burnT -= dt) <= 0) {
        burnT = 0.5;
        const hot = pools.find((p) => inPool(p, px, pz));
        if (hot && !B.play.mount) { const max = B.fn.hamMax().h || 600; B.fn.hurtPlayer(max * 0.03, 'You are burning! Get out of the lava'); hazardStats.burns++; }
      }
      if ((emberT -= dt) <= 0) {
        emberT = 0.25;
        for (const p of pools) if (Math.hypot(p.x - px, p.z - pz) < 260) { const a2 = Math.random() * Math.PI * 2, rr = Math.random() * p.r * 0.8, ex = p.x + Math.cos(a2) * rr, ez = p.z + Math.sin(a2) * rr; B.fn.vfx?.('auras', ex, groundY(ex, ez) + 0.5, ez, 2, { color: '#ff8a30', scale: 1.4, r: 0.4 }); }
      }
      for (const A of arenas) {
        const inside = Math.hypot(A.x - px, A.z - pz) < A.r;
        if (inside && !A.seen) { A.seen = true; B.toast(`⚔ Boss arena: ${A.name} (tier ${A.tier}). Watch its attacks and keep moving.`); }
        else if (!inside && Math.hypot(A.x - px, A.z - pz) > A.r * 2) A.seen = false;
      }
    } catch (e) { console.warn('hazards', e); }
    return r;
  });

  // the detail terrain round the player reshapes the ground: drape everything again on the new heights
  addEventListener('gg:terrain-detail', () => { if (world && group) build(world); });

  (window as any).GG_HAZARDS = { stats: hazardStats, lavaAt: (x: number, z: number) => pools.some((p) => inPool(p, x, z)), get pools() { return pools; }, get arenas() { return arenas; }, rebuild: () => { if (world) build(world); } };
}
