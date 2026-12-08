/**
 * Convert Toon RTS FBX animation files into animation-only GLB clips, in headless Chromium with three's own
 * FBXLoader and GLTFExporter (no third-party converter binaries).
 *
 *   node tools/fbx_clips.cjs <srcRoot> <outDir> [--probe]
 *
 * --probe prints each file's bones, clip names, durations and which bones each clip animates.
 * Output files are licensed (Toon RTS, Unity Asset Store): write them only under private/ or public/kits/store/.
 */
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const [src, out] = process.argv.slice(2), probe = process.argv.includes('--probe');
const ROOT = path.resolve(__dirname, '..');
const files = [];
(function walk(d) { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (/\.fbx$/i.test(f)) files.push(path.relative(src, p)); } })(src);
const srv = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  let p = u.startsWith('/src/') ? path.join(src, u.slice(5)) : path.join(ROOT, u);
  if (u === '/') { r.setHeader('content-type', 'text/html'); return r.end(`<script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}</script>`); }
  fs.readFile(p, (e, b) => { if (e) { r.statusCode = 404; return r.end(); } if (p.endsWith('.js')) r.setHeader('content-type', 'text/javascript'); r.end(b); });
}).listen(0, async () => {
  const port = srv.address().port, browser = await chromium.launch(), page = await browser.newPage();
  page.on('console', (m) => { if (m.type() === 'error') console.error('[page]', m.text()); });
  await page.goto(`http://127.0.0.1:${port}/`);
  if (out) fs.mkdirSync(out, { recursive: true });
  for (const f of files) {
    const res = await page.evaluate(async ({ f, probe }) => {
      const THREE = await import('three');
      const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');
      const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
      const g = await new FBXLoader().loadAsync('/src/' + f.split('/').map(encodeURIComponent).join('/'));
      const bones = []; g.traverse((o) => { if (o.isBone) bones.push(o.name); });
      const meshes = []; g.traverse((o) => { if (o.isMesh) meshes.push(o.name + (o.isSkinnedMesh ? '*' : '')); });
      const clips = g.animations.map((c) => ({ name: c.name, dur: +c.duration.toFixed(3), tracks: c.tracks.length, bones: [...new Set(c.tracks.map((t) => t.name.split('.')[0]))] }));
      if (probe) return { f, scale: g.scale.toArray(), bones, meshes, clips };
      // animation only: keep the bone hierarchy, drop meshes
      const rm = []; g.traverse((o) => { if (o.isMesh) rm.push(o); }); rm.forEach((o) => o.parent.remove(o));
      const glb = await new GLTFExporter().parseAsync(g, { binary: true, animations: g.animations, onlyVisible: false });
      return { f, clips, bones: bones.length, b64: btoa(String.fromCharCode(...new Uint8Array(glb))) };
    }, { f: f.split(path.sep).join('/'), probe });
    if (probe) { console.log(JSON.stringify(res)); continue; }
    const name = path.basename(f).replace(/\.fbx$/i, '').replace(/\s+/g, '_') + '.glb';
    fs.writeFileSync(path.join(out, name), Buffer.from(res.b64, 'base64'));
    console.log(name, res.bones, 'bones', res.clips.map((c) => `${c.name} ${c.dur}s ${c.tracks}tr`).join('; '));
  }
  await browser.close(); srv.close();
});
