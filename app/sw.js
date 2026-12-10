/* vss365 app service worker. Scope: /app/ (registered from /app/app.js).
 * It controls only /app/ pages, so the production website keeps its normal
 * network behaviour. Strategy: network first with cache fallback, so daily
 * research and app files update without rebuilding or reinstalling. */
const VERSION = 'app-001-v1';
const SHELL_CACHE = `vss-app-shell-${VERSION}`;
const DATA_CACHE = 'vss-app-data-v1';
const RESEARCH = '/research.json';
const CACHED_AT = 'X-VSS-Cached-At';
const NETWORK_TIMEOUT_MS = 4000;

const SHELL = [
  '/app/',
  '/app/app.css',
  '/app/app.js',
  '/app/lib/records.js',
  '/app/lib/data.js',
  '/app/lib/saved.js',
  '/app/models/kernels.js',
  '/app/models/registry.js',
  '/app/models/render.js',
  '/app/models/specs/index.json',
  '/app/models/specs/signal-detection.json',
  '/app/models/specs/geometric-deviation.json',
  '/app/models/specs/exponential-attenuation.json',
  '/app/manifest.webmanifest',
  '/app/icons/icon.svg',
  '/app/icons/icon-192.png',
  '/app/icons/icon-512.png',
  '/assets/style.css',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const shell = await caches.open(SHELL_CACHE);
    await shell.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })));
    try { await storeResearch(await fetch(RESEARCH, { cache: 'no-cache' })); } catch { /* offline install: data cached on first app fetch */ }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('vss-app-shell-') && key !== SHELL_CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

async function storeResearch(res) {
  if (!res || !res.ok) return res;
  const body = await res.clone().arrayBuffer();
  const headers = new Headers(res.headers);
  headers.set(CACHED_AT, new Date().toISOString());
  const cache = await caches.open(DATA_CACHE);
  await cache.put(RESEARCH, new Response(body, { status: 200, headers }));
  return res;
}

function withTimeout(promise, ms) {
  return Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error('network timeout')), ms))]);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // CDN (MathJax) and external links: browser default

  if (url.pathname === RESEARCH) {
    event.respondWith((async () => {
      try {
        const res = await withTimeout(fetch(req), NETWORK_TIMEOUT_MS);
        if (res.ok) { event.waitUntil(storeResearch(res.clone())); return res; }
        throw new Error('HTTP ' + res.status);
      } catch {
        const cached = await (await caches.open(DATA_CACHE)).match(RESEARCH);
        return cached || Response.error();
      }
    })());
    return;
  }

  const inShell = url.pathname.startsWith('/app/') || url.pathname === '/assets/style.css';
  if (!inShell) return;
  event.respondWith((async () => {
    const cache = await caches.open(SHELL_CACHE);
    try {
      const res = await withTimeout(fetch(req), NETWORK_TIMEOUT_MS);
      if (res.ok && SHELL.includes(url.pathname)) event.waitUntil(cache.put(url.pathname, res.clone()));
      return res;
    } catch {
      const key = req.mode === 'navigate' ? '/app/' : url.pathname;
      return (await cache.match(key)) || (await cache.match(req)) || Response.error();
    }
  })());
});
