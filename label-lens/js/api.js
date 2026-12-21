/* LabelLens — Open Food Facts client.
 *
 * Two endpoints:
 *   search.openfoodfacts.org  — text search, returns a light product index
 *   world.openfoodfacts.org   — full product record by barcode
 *
 * Both are open (no key). Search is rate limited to roughly 10 requests per
 * minute, so results are cached and identical in-flight requests are shared.
 */
(function () {
  var LL = (window.LL = window.LL || {});

  var CACHE_PREFIX = "ll.cache.v3:";
  var SEARCH_TTL = 60 * 60 * 1000;
  var PRODUCT_TTL = 24 * 60 * 60 * 1000;
  var MAX_CACHE_ENTRIES = 80;

  var SEARCH_FIELDS = [
    "code", "product_name", "brands", "quantity", "image_front_small_url",
    "nova_group", "nutriscore_grade", "ingredients", "ingredients_text"
  ].join(",");

  var PRODUCT_FIELDS = [
    "code", "product_name", "brands", "quantity", "serving_size",
    "ingredients_text", "ingredients", "additives_tags", "additives_n",
    "nova_group", "nutriscore_grade", "nutriments", "allergens_tags",
    "traces_tags", "labels_tags", "ingredients_analysis_tags",
    "countries_tags", "categories_tags", "image_front_url",
    "image_front_small_url"
  ].join(",");

  var inflight = new Map();

  /* ------------------------------ cache ------------------------------ */

  function cacheGet(key) {
    try {
      var raw = localStorage.getItem(CACHE_PREFIX + key);
      if (!raw) return null;
      var rec = JSON.parse(raw);
      if (!rec || typeof rec.t !== "number") return null;
      if (Date.now() - rec.t > rec.ttl) {
        localStorage.removeItem(CACHE_PREFIX + key);
        return null;
      }
      return rec.data;
    } catch (e) {
      return null;
    }
  }

  function cacheSet(key, data, ttl) {
    try {
      localStorage.setItem(CACHE_PREFIX + key, JSON.stringify({ t: Date.now(), ttl: ttl, data: data }));
      pruneCache();
    } catch (e) {
      /* Quota or private mode — the app still works, just uncached. */
    }
  }

  function pruneCache() {
    try {
      var keys = [];
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf(CACHE_PREFIX) === 0) {
          var rec = null;
          try {
            rec = JSON.parse(localStorage.getItem(k));
          } catch (e) {}
          keys.push({ k: k, t: rec && rec.t ? rec.t : 0 });
        }
      }
      if (keys.length <= MAX_CACHE_ENTRIES) return;
      keys.sort(function (a, b) {
        return a.t - b.t;
      });
      keys.slice(0, keys.length - MAX_CACHE_ENTRIES).forEach(function (x) {
        localStorage.removeItem(x.k);
      });
    } catch (e) {}
  }

  /* ----------------------------- requests ---------------------------- */

  function request(url, timeoutMs) {
    var controller = new AbortController();
    var timer = setTimeout(function () {
      controller.abort();
    }, timeoutMs || 15000);
    return fetch(url, {
      signal: controller.signal,
      headers: { Accept: "application/json" }
    })
      .then(function (res) {
        clearTimeout(timer);
        if (res.status === 429) {
          var err = new Error("rate");
          err.kind = "rate";
          throw err;
        }
        if (res.status === 404) {
          var nf = new Error("notfound");
          nf.kind = "notfound";
          throw nf;
        }
        if (!res.ok) {
          var se = new Error("http " + res.status);
          se.kind = "server";
          se.status = res.status;
          throw se;
        }
        return res.json();
      })
      .catch(function (err) {
        clearTimeout(timer);
        if (err && err.kind) throw err;
        if (err && err.name === "AbortError") {
          var te = new Error("timeout");
          te.kind = "timeout";
          throw te;
        }
        var ne = new Error("offline");
        ne.kind = "offline";
        throw ne;
      });
  }

  function withRetry(url, timeoutMs) {
    return request(url, timeoutMs).catch(function (err) {
      if (err.kind !== "server" && err.kind !== "timeout") throw err;
      return new Promise(function (resolve) {
        setTimeout(resolve, 700);
      }).then(function () {
        return request(url, timeoutMs);
      });
    });
  }

  function shared(key, fn) {
    if (inflight.has(key)) return inflight.get(key);
    var p = fn().then(
      function (v) {
        inflight.delete(key);
        return v;
      },
      function (e) {
        inflight.delete(key);
        throw e;
      }
    );
    inflight.set(key, p);
    return p;
  }

  /* ------------------------------ search ----------------------------- */

  function search(query, page) {
    var q = String(query || "").trim();
    if (q.length < 2) return Promise.resolve({ count: 0, products: [], page: 1 });
    var p = page && page > 1 ? page : 1;
    var key = "s:" + p + ":" + q.toLowerCase();
    var cached = cacheGet(key);
    if (cached) return Promise.resolve(cached);

    var url =
      "https://search.openfoodfacts.org/search?q=" +
      encodeURIComponent(q) +
      "&page_size=24&page=" + p +
      "&fields=" + SEARCH_FIELDS;

    return shared(key, function () {
      return withRetry(url, 15000).then(function (data) {
        var seen = new Set();
        var products = (data.hits || [])
          .map(normalizeSearchHit)
          .filter(function (x) {
            if (!x.code || !x.name) return false;
            if (seen.has(x.code)) return false;
            seen.add(x.code);
            return true;
          })
          .map(function (x, i) {
            /* Crowd-sourced data is uneven: push records that actually carry
             * ingredients, processing or nutrition ahead of empty shells,
             * keeping the search engine's order within each tier. */
            var richness = (x.ingredients.length ? 2 : 0) + (x.nova ? 1 : 0) +
              (x.nutriscore && x.nutriscore !== "unknown" ? 1 : 0) + (x.image ? 1 : 0);
            return { x: x, i: i, r: richness };
          })
          .sort(function (a, b) {
            return b.r - a.r || a.i - b.i;
          })
          .map(function (o) {
            return o.x;
          });

        var out = { count: data.count || 0, page: p, products: products };
        cacheSet(key, out, SEARCH_TTL);
        return out;
      });
    });
  }

  function normalizeSearchHit(h) {
    return {
      code: String(h.code || ""),
      name: h.product_name || "",
      brands: h.brands || "",
      quantity: h.quantity || "",
      image: h.image_front_small_url || "",
      nova: numeric(h.nova_group),
      nutriscore: h.nutriscore_grade || "",
      ingredientsText: h.ingredients_text || "",
      ingredients: (h.ingredients || []).map(function (i) {
        return { text: i.text || "", id: i.id || "" };
      })
    };
  }

  /* ----------------------------- product ----------------------------- */

  function barcodeCandidates(input) {
    var digits = String(input || "").replace(/[^0-9]/g, "");
    if (!digits) return [];
    var out = [digits];
    if (digits.length === 8) out.push("00000" + digits);
    if (digits.length === 12) out.push("0" + digits);
    if (digits.length === 13 && digits[0] === "0") out.push(digits.slice(1));
    if (digits.length === 14 && digits[0] === "0") out.push(digits.slice(1));
    return out.filter(function (v, i, a) {
      return a.indexOf(v) === i;
    });
  }

  function getProduct(barcode) {
    var candidates = barcodeCandidates(barcode);
    if (!candidates.length) {
      return Promise.reject({ kind: "invalid", message: "That does not look like a barcode." });
    }

    var key = "p:" + candidates[0];
    var cached = cacheGet(key);
    if (cached) return Promise.resolve(cached);

    return shared(key, function () {
      var i = 0;
      function next() {
        if (i >= candidates.length) {
          return { status: 0, product: null, code: candidates[0] };
        }
        var code = candidates[i++];
        var url =
          "https://world.openfoodfacts.org/api/v2/product/" +
          encodeURIComponent(code) +
          ".json?fields=" + PRODUCT_FIELDS;
        return withRetry(url, 15000).then(function (data) {
          if (data && data.status === 1 && data.product) {
            var out = { status: 1, code: String(data.code || code), product: data.product };
            cacheSet(key, out, PRODUCT_TTL);
            return out;
          }
          return next();
        });
      }
      return next();
    });
  }

  function numeric(v) {
    var n = parseFloat(v);
    return isFinite(n) ? n : null;
  }

  LL.api = {
    search: search,
    getProduct: getProduct,
    barcodeCandidates: barcodeCandidates,
    PRODUCT_FIELDS: PRODUCT_FIELDS
  };
})();
