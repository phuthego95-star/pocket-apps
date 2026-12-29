/* Rate Lens - data and formatting helpers.
 *
 * Talks only to api.frankfurter.dev (European Central Bank reference rates).
 * No dependencies. Exposes everything on window.RL.
 */
(function (root) {
  "use strict";

  var API_BASE = "https://api.frankfurter.dev/v1";
  var SERVICE = "the rate service";
  var TTL_RATES = 30 * 60 * 1000;        /* ECB fixes once per business day */
  var TTL_HIST = 6 * 60 * 60 * 1000;
  var MAX_STALE = 7 * 24 * 60 * 60 * 1000;
  var HIST_DAYS = 30;
  var HIST_PAD_DAYS = 12;                /* covers holiday weekends in the request */
  var MAX_AMOUNT = 1e12;
  var PREF_KEY = "rl.prefs.v1";

  /* The 30 currencies the ECB publishes reference rates for. */
  var CURRENCIES = [
    { code: "AUD", name: "Australian Dollar" },
    { code: "BRL", name: "Brazilian Real" },
    { code: "CAD", name: "Canadian Dollar" },
    { code: "CHF", name: "Swiss Franc" },
    { code: "CNY", name: "Chinese Yuan" },
    { code: "CZK", name: "Czech Koruna" },
    { code: "DKK", name: "Danish Krone" },
    { code: "EUR", name: "Euro" },
    { code: "GBP", name: "British Pound" },
    { code: "HKD", name: "Hong Kong Dollar" },
    { code: "HUF", name: "Hungarian Forint" },
    { code: "IDR", name: "Indonesian Rupiah" },
    { code: "ILS", name: "Israeli New Shekel" },
    { code: "INR", name: "Indian Rupee" },
    { code: "ISK", name: "Icelandic Krona" },
    { code: "JPY", name: "Japanese Yen" },
    { code: "KRW", name: "South Korean Won" },
    { code: "MXN", name: "Mexican Peso" },
    { code: "MYR", name: "Malaysian Ringgit" },
    { code: "NOK", name: "Norwegian Krone" },
    { code: "NZD", name: "New Zealand Dollar" },
    { code: "PHP", name: "Philippine Peso" },
    { code: "PLN", name: "Polish Zloty" },
    { code: "RON", name: "Romanian Leu" },
    { code: "SEK", name: "Swedish Krona" },
    { code: "SGD", name: "Singapore Dollar" },
    { code: "THB", name: "Thai Baht" },
    { code: "TRY", name: "Turkish Lira" },
    { code: "USD", name: "US Dollar" },
    { code: "ZAR", name: "South African Rand" }
  ];

  var NAMES = {};
  (function () {
    for (var i = 0; i < CURRENCIES.length; i++) NAMES[CURRENCIES[i].code] = CURRENCIES[i].name;
  })();

  /* Device region -> a sensible default quote currency. Rand-zone countries
   * map to ZAR, euro-area countries to EUR. */
  var REGION_CCY = {
    ZA: "ZAR", BW: "ZAR", LS: "ZAR", NA: "ZAR", SZ: "ZAR",
    US: "USD", GB: "GBP", AU: "AUD", CA: "CAD", NZ: "NZD", JP: "JPY",
    IN: "INR", BR: "BRL", MX: "MXN", CH: "CHF", SE: "SEK", NO: "NOK",
    DK: "DKK", PL: "PLN", CZ: "CZK", HU: "HUF", TR: "TRY", IL: "ILS",
    ID: "IDR", MY: "MYR", PH: "PHP", TH: "THB", SG: "SGD", HK: "HKD",
    CN: "CNY", KR: "KRW", RO: "RON", IS: "ISK",
    AT: "EUR", BE: "EUR", CY: "EUR", DE: "EUR", EE: "EUR", ES: "EUR",
    FI: "EUR", FR: "EUR", GR: "EUR", HR: "EUR", IE: "EUR", IT: "EUR",
    LT: "EUR", LU: "EUR", LV: "EUR", MT: "EUR", NL: "EUR", PT: "EUR",
    SI: "EUR", SK: "EUR", BG: "EUR"
  };

  /* ------------------------------------------------------------- errors */

  function makeError(code, message, service) {
    var err = new Error(message);
    err.code = code;
    err.service = service || SERVICE;
    return err;
  }

  function fetchJson(url, options) {
    options = options || {};
    var service = options.service || SERVICE;
    var timeout = options.timeout || 15000;
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = null;
    var timedOut = false;
    if (ctrl && timeout) {
      timer = setTimeout(function () { timedOut = true; ctrl.abort(); }, timeout);
    }
    return fetch(url, {
      signal: ctrl ? ctrl.signal : undefined,
      headers: { Accept: "application/json" },
      cache: "no-store"
    })
      .catch(function () {
        if (timer) clearTimeout(timer);
        if (timedOut) throw makeError("timeout", "The rate service took too long to answer.", service);
        throw makeError("network", "Could not reach the rate service. Check your connection and try again.", service);
      })
      .then(function (res) {
        if (timer) clearTimeout(timer);
        if (!res || typeof res !== "object") {
          throw makeError("network", "Could not reach the rate service. Check your connection and try again.", service);
        }
        if (!res.ok) {
          if (res.status === 404) throw makeError("not_found", "The rate service has no data for that request.", service);
          if (res.status === 429) throw makeError("busy", "The rate service is busy right now. Try again in a minute.", service);
          throw makeError("http", "The rate service answered with HTTP " + res.status + ".", service);
        }
        return res.text();
      })
      .then(function (text) {
        try {
          return JSON.parse(text);
        } catch (e) {
          throw makeError("bad_response", "The rate service returned a response this app could not read.", service);
        }
      });
  }

  /* --------------------------------------------------------------- rates */

  function fetchLatest(base) {
    return fetchJson(API_BASE + "/latest?base=" + encodeURIComponent(base)).then(function (data) {
      if (!data || data.base !== base || typeof data.date !== "string" || !data.rates || typeof data.rates !== "object") {
        throw makeError("bad_response", "The rate service returned a response this app could not read.");
      }
      var rates = {};
      var key;
      var count = 0;
      for (key in data.rates) {
        if (!Object.prototype.hasOwnProperty.call(data.rates, key)) continue;
        if (!NAMES[key]) continue;
        var v = Number(data.rates[key]);
        if (isFinite(v) && v > 0) {
          rates[key] = v;
          count++;
        }
      }
      if (!count) {
        throw makeError("bad_response", "The rate service returned a response this app could not read.");
      }
      rates[base] = 1;
      return { base: base, date: data.date, rates: rates };
    });
  }

  function isoUTC(date) {
    var y = date.getUTCFullYear();
    var m = date.getUTCMonth() + 1;
    var d = date.getUTCDate();
    return y + "-" + (m < 10 ? "0" : "") + m + "-" + (d < 10 ? "0" : "") + d;
  }

  function fetchHistory(base, quote, days) {
    days = days || HIST_DAYS;
    var now = new Date();
    var end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    var start = new Date(end.getTime() - (days + HIST_PAD_DAYS) * 86400000);
    var startStr = isoUTC(start);
    var endStr = isoUTC(end);
    var url = API_BASE + "/" + startStr + ".." + endStr +
      "?base=" + encodeURIComponent(base) + "&symbols=" + encodeURIComponent(quote);
    return fetchJson(url).then(function (data) {
      if (!data || data.base !== base || !data.rates || typeof data.rates !== "object") {
        throw makeError("bad_response", "The rate service returned a response this app could not read.");
      }
      var dates = Object.keys(data.rates).sort();
      var points = [];
      for (var i = 0; i < dates.length; i++) {
        var d = dates[i];
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
        var row = data.rates[d];
        var v = row && Number(row[quote]);
        if (isFinite(v) && v > 0) points.push([d, v]);
      }
      if (!points.length) {
        throw makeError("not_found", "No history is available for that pair.", SERVICE);
      }
      return { base: base, quote: quote, points: points };
    });
  }

  /* --------------------------------------------------------------- cache */

  function readCache(key) {
    try {
      var raw = root.localStorage.getItem(key);
      if (!raw) return null;
      var obj = JSON.parse(raw);
      if (!obj || typeof obj.savedAt !== "number" || !isFinite(obj.savedAt)) return null;
      var age = Date.now() - obj.savedAt;
      if (age > MAX_STALE || age < -5 * 60 * 1000) return null;
      return obj;
    } catch (e) {
      return null;
    }
  }

  function writeCache(key, obj) {
    try {
      root.localStorage.setItem(key, JSON.stringify(obj));
      return true;
    } catch (e) {
      return false;
    }
  }

  function latestKey(base) { return "rl.rates.v1." + base; }
  function historyKey(base, quote) { return "rl.hist.v1." + base + "." + quote; }

  /* ------------------------------------------------------------ prefs */

  function defaultPrefs() {
    var region = "";
    try {
      var m = /[-_]([A-Za-z]{2})$/.exec(root.navigator.language || "");
      if (m) region = m[1].toUpperCase();
    } catch (e) { /* ignore */ }
    var to = REGION_CCY[region];
    if (!to || !NAMES[to]) to = "ZAR";
    var from = to === "USD" ? "EUR" : "USD";
    return { from: from, to: to, amount: 100 };
  }

  function readPrefs() {
    try {
      var raw = root.localStorage.getItem(PREF_KEY);
      if (!raw) return null;
      var obj = JSON.parse(raw);
      if (!obj || typeof obj !== "object") return null;
      if (!NAMES[obj.from] || !NAMES[obj.to] || obj.from === obj.to) return null;
      var amount = obj.amount;
      if (amount !== null && amount !== undefined) {
        amount = Number(amount);
        if (!isFinite(amount) || amount < 0 || amount > MAX_AMOUNT) return null;
      } else {
        amount = null;
      }
      return { from: obj.from, to: obj.to, amount: amount };
    } catch (e) {
      return null;
    }
  }

  function writePrefs(prefs) {
    try {
      root.localStorage.setItem(PREF_KEY, JSON.stringify({
        from: prefs.from,
        to: prefs.to,
        amount: prefs.amount
      }));
    } catch (e) { /* storage full or blocked */ }
  }

  /* ----------------------------------------------------------- numbers */

  var NF_CACHE = {};
  function numberFormat(minF, maxF) {
    var key = minF + ":" + maxF;
    if (!NF_CACHE[key]) {
      NF_CACHE[key] = new Intl.NumberFormat("en-US", { minimumFractionDigits: minF, maximumFractionDigits: maxF });
    }
    return NF_CACHE[key];
  }

  /* The amount as the user typed it, tidied for display. */
  function fmtTypedAmount(v) {
    return numberFormat(2, 8).format(v);
  }

  /* A converted amount: two decimals when it is worth at least one unit,
   * more when the result is a tiny fraction. */
  function fmtConverted(v) {
    var a = Math.abs(v);
    if (a >= 1) return numberFormat(2, 2).format(v);
    if (a >= 0.01) return numberFormat(2, 4).format(v);
    return numberFormat(2, 6).format(v);
  }

  /* A rate: 2 decimals at 100+, 4 at 1+, 6 below. */
  function fmtRate(v) {
    var a = Math.abs(v);
    if (a >= 100) return numberFormat(2, 2).format(v);
    if (a >= 1) return numberFormat(2, 4).format(v);
    return numberFormat(2, 6).format(v);
  }

  function fmtSignedPct(p) {
    var sign = p > 0 ? "+" : (p < 0 ? "\u2212" : "");
    return sign + (Math.abs(p) * 100).toFixed(2) + "%";
  }

  function fmtSignedRate(v) {
    var sign = v > 0 ? "+" : (v < 0 ? "\u2212" : "");
    return sign + fmtRate(Math.abs(v));
  }

  /* Parse an amount typed with a dot or comma decimal mark. Spaces and
   * underscores are ignored. A single separator followed by exactly three
   * digits is treated as a thousands separator (1,500 = 1500), unless the
   * integer part is "0" (0.500 = 0.5). */
  function parseAmount(raw) {
    var s = String(raw == null ? "" : raw).replace(/[\s\u00a0\u202f_']/g, "");
    if (!s) return { ok: false, empty: true };
    if (!/^[0-9.,]+$/.test(s)) {
      return { ok: false, error: "Use digits only, with a dot or a comma for decimals." };
    }
    var lastDot = s.lastIndexOf(".");
    var lastComma = s.lastIndexOf(",");
    var norm;

    if (lastDot !== -1 && lastComma !== -1) {
      var dec = lastDot > lastComma ? "." : ",";
      var grp = dec === "." ? "," : ".";
      var idx = s.lastIndexOf(dec);
      var intPart = s.slice(0, idx);
      var fracPart = s.slice(idx + 1);
      if (!intPart || !/^\d+$/.test(fracPart)) return { ok: false, error: "Check the number." };
      if (fracPart.indexOf(dec) !== -1 || intPart.indexOf(dec) !== -1) {
        return { ok: false, error: "Use only one decimal separator." };
      }
      var grpRe = new RegExp("^\\d{1,3}(\\" + grp + "\\d{3})+$");
      if (intPart.indexOf(grp) !== -1 && !grpRe.test(intPart)) {
        return { ok: false, error: "Check the number." };
      }
      if (fracPart.length > 12) return { ok: false, error: "Too many decimal places." };
      norm = intPart.split(grp).join("") + "." + fracPart;
    } else if (lastDot === -1 && lastComma === -1) {
      norm = s;
    } else {
      var sep = lastDot !== -1 ? "." : ",";
      var parts = s.split(sep);
      if (parts.length > 2) {
        var re = new RegExp("^\\d{1,3}(\\" + sep + "\\d{3})+$");
        if (!re.test(s)) {
          return { ok: false, error: "Use a dot or a comma for decimals, without mixing them." };
        }
        norm = parts.join("");
      } else {
        var ip = parts[0];
        var fp = parts[1];
        if (fp.length === 0) {
          if (!ip) return { ok: false, error: "Check the number." };
          norm = ip;
        } else if (fp.length === 3 && ip.length >= 1 && ip.length <= 3 && ip !== "0") {
          norm = ip + fp;                                       /* 1,500 -> 1500 */
        } else {
          if (fp.length > 12) return { ok: false, error: "Too many decimal places." };
          norm = (ip || "0") + "." + fp;
        }
      }
    }

    if (!/^\d+(\.\d+)?$/.test(norm)) return { ok: false, error: "Check the number." };
    var value = Number(norm);
    if (!isFinite(value)) return { ok: false, error: "Check the number." };
    if (value > MAX_AMOUNT) return { ok: false, error: "That amount is too large. Keep it under one trillion." };
    return { ok: true, value: value };
  }

  /* -------------------------------------------------------------- trend */

  function trendStats(points, days) {
    days = days || HIST_DAYS;
    if (!points || points.length < 2) return null;
    var last = points[points.length - 1];
    var lastT = Date.parse(last[0] + "T00:00:00Z");
    var cut = lastT - days * 86400000;
    var win = [];
    for (var i = 0; i < points.length; i++) {
      if (Date.parse(points[i][0] + "T00:00:00Z") >= cut) win.push(points[i]);
    }
    if (win.length < 2) win = points.slice(-2);
    var first = win[0];
    var end = win[win.length - 1];
    var high = win[0];
    var low = win[0];
    for (var j = 1; j < win.length; j++) {
      if (win[j][1] > high[1]) high = win[j];
      if (win[j][1] < low[1]) low = win[j];
    }
    var changeAbs = end[1] - first[1];
    var changePct = first[1] !== 0 ? changeAbs / first[1] : 0;
    return {
      firstDate: first[0],
      first: first[1],
      lastDate: end[0],
      last: end[1],
      changeAbs: changeAbs,
      changePct: changePct,
      high: high[1],
      highDate: high[0],
      low: low[1],
      lowDate: low[0],
      count: win.length,
      window: win
    };
  }

  /* ------------------------------------------------------------- dates */

  function parseISO(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
    if (!m) return null;
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (isNaN(d.getTime())) return null;
    return d;
  }

  function fmtDate(iso) {
    var d = parseISO(iso);
    if (!d) return String(iso || "");
    try {
      return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(d);
    } catch (e) {
      return String(iso);
    }
  }

  function fmtDayMonth(iso) {
    var d = parseISO(iso);
    if (!d) return String(iso || "");
    try {
      return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(d);
    } catch (e) {
      return String(iso);
    }
  }

  function fmtClock(ts) {
    var d = new Date(ts);
    try {
      return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
    } catch (e) {
      return d.toISOString();
    }
  }

  root.RL = {
    API_BASE: API_BASE,
    SERVICE: SERVICE,
    TTL_RATES: TTL_RATES,
    TTL_HIST: TTL_HIST,
    MAX_STALE: MAX_STALE,
    HIST_DAYS: HIST_DAYS,
    MAX_AMOUNT: MAX_AMOUNT,
    CURRENCIES: CURRENCIES,
    NAMES: NAMES,
    currencyName: function (code) { return NAMES[code] || code; },
    makeError: makeError,
    fetchJson: fetchJson,
    fetchLatest: fetchLatest,
    fetchHistory: fetchHistory,
    readCache: readCache,
    writeCache: writeCache,
    latestKey: latestKey,
    historyKey: historyKey,
    defaultPrefs: defaultPrefs,
    readPrefs: readPrefs,
    writePrefs: writePrefs,
    parseAmount: parseAmount,
    fmtTypedAmount: fmtTypedAmount,
    fmtConverted: fmtConverted,
    fmtRate: fmtRate,
    fmtSignedPct: fmtSignedPct,
    fmtSignedRate: fmtSignedRate,
    trendStats: trendStats,
    fmtDate: fmtDate,
    fmtDayMonth: fmtDayMonth,
    fmtClock: fmtClock,
    isoUTC: isoUTC
  };
})(window);
