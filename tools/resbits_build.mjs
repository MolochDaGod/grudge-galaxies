/**
 * Harvest pack from KayKit Resource Bits + RPG Tools Bits (both CC0, Kay Lousberg): ore and stone piles that mark what a
 * node yields, cut logs and salvage piles, and the hand tools a gatherer holds. One GLB, every part a named top-level node
 * (rb_* yields, tool_* tools), textures WebP, written as public/kits/nodes/resbits.js (window.GRUDGE_RESBITS = base64).
 *   node tools/resbits_build.mjs <ResourceBits gltf dir> <RPGToolsBits gltf dir>
 */
import { NodeIO, Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, weld, mergeDocuments, textureCompress, unpartition } from '@gltf-transform/functions';
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';
const [RB, TB] = process.argv.slice(2);
const PARTS = [
  [RB, 'Copper_Nuggets', 'rb_copper'], [RB, 'Iron_Nuggets', 'rb_iron'], [RB, 'Silver_Nuggets', 'rb_silver'], [RB, 'Gold_Nuggets', 'rb_gold'],
  [RB, 'Copper_Nugget_Large', 'rb_copper_l'], [RB, 'Iron_Nugget_Large', 'rb_iron_l'], [RB, 'Silver_Nugget_Large', 'rb_silver_l'], [RB, 'Gold_Nugget_Large', 'rb_gold_l'],
  [RB, 'Stone_Chunks_Large', 'rb_stone_l'], [RB, 'Stone_Chunks_Small', 'rb_stone_s'], [RB, 'Wood_Log_Stack', 'rb_logs'], [RB, 'Wood_Log_A', 'rb_log'],
  [RB, 'Parts_Pile_Medium', 'rb_parts'], [RB, 'Parts_Pile_Small', 'rb_parts_s'], [RB, 'Fuel_A_Barrels', 'rb_fuel'], [RB, 'Textiles_Stack_Small', 'rb_fibre'],
  [TB, 'pickaxe', 'tool_pickaxe'], [TB, 'axe', 'tool_axe'], [TB, 'shovel', 'tool_shovel'], [TB, 'bucket_metal', 'tool_bucket'], [TB, 'wrench_A', 'tool_wrench'],
  [TB, 'knife', 'tool_knife'], [TB, 'hammer', 'tool_hammer'], [TB, 'saw', 'tool_saw'], [TB, 'lantern', 'tool_lantern'], [TB, 'torch', 'tool_torch'],
];
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const pack = new Document(); pack.createBuffer(); const PS = pack.createScene('resbits');
const report = [];
for (const [dir, file, name] of PARTS) {
  const d = await io.read(path.join(dir, file + '.gltf'));
  const sc = d.getRoot().listScenes()[0], wrap = d.createNode(name);
  for (const c of sc.listChildren()) { sc.removeChild(c); wrap.addChild(c); }
  sc.addChild(wrap);
  const map = mergeDocuments(pack, d), ns = map.get(sc);
  for (const c of ns.listChildren()) { ns.removeChild(c); PS.addChild(c); }
  ns.dispose();
  report.push(name);
}
for (const s of pack.getRoot().listScenes()) if (s !== PS) s.dispose();
pack.getRoot().setDefaultScene(PS);
await pack.transform(unpartition(), dedup(), weld(), prune(), textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [512, 512] }));
pack.getRoot().getAsset().extras = { license: 'CC0 1.0 (KayKit Resource Bits, RPG Tools Bits by Kay Lousberg)' };
const glb = await io.writeBinary(pack);
fs.mkdirSync('public/kits/nodes', { recursive: true });
fs.writeFileSync('public/kits/nodes/resbits.js', '/* KayKit Resource Bits + RPG Tools Bits, CC0, Kay Lousberg (kaylousberg.com). Built by tools/resbits_build.mjs */\nwindow.GRUDGE_RESBITS="' + Buffer.from(glb).toString('base64') + '";\n');
console.log(report.length, 'parts,', glb.byteLength, 'bytes');
