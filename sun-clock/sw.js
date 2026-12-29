/* Sun Clock - service worker.
 *
 * Precache the shell so the last place and both days open offline: all sun
 * and moon maths run locally. Cross-origin place lookups (Open-Meteo
 * geocoding, Zippopotam.us) are not intercepted; they need a connection and
 * the app reports a friendly error when they fail.
 */

var SHELL_CACHE = "sunclock-shell-v1";
var RUNTIME_CACHE = "sunclock-runtime-v1";
var CACHE_PREFIX = "sunclock-";
var MAX_RUNTIME_ENTRIES = 40;

var SHELL = [
  "./",
  "./index.html",
  "./css/styles.css",
  "./js/api.js",
  "./js/app.js",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/maskable-192.png",
  "./icons/maskable-512.png",
  "./icons/apple-touch-icon.png"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then(function (cache) { return cache.addAll(SHELL); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches
      .keys()
      .then(function (keys) {
        return Promise.all(
          keys
            .filter(function (k) {
              /* Several apps can share one origin when they are hosted
               * together; only clear caches that belong to this app. */
              return (
                k !== SHELL_CACHE &&
                k !== RUNTIME_CACHE &&
                k.indexOf(CACHE_PREFIX) === 0
              );
            })
            .map(function (k) { return caches.delete(k); })
        );
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return;

  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(networkFirst(req));
});

function trimCache(cache) {
  return cache.keys().then(function (keys) {
    if (keys.length <= MAX_RUNTIME_ENTRIES) return;
    return Promise.all(
      keys.slice(0, keys.length - MAX_RUNTIME_ENTRIES).map(function (k) {
        return cache.delete(k);
      })
    );
  });
}

function networkFirst(req) {
  return caches.open(RUNTIME_CACHE).then(function (cache) {
    return fetch(req)
      .then(function (res) {
        if (res && res.ok && res.type === "basic") {
          cache.put(req, res.clone()).then(function () { return trimCache(cache); });
        }
        return res;
      })
      .catch(function (err) {
        return caches.match(req).then(function (hit) {
          if (hit) return hit;
          if (req.mode === "navigate") {
            return caches.match("./index.html").then(function (shell) {
              if (shell) return shell;
              throw err;
            });
          }
          throw err;
        });
      });
  });
}
