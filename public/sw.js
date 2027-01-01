/* Grudge Galaxies service worker: makes the game installable and keeps its heavy files on the device.
 *  - Pages (index.html, the codex): network first, so a new deploy is picked up at once; the cached copy is the
 *    offline fallback.
 *  - Built code (assets/*-<hash>.js|css|wasm): cache first; a new build has new file names, so nothing goes stale.
 *  - Models, textures, audio (kits/, ui/, prefabs/, *.glb, *.ktx2, …): stale-while-revalidate, served from the cache
 *    at once and refreshed in the background.
 *  - Other same-origin files (legacy/game.js, config.js, data JSON: not content-hashed): network first, cached copy
 *    offline.
 *  - Anything cross-origin (backend API, fonts, CDNs) and non-GET requests pass straight through.
 * Bump VERSION to drop every cache on the next visit. */
const VERSION = 'gg-v1';
const PAGES = `${VERSION}-pages`, CODE = `${VERSION}-code`, MEDIA = `${VERSION}-media`;
const MEDIA_MAX = 400; // entries; oldest are trimmed first

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (!k.startsWith(VERSION)) await caches.delete(k);
  await self.clients.claim();
})()));

const isMedia = (p) => /\/(kits|ui|prefabs)\//.test(p) || /\.(glb|gltf|bin|ktx2|basis|png|jpe?g|webp|avif|mp3|ogg|wav|hdr)$/i.test(p);
const isCode = (p) => /\/assets\/.+-[A-Za-z0-9_-]{6,}\.(js|css|wasm)$/.test(p);

async function trim(cacheName, max) {
  const c = await caches.open(cacheName), keys = await c.keys();
  for (let i = 0; i < keys.length - max; i++) await c.delete(keys[i]);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;
  if (req.mode === 'navigate' || /\.html$/.test(path) || path.endsWith('/')) {
    e.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res.ok) (await caches.open(PAGES)).put(req, res.clone());
        return res;
      } catch { return (await caches.match(req)) || (await caches.match('./')) || Response.error(); }
    })());
    return;
  }
  if (isCode(path)) {
    e.respondWith((async () => {
      const hit = await caches.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) (await caches.open(CODE)).put(req, res.clone());
      return res;
    })());
    return;
  }
  if (isMedia(path)) {
    e.respondWith((async () => {
      const c = await caches.open(MEDIA), hit = await c.match(req);
      const refresh = fetch(req).then((res) => { if (res.ok) c.put(req, res.clone()).then(() => trim(MEDIA, MEDIA_MAX)); return res; }).catch(() => null);
      if (hit) { e.waitUntil(refresh); return hit; }
      return (await refresh) || Response.error();
    })());
    return;
  }
  e.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res.ok) (await caches.open(PAGES)).put(req, res.clone());
      return res;
    } catch { return (await caches.match(req)) || Response.error(); }
  })());
});
