/* Drug Lens — openFDA client.
 *
 * One endpoint, two query shapes (search by name, fetch by id). Caching and the
 * request budget matter here for the same reason as everywhere else: openFDA
 * allows ~1,000 requests/day per IP without a key.
 */

window.DL = window.DL || {};

(function (DL) {
  "use strict";

  var CACHE_PREFIX = "dl.cache.v1.";
  var BUDGET_KEY = "dl.budget.v1";
  var BASE = "https://api.fda.gov/drug/label.json";

  /* ------------------------------------------------------------- storage */

  function lsGet(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function lsSet(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      return false;
    }
  }

  function cacheGet(key) {
    var hit = lsGet(CACHE_PREFIX + key, null);
    return hit && hit.t ? hit : null;
  }

  function cacheSet(key, data, ttl) {
    lsSet(CACHE_PREFIX + key, { t: Date.now(), ttl: ttl || 0, data: data });
  }

  function fresh(hit) {
    return !!hit && (!hit.ttl || Date.now() - hit.t < hit.ttl);
  }

  /* -------------------------------------------------------------- budget */

  function day() {
    return new Date().toISOString().slice(0, 10);
  }

  var budget = {
    load: function () {
      var b = lsGet(BUDGET_KEY, null);
      if (!b || b.day !== day()) b = { day: day(), n: 0 };
      return b;
    },
    spend: function (n) {
      var b = budget.load();
      b.n += n || 1;
      lsSet(BUDGET_KEY, b);
      return b;
    },
    remaining: function () {
      return Math.max(0, DL.LIMITS.perDay - budget.load().n);
    }
  };

  function guard() {
    if (budget.remaining() < 1) {
      var err = new Error(
        "Today's openFDA request budget is used up (" + DL.LIMITS.perDay +
        " requests per IP). It resets on the next UTC day."
      );
      err.code = "budget";
      throw err;
    }
  }

  /* --------------------------------------------------------------- fetch */

  function fetchJson(url) {
    var controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = setTimeout(function () { if (controller) controller.abort(); }, 15000);
    var init = { headers: { Accept: "application/json" } };
    if (controller) init.signal = controller.signal;

    return fetch(url, init)
      .then(function (res) {
        return res.text().then(function (text) {
          var body = null;
          try { body = text ? JSON.parse(text) : null; } catch (e) { body = null; }
          return { status: res.status, ok: res.ok, body: body };
        });
      })
      .then(function (r) {
        clearTimeout(timer);
        if (r.status === 404) return { empty: true, body: r.body };
        if (r.status === 429) {
          var e = new Error("openFDA is rate-limiting this browser. Wait a minute and try again.");
          e.code = "rate";
          throw e;
        }
        if (!r.ok) {
          var err = new Error("openFDA returned " + r.status + ".");
          err.code = "http";
          throw err;
        }
        return { empty: false, body: r.body };
      })
      .catch(function (err) {
        clearTimeout(timer);
        if (err.name === "AbortError") {
          var t = new Error("openFDA took too long to answer.");
          t.code = "timeout";
          throw t;
        }
        if (!err.code) {
          err.code = "network";
          err.message =
            location.protocol === "file:"
              ? "Run the app through serve.ps1 — browsers block API calls from file:// pages."
              : "Could not reach openFDA. Check your connection.";
        }
        throw err;
      });
  }

  /* ------------------------------------------------------------ normalize */

  function cleanTerm(term) {
    return String(term || "")
      .replace(/["\\:+\-()\[\]{}^~*?]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function summary(rec) {
    var o = (rec && rec.openfda) || {};
    return {
      id: rec && rec.id ? rec.id : "",
      brand: DL.titleCase(DL.first(o.brand_name)) || DL.titleCase(DL.first(o.generic_name)) || "Untitled label",
      generic: DL.titleCase(DL.first(o.generic_name)),
      manufacturer: DL.titleCase(DL.first(o.manufacturer_name)),
      route: DL.list(o.route).join(", "),
      type: DL.first(o.product_type),
      effective: (rec && rec.effective_time) || ""
    };
  }

  /* ------------------------------------------------------------------ API */

  function search(term) {
    var q = cleanTerm(term);
    if (!q) return Promise.resolve([]);

    var key = "s:" + q.toLowerCase();
    var hit = cacheGet(key);
    if (fresh(hit)) return Promise.resolve(hit.data);

    var phrase = '"' + q + '"';
    var searchExpr =
      "openfda.brand_name:" + phrase +
      " OR openfda.generic_name:" + phrase +
      " OR openfda.substance_name:" + phrase;

    var url = BASE + "?search=" + encodeURIComponent(searchExpr) +
      "&limit=12&sort=" + encodeURIComponent("effective_time:desc");

    guard();
    budget.spend(1);

    return fetchJson(url).then(function (r) {
      if (r.empty || !r.body || !r.body.results) {
        cacheSet(key, [], 3 * 60 * 60 * 1000);
        return [];
      }
      var seen = {};
      var out = [];
      r.body.results.forEach(function (rec) {
        var s = summary(rec);
        if (!s.id || seen[s.id]) return;
        seen[s.id] = 1;
        out.push(s);
      });
      cacheSet(key, out, 3 * 60 * 60 * 1000);
      return out;
    });
  }

  function label(id) {
    if (!id) return Promise.reject(new Error("Missing label id."));

    var key = "l:" + id;
    var hit = cacheGet(key);
    if (hit) return Promise.resolve(hit.data);

    var url = BASE + "?search=" + encodeURIComponent('id:"' + id + '"') + "&limit=1";
    guard();
    budget.spend(1);

    return fetchJson(url).then(function (r) {
      if (r.empty || !r.body || !r.body.results || !r.body.results.length) {
        var err = new Error("That label is no longer in the openFDA index.");
        err.code = "missing";
        throw err;
      }
      var rec = r.body.results[0];
      cacheSet(key, rec, 24 * 60 * 60 * 1000);
      return rec;
    });
  }

  DL.cache = {
    get: cacheGet,
    set: cacheSet,
    fresh: fresh,
    clear: function () {
      Object.keys(localStorage)
        .filter(function (k) { return k.indexOf(CACHE_PREFIX) === 0; })
        .forEach(function (k) { localStorage.removeItem(k); });
    }
  };

  DL.api = {
    search: search,
    label: label,
    budget: budget,
    remaining: budget.remaining
  };
})(window.DL);
