/**
 * Pack the Toon RTS cavalry animations (the purchased originals, from the Unity project) into the private store.
 *
 *   node tools/pack_ride_clips.cjs <Toon_RTS folder>      ->  public/kits/store/toon_ride.js (git-ignored, builds only)
 *
 * A Toon RTS cavalry rig is one skeleton: the animal is Bip001 (with Tail), Bone_Mount sits on its spine, and the
 * rider hangs off Bone_Mount as Bip002 with every bone suffixed 001. So each FBX clip is split in two:
 *  - mount: the whole clip, played on the store mount (mount_horse / _wolf / _dwarf / _undead), whose GLB has the same
 *    node names;
 *  - rider: the rider bones renamed onto a standing character's Bip001 rig (Bip001 Pelvis001 -> Bip001 Pelvis),
 *    rotations only (bone lengths differ between races, so no position tracks), without Bip002 (the game places the
 *    rider's Bip001 on the mount's Bip002 every frame).
 * Conversion runs in headless Chromium with three's FBXLoader: no third-party converter binaries.
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const SRC = process.argv[2];
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'public/kits/store/toon_ride.js');
// which file feeds which mount and state
const JOBS = [
  ['mount_horse', 'idle', 'WesternKingdoms/animation/Cavalry/WK_cavalry_01_idle.FBX'],
  ['mount_horse', 'run', 'WesternKingdoms/animation/Cavalry/WK_cavalry_03_run.FBX'],
  ['mount_horse', 'death', 'WesternKingdoms/animation/Cavalry/WK_cavalry_10_death_B.FBX'],
  ['mount_wolf', 'idle', 'Orcs/animation/Cavalry/ORC_cavalry_01_idle.FBX'],
  ['mount_wolf', 'run', 'Orcs/animation/Cavalry/ORC_cavalry_03_run.FBX'],
  ['mount_wolf', 'death', 'Orcs/animation/Cavalry/ORC_cavalry_10_death_B.FBX'],
  ['mount_dwarf', 'idle', 'Dwarves/animation/Cavalry/DWF_cavalry_01_idle.FBX'],
  ['mount_dwarf', 'run', 'Dwarves/animation/Cavalry/DWF_cavalry_03_run.FBX'],
  ['mount_dwarf', 'death', 'Dwarves/animation/Cavalry/DWF_cavalry_10_death_B.FBX'],
  // rider-only combat from the saddle (elf cavalry: spear and mage)
  ['rider', 'charge', 'Elves/animation/Cavalry_Spear/ELF_cavalry_spear_04_charge.FBX'],
  ['rider', 'combat', 'Elves/animation/Cavalry_Spear/ELF_cavalry_spear_05_combat_idle.FBX'],
  ['rider', 'attack', 'Elves/animation/Cavalry_Spear/ELF_cavalry_spear_07_attack.FBX'],
  ['rider', 'cast', 'Elves/animation/Cavalry_Mage/ELF_cavalry_mage_08_attack_B.FBX'],
];
const srv = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  if (u === '/') { r.setHeader('content-type', 'text/html'); return r.end(`<script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}</script>`); }
  const p = u.startsWith('/src/') ? path.join(SRC, u.slice(5)) : path.join(ROOT, u);
  fs.readFile(p, (e, b) => { if (e) { r.statusCode = 404; return r.end(); } if (p.endsWith('.js')) r.setHeader('content-type', 'text/javascript'); r.end(b); });
}).listen(0, async () => {
  const browser = await chromium.launch(), page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${srv.address().port}/`);
  const out = { source: 'Toon RTS Units (Polygon Blacksmith), cavalry clips', mounts: {}, rider: {} }, report = [];
  for (const [who, state, file] of JOBS) {
    if (!fs.existsSync(path.join(SRC, file))) { report.push(`MISSING ${file}`); continue; }
    const res = await page.evaluate(async (file) => {
      const THREE = await import('three');
      const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');
      const g = await new FBXLoader().loadAsync('/src/' + file.split('/').map(encodeURIComponent).join('/'));
      const clip = g.animations[0];
      const names = new Set(); g.traverse((o) => names.add(o.name));
      // rider = everything under Bip002
      const riderBones = new Set(); const b2 = g.getObjectByName('Bip002'); b2 && b2.traverse((o) => riderBones.add(o.name));
      const round = (a, k) => Array.from(a, (v) => Math.round(v * k) / k);
      const pack = (c) => { c.optimize(); const j = THREE.AnimationClip.toJSON(c); for (const t of j.tracks) { t.times = round(t.times, 1000); t.values = round(t.values, 1e5); } return j; };
      const mount = clip.clone(); mount.name = 'mount';
      mount.tracks = mount.tracks.filter((t) => !/\.scale$/.test(t.name));
      const rider = clip.clone(); rider.name = 'rider';
      rider.tracks = rider.tracks.filter((t) => { const n = t.name.split('.')[0]; return riderBones.has(n) && n !== 'Bip002' && /\.quaternion$/.test(t.name); })
        .map((t) => { const [n, prop] = t.name.split('.'); let m = n.replace(/001$/, ''); if (/_Toe$/.test(m)) m += '0'; t = t.clone(); t.name = m + '.' + prop; return t; });
      return { dur: clip.duration, bones: names.size, rider: riderBones.size, mount: pack(mount), riderClip: pack(rider) };
    }, file);
    if (who === 'rider') out.rider[state] = res.riderClip;
    else (out.mounts[who] = out.mounts[who] || {})[state] = { mount: res.mount, rider: res.riderClip };
    report.push(`${who} ${state} ${res.dur.toFixed(2)}s  ${res.mount.tracks.length} mount tracks, ${res.riderClip.tracks.length} rider tracks  <- ${file}`);
  }
  // the bone steed is a Toon RTS horse with the same rig: it rides on the horse's clips
  if (out.mounts.mount_horse) out.mounts.mount_undead = 'mount_horse';
  fs.writeFileSync(OUT, `/* ${out.source} (Unity Asset Store licence). Shipped in builds, never committed. Made by tools/pack_ride_clips.cjs */\nwindow.GG_TOON_RIDE=${JSON.stringify(out)};\n`);
  console.log(report.join('\n'));
  console.log('wrote', OUT, (fs.statSync(OUT).size / 1e6).toFixed(2), 'MB');
  await browser.close(); srv.close();
});
