/**
 * Asset intake: make any downloaded GLB game-ready the same way every time, and say what it did.
 *
 *   node tools/asset_intake.mjs <in.glb> --out <out.glb> [--height 1.7] [--max-tex 1024] [--pack name --global GRUDGE_ANIMAL]
 *
 * 1. Licence read from the file (asset.extras) and printed: CC0 / CC BY ship with a credit; CC BY-SA ships unmodified in spirit
 *    with a credit; Sketchfab Standard and store licences go in public/kits/store/ only.
 * 2. Size measured, never assumed: the mesh bounds and, for rigs, the skeleton bounds in the first frame of its idle clip (Unity
 *    and Sketchfab FBX exports are often in centimetres or inches, which is how a bear ends up 100x too big). With --height the
 *    model is scaled to that real height; without it, centimetres and inches are detected and turned into metres.
 * 3. Baked to metres on a new root node, feet on y = 0, centred: the game can then trust Box3.setFromObject.
 * 4. Cleaned: dedup, weld, resample animations, prune unused data.
 * 5. Textures resized to --max-tex (default 1024) and re-encoded as WebP (three reads EXT_texture_webp natively).
 * 6. Geometry and animation compressed with meshopt (EXT_meshopt_compression; the game's GLTFLoader has the decoder).
 * 7. Report written next to the output (<out>.intake.json): licence, units found, scale applied, triangles, bones, clips, bytes.
 * --store marks a purchased asset (store-only) when the file itself carries no licence.
 * With --pack, also writes public/kits/<name>.js (or public/kits/store/<name>.js for store licences) as window.<global>[name].
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, weld, resample, meshopt, textureCompress } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const IN = args[0], OUT = opt('out', IN.replace(/\.glb$/i, '.game.glb')), HEIGHT = opt('height') ? +opt('height') : null, MAXTEX = +opt('max-tex', 1024);
if (!IN || !fs.existsSync(IN)) { console.error('usage: node tools/asset_intake.mjs <in.glb> --out <out.glb> [--height m] [--max-tex 1024] [--pack name --global GRUDGE_X]'); process.exit(1); }
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(IN), root = doc.getRoot(), before = fs.statSync(IN).size;
const extras = root.getAsset().extras || {};
const licence = String(extras.license || extras.licence || 'not in file');
const storeOnly = args.includes('--store') || /standard|editorial|asset store|unity|all rights/i.test(licence); // --store for purchased packs whose files carry no licence

// ---- measure
const mul = (W, e) => [W[0] * e[0] + W[4] * e[1] + W[8] * e[2] + W[12], W[1] * e[0] + W[5] * e[1] + W[9] * e[2] + W[13], W[2] * e[0] + W[6] * e[1] + W[10] * e[2] + W[14]];
const box = () => ({ lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] });
const grow = (b, p) => { for (let d = 0; d < 3; d++) { b.lo[d] = Math.min(b.lo[d], p[d]); b.hi[d] = Math.max(b.hi[d], p[d]); } };
const meshB = box(); let tris = 0;
for (const n of root.listNodes()) {
  const m = n.getMesh(); if (!m) continue; const W = n.getWorldMatrix(), skinned = !!n.getSkin();
  for (const p of m.listPrimitives()) {
    const pos = p.getAttribute('POSITION'); if (!pos) continue; tris += (p.getIndices()?.getCount() ?? pos.getCount()) / 3;
    const e = []; for (let i = 0; i < pos.getCount(); i += Math.max(1, pos.getCount() / 4000 | 0)) { pos.getElement(i, e); grow(meshB, skinned ? e : mul(W, e)); }
  }
}
const joints = new Set(); for (const s of root.listSkins()) for (const j of s.listJoints()) joints.add(j);
const boneB = box(); for (const j of joints) grow(boneB, j.getWorldTranslation());
const H = (b) => b.hi[1] - b.lo[1];
const rigH = joints.size ? H(boneB) * 1.12 : 0, meshH = H(meshB);
const measured = rigH > 0 ? rigH : meshH;
let scale = 1, units = 'metres';
if (HEIGHT) { scale = HEIGHT / measured; units = `scaled to ${HEIGHT} m`; }
else if (measured > 40) { scale = 0.01; units = 'centimetres -> metres'; }
else if (measured > 15 && measured < 40 && /fbx|unity|max/i.test(root.getAsset().generator || '')) { scale = 0.0254; units = 'inches -> metres'; }
// ---- bake to metres on a new root, grounded and centred
const b = rigH > 0 ? boneB : meshB;
const scene = root.getDefaultScene() || root.listScenes()[0];
const top = doc.createNode('intake_root').setScale([scale, scale, scale]).setTranslation([-(b.lo[0] + b.hi[0]) / 2 * scale, -b.lo[1] * scale, -(b.lo[2] + b.hi[2]) / 2 * scale]);
for (const c of scene.listChildren()) { scene.removeChild(c); top.addChild(c); }
scene.addChild(top);
// ---- clean, textures, compress
await doc.transform(
  dedup(), weld(), resample(), prune({ keepLeaves: true }),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [MAXTEX, MAXTEX] }),
  meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
);
fs.mkdirSync(path.dirname(path.resolve(OUT)), { recursive: true });
const glb = await io.writeBinary(doc); fs.writeFileSync(OUT, glb);
const report = {
  in: path.basename(IN), out: path.basename(OUT), licence, author: extras.author || null, source: extras.source || null, storeOnly,
  measured: { meshHeight: +meshH.toFixed(3), rigHeight: +rigH.toFixed(3) }, units, scale: +scale.toFixed(5), heightAfter: +(measured * scale).toFixed(3),
  triangles: tris, bones: joints.size, clips: root.listAnimations().map((a) => a.getName()), bytes: { before, after: glb.length },
};
fs.writeFileSync(OUT + '.intake.json', JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
const name = opt('pack');
if (name) {
  const g = opt('global', 'GRUDGE_KIT'), dir = storeOnly ? 'public/kits/store' : 'public/kits';
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(`${dir}/${name}.js`, `/* ${extras.title || name} by ${extras.author || 'unknown'}, ${licence}${extras.source ? ', ' + extras.source : ''}. Made by tools/asset_intake.mjs */\nwindow.${g}=window.${g}||{};window.${g}['${name}']='${Buffer.from(glb).toString('base64')}';\n`);
  console.log('packed', `${dir}/${name}.js`);
}
