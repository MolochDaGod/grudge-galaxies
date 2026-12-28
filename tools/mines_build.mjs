/**
 * Mines kit from loafbrr's "Mines Asset" pack (CC0, loafbrr.itch.io): timber tunnel supports and beams, lamp posts, rails,
 * carts, rock piles, tools and dynamite. Used to line tunnels, frame tunnel portals and dress mining camps at mineral nodes.
 * Every part becomes a top-level node named mn_<Name> at the origin; textures WebP 512.
 *   node tools/mines_build.mjs <MinesPack.gltf>  ->  public/kits/mines.js (window.GRUDGE_MINES = base64)
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, weld, textureCompress } from '@gltf-transform/functions';
import sharp from 'sharp';
import fs from 'node:fs';
const KEEP = /^(Post_1|Post_2|Rocks_\d|WoodSupport_\d|WoodPostBeams_\d|WoodShortBeams_\d|PostLight_1|WoodPost|Rail|Rail_C|Cart_1|Cart_2|Bucket|PickAxe|Shovel|Dynamit|Blockade|Cone|BoomBox|Fence|Door)$/;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(process.argv[2]);
const sc = doc.getRoot().listScenes()[0];
const kept = [];
// parts sit at any depth under the collection nodes (pillar sets nest supports under a base); lift each kept part to the root
const walk = (parent) => {
  for (const part of parent.listChildren()) {
    const nm = part.getName();
    if (KEEP.test(nm)) { parent.removeChild(part); part.setTranslation([0, 0, 0]); part.setName('mn_' + nm); sc.addChild(part); kept.push(nm); }
    else walk(part);
  }
};
for (const col of sc.listChildren()) { walk(col); }
for (const col of [...sc.listChildren()]) if (!col.getName().startsWith('mn_')) { sc.removeChild(col); col.dispose(); }
await doc.transform(dedup(), weld(), prune(), textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [512, 512] }));
doc.getRoot().getAsset().extras = { license: 'CC0 (Mines Asset by loafbrr)' };
const glb = await io.writeBinary(doc);
fs.writeFileSync('public/kits/mines.js', '/* Mines Asset by loafbrr (loafbrr.itch.io), CC0. Built by tools/mines_build.mjs */\nwindow.GRUDGE_MINES="' + Buffer.from(glb).toString('base64') + '";\n');
console.log(kept.length, 'parts:', kept.join(' '), '|', glb.byteLength, 'bytes');
