/* ZENFUT service worker. The version and the shell file list are filled in by vite.web.config.ts at build time.
 *  - app shell (index, JS, CSS, fonts, icons): precached, cache-first;
 *  - data/*.json: network-first (new data shows as soon as there is a connection), cached copy when offline;
 *  - assets/img: stale-while-revalidate;
 *  - face images come from the game's CDN and are left to the browser's own HTTP cache. */
const VERSION = '__VERSION__';
const SHELL = ['__SHELL__'];
const SHELL_CACHE = `shell-${VERSION}`;
const DATA_CACHE = 'data-v1';
const IMG_CACHE = 'img-v1';
const KEEP = new Set([SHELL_CACHE, DATA_CACHE, IMG_CACHE]);

/**
 * A copy of a response that is not marked as redirected. Cloudflare Pages redirects index.html → ./ (308); a redirected
 * response used to answer a page navigation makes Safari fail with "Safari can't open the page".
 */
async function clean(res) {
  if (!res.redirected) return res;
  const body = await res.blob();
  return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await Promise.all(SHELL.map(async (u) => {
      const res = await fetch(new Request(u, { cache: 'reload' }));
      if (res.ok) await cache.put(u, await clean(res));
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => !KEEP.has(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const fresh = await fetch(request);
    if (fresh.ok) await cache.put(request, fresh.clone());
    return fresh;
  } catch (err) {
    const cached = await cache.match(request);
    if (cached) return cached;
    throw err;
  }
}

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  const refresh = fetch(request).then((res) => {
    if (res.ok) void cache.put(request, res.clone());
    return res;
  });
  if (cached) { refresh.catch(() => undefined); return cached; }
  return refresh;
}

async function shellFirst(request) {
  const cached = await caches.match(request, { ignoreSearch: true });
  if (cached) return cached;
  const res = await clean(await fetch(request));
  if (res.ok) { const cache = await caches.open(SHELL_CACHE); await cache.put(request, res.clone()); }
  return res;
}

/** Pages: the network first (new versions show at once), the cached app page when offline. Never a redirected response. */
async function navigate(request) {
  try {
    const res = await clean(await fetch(request));
    if (res.ok) return res;
  } catch {
    // offline: fall back to the cached page below
  }
  const cached = await caches.match('./');
  return cached ? clean(cached) : fetch('./');
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const scope = new URL(self.registration.scope).pathname;
  const path = url.pathname.startsWith(scope) ? url.pathname.slice(scope.length) : url.pathname.slice(1);

  if (path.startsWith('api/')) return; // cloud sync: always the network, never cached

  if (request.mode === 'navigate') {
    event.respondWith(navigate(request));
  } else if (path.startsWith('data/')) {
    event.respondWith(networkFirst(request, DATA_CACHE));
  } else if (path.startsWith('assets/')) {
    event.respondWith(staleWhileRevalidate(request, IMG_CACHE));
  } else {
    event.respondWith(shellFirst(request));
  }
});
