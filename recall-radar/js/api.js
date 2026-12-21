/* Recall Radar — API clients.
 *
 * Three public sources, all CORS-enabled, no key:
 *   openFDA enforcement   (food / drug / device recalls)
 *   NHTSA vPIC            (VIN -> make, model, year)
 *   NHTSA recalls         (campaigns for a make/model/year)
 *
 * Two rules shape this file:
 *   1. openFDA allows ~1,000 requests/day per IP without a key, so everything
 *      is cached and the app counts what it spends.
 *   2. A 404 from openFDA means "no matches", not "broken".
 */

window.RR = window.RR || {};

(function (RR) {
  "use strict";

  var CACHE_PREFIX = "rr.cache.v2.";
  var BUDGET_KEY = "rr.budget.v1";
  var MINUTE_KEY = "rr.minute.v1";

  var FDA_BASE = "https://api.fda.gov/";
  var VPIC_BASE = "https://vpic.nhtsa.dot.gov/api/vehicles/";
  var NHTSA_BASE = "https://api.nhtsa.gov/recalls/recallsByVehicle";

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
    if (!hit || !hit.t) return null;
    return hit;
  }

  function cacheSet(key, data, ttlMs) {
    lsSet(CACHE_PREFIX + key, { t: Date.now(), ttl: ttlMs || 0, data: data });
  }

  function cacheFresh(hit) {
    if (!hit) return false;
    if (!hit.ttl) return true;
    return Date.now() - hit.t < hit.ttl;
  }

  /* -------------------------------------------------------------- budget */
  /* UTC day: conservative, because openFDA's own reset point is not public. */

  function todayKey() {
    return new Date().toISOString().slice(0, 10);
  }

  var budget = {
    load: function () {
      var b = lsGet(BUDGET_KEY, null);
      if (!b || b.day !== todayKey()) b = { day: todayKey(), n: 0 };
      return b;
    },
    spend: function (count) {
      var b = budget.load();
      b.n += count || 1;
      lsSet(BUDGET_KEY, b);
      return b;
    },
    used: function () {
      return budget.load().n;
    },
    remaining: function () {
      return Math.max(0, RR.LIMITS.perDay - budget.used());
    }
  };

  /* A hard ceiling well below the real 1,000 so a browsing session cannot
   * burn the whole day's quota on one refresh loop. */
  function guard(count) {
    if (budget.remaining() < count) {
      var err = new Error(
        "Today's openFDA request budget is used up (" +
          RR.LIMITS.perDay +
          " requests per IP). It resets on the next UTC day."
      );
      err.code = "budget";
      throw err;
    }
  }

  /* --------------------------------------------------------------- fetch */

  function fetchJson(url, timeoutMs) {
    var controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = setTimeout(function () {
      if (controller) controller.abort();
    }, timeoutMs || 15000);

    var init = { headers: { Accept: "application/json" } };
    if (controller) init.signal = controller.signal;

    return fetch(url, init)
      .then(function (res) {
        return res.text().then(function (text) {
          var body = null;
          try {
            body = text ? JSON.parse(text) : null;
          } catch (e) {
            body = null;
          }
          return { status: res.status, ok: res.ok, body: body };
        });
      })
      .then(function (r) {
        clearTimeout(timer);
        if (r.status === 404) {
          /* openFDA: no matches. */
          return { empty: true, body: r.body };
        }
        if (r.status === 429) {
          var e = new Error("The data source is rate-limiting this browser. Wait a minute and try again.");
          e.code = "rate";
          throw e;
        }
        if (!r.ok) {
          var msg = "The data source returned " + r.status + ".";
          if (r.body && r.body.error && r.body.error.message) msg += " " + r.body.error.message;
          var err = new Error(msg);
          err.code = "http";
          throw err;
        }
        return { empty: false, body: r.body };
      })
      .catch(function (err) {
        clearTimeout(timer);
        if (err.name === "AbortError") {
          var t = new Error("The data source took too long to answer.");
          t.code = "timeout";
          throw t;
        }
        if (!err.code) {
          err.code = "network";
          err.message =
            location.protocol === "file:"
              ? "Run the app through serve.ps1 — browsers block API calls from file:// pages."
              : "Could not reach the data source. Check your connection.";
        }
        throw err;
      });
  }

  /* ---------------------------------------------------------------- openFDA */

  /* Lucene query terms: keep apostrophes (the analyzer drops them), strip the
   * syntax characters that would otherwise change the query's meaning. */
  function cleanTerm(term) {
    return String(term || "")
      .replace(/["\\:+\-()\[\]{}^~*?]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function fdaUrl(type, term, limit) {
    var t = RR.typeById(type);
    var raw = String(term || "").trim();
    if (!raw) return null;

    var search;
    if (RR.looksLikeRecallNumber(raw)) {
      /* Check this before cleaning: cleanTerm strips the hyphens that recall
       * numbers are made of. */
      /* Quote it: Lucene reads bare hyphens as NOT, so an unquoted
       * H-1350-2026 turns into "everything except 1350 and 2026". */
      search = 'recall_number:"' + raw.toUpperCase() + '"';
    } else {
      var q = cleanTerm(raw);
      if (!q) return null;
      var phrase = '"' + q + '"';
      search = "recalling_firm:" + phrase + " OR product_description:" + phrase;
    }

    var params = [
      "search=" + encodeURIComponent(search),
      "sort=" + encodeURIComponent("report_date:desc"),
      "limit=" + (limit || 25)
    ];
    return FDA_BASE + t.path + "?" + params.join("&");
  }

  function normalize(record, type) {
    return {
      source: type,
      recall_number: record.recall_number || "",
      firm: record.recalling_firm || "",
      product: record.product_description || "",
      reason: record.reason_for_recall || "",
      classification: record.classification || "",
      status: record.status || "",
      distribution: record.distribution_pattern || "",
      quantity: record.product_quantity || "",
      code_info: record.code_info || "",
      city: record.city || "",
      state: record.state || "",
      country: record.country || "",
      voluntary: record.voluntary_mandated || "",
      report_date: record.report_date || "",
      initiation_date: record.recall_initiation_date || "",
      center_date: record.center_classification_date || ""
    };
  }

  /* One term, several datasets, merged newest-first. */
  function searchFda(term, types, options) {
    var opts = options || {};
    var list = (types && types.length ? types : RR.TYPES.map(function (t) { return t.id; })).filter(function (id) {
      return RR.typeById(id);
    });

    var fresh = [];
    var promises = [];
    var failed = [];

    list.forEach(function (id) {
      var key = "s:" + id + ":" + String(term).trim().toLowerCase();
      var hit = cacheGet(key);
      if (cacheFresh(hit)) {
        fresh.push({ type: id, records: hit.data.records, total: hit.data.total, cached: true });
        return;
      }
      promises.push(
        (function (typeId) {
          var url = fdaUrl(typeId, term, opts.limit || 25);
          if (!url) return Promise.resolve(null);
          guard(1);
          budget.spend(1);
          return fetchJson(url).then(function (r) {
            if (r.empty) return { type: typeId, records: [], total: 0 };
            var body = r.body || {};
            var records = (body.results || []).map(function (rec) {
              return normalize(rec, typeId);
            });
            var total = (body.meta && body.meta.results && body.meta.results.total) || records.length;
            cacheSet(key, { records: records, total: total }, 3 * 60 * 60 * 1000);
            return { type: typeId, records: records, total: total };
          }).catch(function (err) {
            failed.push({ type: typeId, message: err.message, code: err.code });
            return null;
          });
        })(id)
      );
    });

    return Promise.all(promises).then(function (results) {
      var all = fresh.slice();
      results.forEach(function (r) {
        if (r) all.push(r);
      });

      var merged = [];
      var totals = {};
      all.forEach(function (group) {
        totals[group.type] = group.total;
        group.records.forEach(function (rec) {
          merged.push(rec);
        });
      });

      merged.sort(function (a, b) {
        var da = RR.parseFdaDate(a.report_date);
        var db = RR.parseFdaDate(b.report_date);
        return (db ? db.getTime() : 0) - (da ? da.getTime() : 0);
      });

      return {
        records: merged,
        totals: totals,
        failed: failed,
        cached: all.length > 0 && all.every(function (g) { return g.cached; })
      };
    });
  }

  function fetchRecord(type, recallNumber) {
    var key = "r:" + type + ":" + recallNumber.toLowerCase();
    var hit = cacheGet(key);
    if (cacheFresh(hit) || hit) {
      /* Records are immutable once published; a stale copy is still correct. */
      return Promise.resolve(hit.data);
    }
    var url = fdaUrl(type, recallNumber, 1);
    guard(1);
    budget.spend(1);
    return fetchJson(url).then(function (r) {
      if (r.empty || !r.body || !r.body.results || !r.body.results.length) {
        var err = new Error("That recall number is no longer in the openFDA index.");
        err.code = "missing";
        throw err;
      }
      var rec = normalize(r.body.results[0], type);
      cacheSet(key, rec, 0);
      return rec;
    });
  }

  /* ------------------------------------------------------------------ NHTSA */

  function decodeVin(vin) {
    var value = String(vin || "").toUpperCase().trim();
    if (!RR.VIN_RE.test(value)) {
      var bad = new Error("A VIN is 17 characters and never contains I, O or Q.");
      bad.code = "vin";
      return Promise.reject(bad);
    }

    var key = "vin:" + value;
    var hit = cacheGet(key);
    if (cacheFresh(hit)) return Promise.resolve(hit.data);

    guard(0);
    return fetchJson(VPIC_BASE + "DecodeVinValues/" + encodeURIComponent(value) + "?format=json").then(function (r) {
      var row = (r.body && r.body.Results && r.body.Results[0]) || null;
      if (!row) {
        var err = new Error("NHTSA could not decode that VIN.");
        err.code = "vin";
        throw err;
      }
      var decoded = {
        vin: value,
        make: RR.titleCase(pair(row.Make)),
        model: pair(row.Model),
        year: pair(row.ModelYear),
        body: pair(row.BodyClass),
        fuel: pair(row.FuelTypePrimary),
        plant: [RR.titleCase(pair(row.PlantCity)), RR.titleCase(pair(row.PlantState))].filter(Boolean).join(", "),
        errorCode: String(row.ErrorCode || ""),
        errorText: pair(row.ErrorText)
      };
      if (!decoded.make || !decoded.model) {
        var e2 = new Error("This VIN decoded without a usable make and model. Add the vehicle by hand instead.");
        e2.code = "vin";
        throw e2;
      }
      cacheSet(key, decoded, 30 * 24 * 60 * 60 * 1000);
      return decoded;
    });
  }

  function pair(value) {
    var v = String(value == null ? "" : value).trim();
    if (!v || /^(not applicable|0|\d{1,2} - )$/i.test(v)) return "";
    return v;
  }

  function nhtsaUrl(make, model, year) {
    return (
      NHTSA_BASE +
      "?make=" + encodeURIComponent(make) +
      "&model=" + encodeURIComponent(model) +
      "&modelYear=" + encodeURIComponent(year)
    );
  }

  function normalizeNhtsa(r) {
    return {
      source: "vehicle",
      campaign: String(r.NHTSACampaignNumber || ""),
      manufacturer: r.Manufacturer || "",
      component: r.Component || "",
      summary: clean(r.Summary),
      consequence: clean(r.Consequence),
      remedy: clean(r.Remedy),
      notes: clean(r.Notes),
      parkIt: !!r.parkIt,
      parkOutside: !!r.parkOutSide,
      overTheAir: !!r.overTheAirUpdate,
      received: r.ReportReceivedDate || "",
      year: r.ModelYear || "",
      make: r.Make || "",
      model: r.Model || ""
    };
  }

  /* NHTSA ships HTML entities and stray whitespace in these fields. */
  function clean(text) {
    return String(text || "")
      .replace(/\s+/g, " ")
      .replace(/&#39;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/<[^>]+>/g, "")
      .trim();
  }

  /* No public VIN endpoint exists, so this is model-year scope. The caller is
   * responsible for saying so in the interface. */
  function vehicleRecalls(make, model, year) {
    var key = "vr:" + [make, model, year].join("|").toLowerCase();
    var hit = cacheGet(key);
    if (cacheFresh(hit)) return Promise.resolve(hit.data);

    var attempt = function (modelName) {
      return fetchJson(nhtsaUrl(make, modelName, year)).then(function (r) {
        var body = r.body || {};
        var rows = body.results || [];
        return {
          count: typeof body.Count === "number" ? body.Count : rows.length,
          records: rows.map(normalizeNhtsa),
          queried: modelName
        };
      });
    };

    return attempt(model).then(function (result) {
      if (result.count > 0) return result;
      var first = String(model || "").split(/\s+/)[0];
      if (first && first.toLowerCase() !== String(model).toLowerCase()) return attempt(first);
      return result;
    }).then(function (result) {
      cacheSet(key, result, 12 * 60 * 60 * 1000);
      return result;
    });
  }

  RR.cache = {
    get: cacheGet,
    set: cacheSet,
    fresh: cacheFresh,
    clear: function () {
      Object.keys(localStorage)
        .filter(function (k) { return k.indexOf(CACHE_PREFIX) === 0; })
        .forEach(function (k) { localStorage.removeItem(k); });
    }
  };

  RR.remaining = budget.remaining;

  RR.api = {
    budget: budget,
    remaining: budget.remaining,
    searchFda: searchFda,
    fetchRecord: fetchRecord,
    decodeVin: decodeVin,
    vehicleRecalls: vehicleRecalls
  };
})(window.RR);
