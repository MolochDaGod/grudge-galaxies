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

// install: keep the start page, so the very first visit can already be reopened offline
self.addEventListener('install', (e) => e.waitUntil((async () => {
  try { await (await caches.open(PAGES)).addAll(['./', './index.html']); } catch { /* offline install: fine */ }
  await self.skipWaiting();
})()));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  // CacheStorage is shared by every app on this origin (github.io): only ever remove this game's own old caches
  for (const k of await caches.keys()) if (k.startsWith('gg-') && !k.startsWith(VERSION + '-')) await caches.delete(k);
  await self.clients.claim();
})()));

const isMedia = (p) => /\/(kits|ui|prefabs)\//.test(p) || /\.(glb|gltf|bin|ktx2|basis|png|jpe?g|webp|avif|mp3|ogg|wav|hdr)$/i.test(p);
const isCode = (p) => /\/assets\/.+-[A-Za-z0-9_-]{6,}\.(js|css|wasm)$/.test(p);

async function trim(cacheName, max) {
  const c = await caches.open(cacheName), keys = await c.keys();
  for (let i = 0; i < keys.length - max; i++) await c.delete(keys[i]);
}

// the page sends the files it loaded before this worker took control (first visit), so they are kept too
self.addEventListener('message', (e) => {
  const d = e.data;
  if (!d || d.type !== 'gg-precache' || !Array.isArray(d.urls)) return;
  e.waitUntil((async () => {
    for (const u of d.urls.slice(0, 600)) {
      let url; try { url = new URL(u, self.location.href); } catch { continue; }
      if (url.origin !== self.location.origin) continue;
      const name = isCode(url.pathname) ? CODE : isMedia(url.pathname) ? MEDIA : PAGES;
      const c = await caches.open(name);
      if (await c.match(url.href)) continue;
      try { const res = await fetch(url.href); if (res.ok) await c.put(url.href, res); } catch { /* skip */ }
    }
    await trim(MEDIA, MEDIA_MAX);
  })());
});

// network first with a cached fallback; the cache write is kept alive with waitUntil
async function networkFirst(e, cacheName, fallbacks = []) {
  try {
    const res = await fetch(e.request);
    if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(cacheName).then((c) => c.put(e.request, copy))); }
    return res;
  } catch {
    for (const k of [e.request, ...fallbacks]) { const hit = await caches.match(k, { ignoreSearch: true }); if (hit) return hit; }
    return Response.error();
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;
  if (req.mode === 'navigate' || /\.html$/.test(path) || path.endsWith('/')) {
    // the start URL ('./') and index.html are the same page: either cached copy serves an offline launch
    e.respondWith(networkFirst(e, PAGES, ['./', './index.html']));
    return;
  }
  if (isCode(path)) {
    e.respondWith((async () => {
      const hit = await caches.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(CODE).then((c) => c.put(req, copy))); }
      return res;
    })());
    return;
  }
  if (isMedia(path)) {
    e.respondWith((async () => {
      const c = await caches.open(MEDIA), hit = await c.match(req);
      // the refresh (fetch, cache write and trim) is one promise, so waitUntil keeps the worker alive for all of it
      const refresh = (async () => {
        try {
          const res = await fetch(req);
          if (res.ok) { await c.put(req, res.clone()); await trim(MEDIA, MEDIA_MAX); }
          return res;
        } catch { return null; }
      })();
      e.waitUntil(refresh);
      if (hit) return hit;
      return (await refresh) || Response.error();
    })());
    return;
  }
  e.respondWith(networkFirst(e, PAGES));
});
