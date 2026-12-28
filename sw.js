/* TrailWatch service worker — app-shell caching only.
 *
 * - Navigations / HTML: network-first, falling back to the cached page
 *   when offline (deploys appear when online; offline opens the last
 *   version that was served).
 * - Static CDN assets the app depends on (MapLibre from unpkg,
 *   OpenFreeMap style / sprites / glyphs / tiles): stale-while-revalidate.
 * - Everything else — Overpass API calls and all other data requests:
 *   network only, never cached. Trail data must stay live; the offline
 *   packs are IndexedDB's job, not this worker's.
 */
var CACHE = "trailwatch-v11";
var SHELL = ["./", "index.html", "manifest.webmanifest", "icon-192.png", "icon-512.png"];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE)
      .then(function (cache) { return cache.addAll(SHELL); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        return k === CACHE ? null : caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

function isStaticAsset(url) {
  return url.hostname === "unpkg.com" || url.hostname === "tiles.openfreemap.org";
}

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return;
  var url;
  try { url = new URL(req.url); } catch (e) { return; }

  /* Navigations / HTML: network-first, cache fallback when offline. */
  var accept = req.headers.get("accept") || "";
  if (req.mode === "navigate" || accept.indexOf("text/html") !== -1) {
    event.respondWith(
      fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (cache) { cache.put("index.html", copy); });
        }
        return res;
      }).catch(function () {
        return caches.match("index.html", { ignoreSearch: true });
      })
    );
    return;
  }

  /* Static CDN assets: stale-while-revalidate. */
  if (isStaticAsset(url)) {
    event.respondWith(
      caches.open(CACHE).then(function (cache) {
        return cache.match(req, { ignoreSearch: true }).then(function (cached) {
          var network = fetch(req).then(function (res) {
            if (res && (res.status === 200 || res.type === "opaque")) {
              cache.put(req, res.clone());
            }
            return res;
          }).catch(function () { return cached; });
          return cached || network;
        });
      })
    );
    return;
  }

  /* Everything else (Overpass, API/data): left alone — the browser
     handles it as if there were no service worker. Never cached. */
});
