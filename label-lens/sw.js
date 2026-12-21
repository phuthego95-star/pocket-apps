/* LabelLens — service worker.
 *
 * Goal: the app opens and works offline (paste-a-label analysis is entirely
 * local). Lookups still need the network, and the app already has honest
 * error states for that.
 *
 * Strategy is network-first for same-origin files so edits show up on the
 * next load; the cache is the fallback when the network is gone. Open Food
 * Facts requests pass straight through — the app has its own localStorage
 * cache and in-flight sharing.
 */
var SHELL_CACHE = "labellens-shell-v3";
var RUNTIME_CACHE = "labellens-runtime-v3";
var CACHE_PREFIX = "labellens-";
var MAX_RUNTIME_ENTRIES = 60;

var SHELL = [
  "./",
  "./index.html",
  "./css/styles.css",
  "./js/data-additives.js",
  "./js/gmo.js",
  "./js/engine.js",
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
      .then(function (cache) {
        return cache.addAll(SHELL);
      })
      .then(function () {
        return self.skipWaiting();
      })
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
            .map(function (k) {
              return caches.delete(k);
            })
        );
      })
      .then(function () {
        return self.clients.claim();
      })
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
          cache.put(req, res.clone()).then(function () {
            return trimCache(cache);
          });
        }
        return res;
      })
      .catch(function (err) {
        return caches.match(req).then(function (hit) {
          if (hit) return hit;
          /* A page navigated offline still needs the shell, not a network error. */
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
