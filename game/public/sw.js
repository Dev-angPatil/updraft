/*
 * Offline support for the booth. After one visit with Wi-Fi, Updraft keeps working with no network at all,
 * even after a reload or a reboot of the booth PC.
 *
 * Network first (so a new deck or config.json reaches the booth when it's online), with a short timeout,
 * then the cached copy. The page itself puts every file it loaded into the cache (see main.ts), because
 * those files were fetched before this worker was in control.
 */
const CACHE = 'updraft-v1';
const TIMEOUT_MS = 3000;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(fromNetworkOrCache(req));
});

async function fromNetworkOrCache(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await Promise.race([
      fetch(req),
      new Promise((_, reject) => setTimeout(() => reject(new Error('slow network')), TIMEOUT_MS)),
    ]);
    if (res.ok) await cache.put(req, res.clone());
    return res;
  } catch (err) {
    // Result-card links carry ?r=..., so match the page itself whatever the query.
    const hit = (await cache.match(req)) || (req.mode === 'navigate' && (await cache.match('./', { ignoreSearch: true })));
    if (hit) return hit;
    throw err;
  }
}
