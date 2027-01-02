/* vss365 app service worker. Scope: /app/ (registered from /app/app.js).
 * It controls only /app/ pages, so the production website keeps its normal
 * network behaviour. Strategy: network first with cache fallback, so daily
 * research and app files update without rebuilding or reinstalling. */
const VERSION = 'app-004-v22';
const SHELL_CACHE = `vss-app-shell-${VERSION}`;
const DATA_CACHE = 'vss-app-data-v1';
const VENDOR_CACHE = 'vss-app-vendor-mathjax-3.2.2';
const RESEARCH = '/research.json';
const CACHED_AT = 'X-VSS-Cached-At';
const NETWORK_TIMEOUT_MS = 4000;

const SHELL = [
  '/app/',
  '/app/app.css',
  '/app/app.js',
  '/app/draft-view.js',
  '/app/lib/records.js',
  '/app/lib/data.js',
  '/app/lib/saved.js',
  '/app/lib/drafts.js',
  '/app/lib/generate.js',
  '/app/lib/contract.js',
  '/app/schemas/word-exploration.v1.schema.json',
  '/assets/models/kernels.js',
  '/assets/models/registry.js',
  '/assets/models/render.js',
  '/assets/models/specs/index.json',
  '/assets/models/specs/signal-detection.json',
  '/assets/models/specs/geometric-deviation.json',
  '/assets/models/specs/exponential-attenuation.json',
  '/assets/models/specs/linear-relationship.json',
  '/assets/models/specs/exponential-change.json',
  '/assets/models/specs/oscillation.json',
  '/assets/models/specs/normal-distribution.json',
  '/assets/models/specs/reflection.json',
  '/assets/models/specs/inverse-square.json',
  '/assets/models/specs/ratio-scaling.json',
  '/assets/models/specs/rotation.json',
  '/assets/models/chemistry.js',
  '/assets/models/data/elements.js',
  '/assets/models/specs/molecular-composition.json',
  '/assets/models/specs/unit-conversion.json',
  '/assets/models/specs/mass-molar-concentration.json',
  '/assets/models/specs/sinusoidal-intensity.json',
  '/assets/models/specs/coating-thickness.json',
  '/assets/models/specs/gaussian-diffusion.json',
  '/assets/models/specs/gaussian-blur.json',
  '/assets/models/specs/wave-interference.json',
  '/assets/models/specs/bragg-reflection.json',
  '/assets/models/specs/binary-symmetric-channel.json',
  '/assets/models/specs/polynomial-extrapolation.json',
  '/assets/models/specs/weighted-ore-grade.json',
  '/assets/models/specs/ideal-gas-carbon.json',
  '/assets/models/specs/electric-field-orientation.json',
  '/assets/models/specs/surface-roughness.json',
  '/assets/models/specs/feedback-correction.json',
  '/assets/models/specs/inverse-square-illumination.json',
  '/assets/models/specs/thermal-equilibrium.json',
  '/assets/models/specs/acoustic-beats.json',
  '/assets/models/specs/sleep-homeostasis.json',
  '/assets/models/specs/resource-depletion.json',
  '/assets/models/specs/claim-support-fraction.json',
  '/assets/models/specs/constant-hazard-survival.json',
  '/assets/models/specs/temporal-summation.json',
  '/assets/models/specs/logistic-map-sensitivity.json',
  '/assets/models/specs/sound-pressure-level.json',
  '/app/editorial.js',
  '/app/lib/config.js',
  '/app/lib/db.js',
  '/app/lib/personal.js',
  '/app/lib/personal-io.js',
  '/app/lib/publish-prep.js',
  '/collections.json',
  '/app/manifest.webmanifest',
  '/app/icons/icon.svg',
  '/app/icons/icon-192.png',
  '/app/icons/icon-512.png',
  '/assets/style.css',
];

// Self-hosted MathJax: precached so saved research renders mathematics offline.
const MATHJAX = '/assets/vendor/mathjax/3.2.2/';
const VENDOR = [
  MATHJAX + 'tex-chtml.js',
  MATHJAX + 'ui/safe.js',
  MATHJAX + 'output/chtml/fonts/woff-v2/MathJax_AMS-Regular.woff',
  MATHJAX + 'output/chtml/fonts/woff-v2/MathJax_Calligraphic-Bold.woff',
  MATHJAX + 'output/chtml/fonts/woff-v2/MathJax_Calligraphic-Regular.woff',
  MATHJAX + 'output/chtml/fonts/woff-v2/MathJax_Fraktur-Bold.woff',
  MATHJAX + 'output/chtml/fonts/woff-v2/MathJax_Fraktur-Regular.woff',
  MATHJAX + 'output/chtml/fonts/woff-v2/MathJax_Main-Bold.woff',
  MATHJAX + 'output/chtml/fonts/woff-v2/MathJax_Main-Italic.woff',
  MATHJAX + 'output/chtml/fonts/woff-v2/MathJax_Main-Regular.woff',
  MATHJAX + 'output/chtml/fonts/woff-v2/MathJax_Math-BoldItalic.woff',
  MATHJAX + 'output/chtml/fonts/woff-v2/MathJax_Math-Italic.woff',
  MATHJAX + 'output/chtml/fonts/woff-v2/MathJax_Math-Regular.woff',
  MATHJAX + 'output/chtml/fonts/woff-v2/MathJax_SansSerif-Bold.woff',
  MATHJAX + 'output/chtml/fonts/woff-v2/MathJax_SansSerif-Italic.woff',
  MATHJAX + 'output/chtml/fonts/woff-v2/MathJax_SansSerif-Regular.woff',
  MATHJAX + 'output/chtml/fonts/woff-v2/MathJax_Script-Regular.woff',
  MATHJAX + 'output/chtml/fonts/woff-v2/MathJax_Size1-Regular.woff',
  MATHJAX + 'output/chtml/fonts/woff-v2/MathJax_Size2-Regular.woff',
  MATHJAX + 'output/chtml/fonts/woff-v2/MathJax_Size3-Regular.woff',
  MATHJAX + 'output/chtml/fonts/woff-v2/MathJax_Size4-Regular.woff',
  MATHJAX + 'output/chtml/fonts/woff-v2/MathJax_Typewriter-Regular.woff',
  MATHJAX + 'output/chtml/fonts/woff-v2/MathJax_Vector-Bold.woff',
  MATHJAX + 'output/chtml/fonts/woff-v2/MathJax_Vector-Regular.woff',
  MATHJAX + 'output/chtml/fonts/woff-v2/MathJax_Zero.woff',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const shell = await caches.open(SHELL_CACHE);
    await shell.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })));
    try { await (await caches.open(VENDOR_CACHE)).addAll(VENDOR); } catch { /* math falls back to text until cached */ }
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

  // Versioned, immutable vendor files: cache first.
  if (url.pathname.startsWith(MATHJAX)) {
    event.respondWith((async () => {
      const cache = await caches.open(VENDOR_CACHE);
      const hit = await cache.match(url.pathname);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) event.waitUntil(cache.put(url.pathname, res.clone()));
      return res;
    })());
    return;
  }

  if (url.pathname.startsWith('/api/')) return; // generation API: always network, never cached
  const inShell = url.pathname.startsWith('/app/') || SHELL.includes(url.pathname); // includes /collections.json
  if (!inShell) return;
  event.respondWith((async () => {
    const cache = await caches.open(SHELL_CACHE);
    try {
      const res = await withTimeout(fetch(req), NETWORK_TIMEOUT_MS);
      if (res.ok && (SHELL.includes(url.pathname) || url.pathname === '/app/config.json')) event.waitUntil(cache.put(url.pathname, res.clone()));
      return res;
    } catch {
      const key = req.mode === 'navigate' ? '/app/' : url.pathname;
      return (await cache.match(key)) || (await cache.match(req)) || Response.error();
    }
  })());
});
