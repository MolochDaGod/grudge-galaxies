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

// scripts and data under kits/, ui/, prefabs/ are not media: they must pick up a new deploy at once (network first)
const isScript = (p) => /\.(m?js|json|wasm|css)$/i.test(p);
const isMedia = (p) => !isScript(p) && /\/(kits|ui|prefabs)\//.test(p) || /\.(glb|gltf|bin|ktx2|basis|png|jpe?g|webp|avif|mp3|ogg|wav|hdr)$/i.test(p);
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

// an older fetch that finishes late must not overwrite a newer response for the same URL
const seq = new Map();
const nextSeq = (url) => { const n = (seq.get(url) || 0) + 1; seq.set(url, n); return n; };
async function putIfLatest(cacheName, req, res, n) {
  if (seq.get(req.url) !== n) return;
  await (await caches.open(cacheName)).put(req, res);
}

// network first with a cached fallback; the cache write is kept alive with waitUntil. A stalled network (no error,
// no answer) falls back to the cached copy after NET_TIMEOUT instead of leaving the game hanging
const NET_TIMEOUT = 4000;
async function networkFirst(e, cacheName, fallbacks = []) {
  const cached = async () => {
    for (const k of [e.request, ...fallbacks]) { const hit = await caches.match(k, { ignoreSearch: true }); if (hit) return hit; }
    return null;
  };
  const n = nextSeq(e.request.url);
  // unhashed files (legacy/game.js, config.js, data) must not come from the browser's HTTP cache (max-age 3600 in
  // _headers) or an old script could run next to new HTML: 'no-cache' revalidates with the server (cheap 304 when same)
  const net = (e.request.mode === 'navigate' ? fetch(e.request) : fetch(e.request, { cache: 'no-cache' })).then((res) => {
    if (res.ok) e.waitUntil(putIfLatest(cacheName, e.request, res.clone(), n));
    return res;
  });
  e.waitUntil(net.catch(() => {}));
  let timer;
  const slow = new Promise((r) => { timer = setTimeout(r, NET_TIMEOUT, 'slow'); });
  try {
    const first = await Promise.race([net, slow]);
    if (first !== 'slow') return first;
    const hit = await cached();
    return hit || (await net);
  } catch {
    return (await cached()) || Response.error();
  } finally { clearTimeout(timer); }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.method === 'HEAD') {
    // existence probes (e.g. the store pack check): answer from the network, or offline from a cached GET copy, so the
    // world layout doesn't change just because the device is offline
    e.respondWith(fetch(req).catch(async () => {
      const hit = await caches.match(req.url, { ignoreSearch: true, ignoreMethod: true });
      return hit ? new Response(null, { status: hit.status, headers: hit.headers }) : Response.error();
    }));
    return;
  }
  if (req.method !== 'GET') return;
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
          const n = nextSeq(req.url), res = await fetch(req);
          if (res.ok) { await putIfLatest(MEDIA, req, res.clone(), n); await trim(MEDIA, MEDIA_MAX); }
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
