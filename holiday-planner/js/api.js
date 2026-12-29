/* Holiday Planner - data, date and formatting helpers.
 *
 * Talks only to date.nager.at (Nager.Date): AvailableCountries,
 * PublicHolidays/{year}/{country} and LongWeekend/{year}/{country}.
 * No dependencies. Exposes everything on window.HP.
 */
(function (root) {
  "use strict";

  var API_BASE = "https://date.nager.at/api/v3";
  var SERVICE = "the holiday service";
  var TTL_COUNTRIES = 24 * 60 * 60 * 1000;
  var TTL_DATA = 12 * 60 * 60 * 1000;
  var MAX_STALE = 7 * 24 * 60 * 60 * 1000;
  var PREF_KEY = "hp.prefs.v1";

  /* Used only when the country list has never been fetched and the network is
   * down, so the app still opens on something sensible. */
  var FALLBACK_COUNTRIES = [
    { countryCode: "AU", name: "Australia" },
    { countryCode: "BW", name: "Botswana" },
    { countryCode: "CA", name: "Canada" },
    { countryCode: "FR", name: "France" },
    { countryCode: "DE", name: "Germany" },
    { countryCode: "IN", name: "India" },
    { countryCode: "NA", name: "Namibia" },
    { countryCode: "NL", name: "Netherlands" },
    { countryCode: "NZ", name: "New Zealand" },
    { countryCode: "ZA", name: "South Africa" },
    { countryCode: "GB", name: "United Kingdom" },
    { countryCode: "US", name: "United States" }
  ];
  var FALLBACK_CODES = {};
  (function () {
    for (var i = 0; i < FALLBACK_COUNTRIES.length; i++) FALLBACK_CODES[FALLBACK_COUNTRIES[i].countryCode] = true;
  })();

  /* Region subtags of navigator.language that Nager.Date knows by the same
   * two-letter code. Anything else falls back to South Africa. */
  var REGION_OK = {
    AD: 1, AL: 1, AO: 1, AR: 1, AT: 1, AU: 1, BA: 1, BE: 1, BG: 1, BO: 1, BR: 1,
    BW: 1, CA: 1, CH: 1, CL: 1, CN: 1, CO: 1, CR: 1, CU: 1, CY: 1, CZ: 1, DE: 1,
    DK: 1, DO: 1, EC: 1, EE: 1, EG: 1, ES: 1, FI: 1, FR: 1, GB: 1, GH: 1, GR: 1,
    GT: 1, HK: 1, HN: 1, HR: 1, HU: 1, ID: 1, IE: 1, IL: 1, IN: 1, IS: 1, IT: 1,
    JM: 1, JP: 1, KE: 1, KR: 1, LK: 1, LT: 1, LU: 1, LV: 1, MA: 1, MG: 1, MT: 1,
    MU: 1, MX: 1, MY: 1, MZ: 1, NA: 1, NG: 1, NI: 1, NL: 1, NO: 1, NZ: 1, PA: 1,
    PE: 1, PH: 1, PL: 1, PT: 1, PY: 1, RO: 1, RS: 1, RU: 1, SE: 1, SG: 1, SI: 1,
    SK: 1, SV: 1, TH: 1, TN: 1, TR: 1, TW: 1, UA: 1, US: 1, UY: 1, VE: 1, VN: 1,
    ZA: 1, ZM: 1, ZW: 1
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
        if (timedOut) throw makeError("timeout", "The holiday service took too long to answer.", service);
        throw makeError("network", "Could not reach the holiday service. Check your connection and try again.", service);
      })
      .then(function (res) {
        if (timer) clearTimeout(timer);
        if (!res || typeof res !== "object") {
          throw makeError("network", "Could not reach the holiday service. Check your connection and try again.", service);
        }
        if (res.status === 204) return null;
        if (!res.ok) {
          if (res.status === 404) throw makeError("not_found", "The holiday service has no data for that country and year yet.", service);
          if (res.status === 429) throw makeError("busy", "The holiday service is busy right now. Try again in a minute.", service);
          throw makeError("http", "The holiday service answered with HTTP " + res.status + ".", service);
        }
        return res.text();
      })
      .then(function (text) {
        if (text === null) return null;
        if (!text || !text.replace(/\s+/g, "")) return null;
        try {
          return JSON.parse(text);
        } catch (e) {
          throw makeError("bad_response", "The holiday service returned a response this app could not read.", service);
        }
      });
  }

  /* -------------------------------------------------------------- dates */

  function pad2(n) { return (n < 10 ? "0" : "") + n; }

  function parseISO(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
    if (!m) return null;
    var y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    var dt = new Date(y, mo - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
    return dt;
  }

  /* Calendar-date arithmetic done in UTC so daylight saving never shifts a day. */
  function isoToUTC(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
    if (!m) return NaN;
    return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }

  function utcToISO(ms) {
    var d = new Date(ms);
    return d.getUTCFullYear() + "-" + pad2(d.getUTCMonth() + 1) + "-" + pad2(d.getUTCDate());
  }

  function addDays(iso, n) {
    var t = isoToUTC(iso);
    if (!isFinite(t)) return iso;
    return utcToISO(t + n * 86400000);
  }

  function diffDays(fromIso, toIso) {
    var a = isoToUTC(fromIso), b = isoToUTC(toIso);
    if (!isFinite(a) || !isFinite(b)) return NaN;
    return Math.round((b - a) / 86400000);
  }

  function todayISO() {
    var d = new Date();
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }

  var DTF = {};
  function dtf(key, opts) {
    if (!DTF[key]) {
      try { DTF[key] = new Intl.DateTimeFormat("en-GB", opts); } catch (e) { DTF[key] = null; }
    }
    return DTF[key];
  }

  function fmtFull(iso) {
    var d = parseISO(iso);
    if (!d) return String(iso || "");
    var f = dtf("full", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    return f ? f.format(d) : iso;
  }

  function fmtDayMonth(iso) {
    var d = parseISO(iso);
    if (!d) return String(iso || "");
    var f = dtf("dm", { day: "numeric", month: "short" });
    return f ? f.format(d) : iso;
  }

  function fmtDayMonthYear(iso) {
    var d = parseISO(iso);
    if (!d) return String(iso || "");
    var f = dtf("dmy", { day: "numeric", month: "short", year: "numeric" });
    return f ? f.format(d) : iso;
  }

  function fmtWeekdayShort(iso) {
    var d = parseISO(iso);
    if (!d) return "";
    var f = dtf("wds", { weekday: "short" });
    return f ? f.format(d) : "";
  }

  function fmtWeekdayLong(iso) {
    var d = parseISO(iso);
    if (!d) return "";
    var f = dtf("wdl", { weekday: "long" });
    return f ? f.format(d) : "";
  }

  function fmtMonth(ym) {
    var m = /^(\d{4})-(\d{2})$/.exec(String(ym || ""));
    if (!m) return String(ym || "");
    var d = new Date(Number(m[1]), Number(m[2]) - 1, 1);
    var f = dtf("month", { month: "long", year: "numeric" });
    return f ? f.format(d) : ym;
  }

  function fmtClock(ts) {
    var d = new Date(ts);
    try {
      return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
    } catch (e) {
      return d.toISOString();
    }
  }

  /* "3 - 6 Apr 2026", "30 Dec 2026 - 2 Jan 2027"; same-day ranges collapse. */
  function fmtRange(startIso, endIso) {
    if (!parseISO(startIso) || !parseISO(endIso)) return String(startIso || "") + " \u2013 " + String(endIso || "");
    if (startIso === endIso) return fmtWeekdayShort(startIso) + " " + fmtDayMonthYear(startIso);
    var sameYear = startIso.slice(0, 4) === endIso.slice(0, 4);
    var sameMonth = sameYear && startIso.slice(5, 7) === endIso.slice(5, 7);
    if (sameMonth) {
      return fmtWeekdayShort(startIso) + " " + Number(startIso.slice(8, 10)) + " \u2013 " +
        fmtWeekdayShort(endIso) + " " + Number(endIso.slice(8, 10)) + " " +
        fmtDayMonthYear(endIso).split(" ").slice(1).join(" ");
    }
    if (sameYear) {
      return fmtWeekdayShort(startIso) + " " + fmtDayMonth(startIso) + " \u2013 " +
        fmtWeekdayShort(endIso) + " " + fmtDayMonthYear(endIso);
    }
    return fmtWeekdayShort(startIso) + " " + fmtDayMonthYear(startIso) + " \u2013 " +
      fmtWeekdayShort(endIso) + " " + fmtDayMonthYear(endIso);
  }

  function isWeekend(iso) {
    var d = parseISO(iso);
    if (!d) return false;
    var wd = d.getDay();
    return wd === 0 || wd === 6;
  }

  /* Countdown between two calendar dates: {days, state, text, short}. */
  function countdown(fromIso, toIso) {
    var days = diffDays(fromIso, toIso);
    if (!isFinite(days)) return { days: 0, state: "future", text: "", short: "" };
    if (days === 0) return { days: 0, state: "today", text: "Today", short: "Today" };
    if (days === 1) return { days: 1, state: "future", text: "Tomorrow", short: "Tomorrow" };
    if (days === -1) return { days: -1, state: "passed", text: "Yesterday", short: "Yesterday" };
    if (days > 1) {
      var t = "in " + days + " days";
      return { days: days, state: "future", text: t, short: "in " + days + "d" };
    }
    var n = -days;
    return { days: days, state: "passed", text: n + " days ago", short: n + "d ago" };
  }

  /* --------------------------------------------------------------- countries */

  function fetchCountries() {
    return fetchJson(API_BASE + "/AvailableCountries").then(function (data) {
      if (!Array.isArray(data)) {
        throw makeError("bad_response", "The holiday service returned a response this app could not read.");
      }
      var out = [];
      var seen = {};
      for (var i = 0; i < data.length; i++) {
        var row = data[i];
        if (!row || typeof row !== "object") continue;
        var code = String(row.countryCode || "").toUpperCase();
        var name = String(row.name || "").trim();
        if (!/^[A-Z]{2}$/.test(code) || !name || seen[code]) continue;
        seen[code] = true;
        out.push({ countryCode: code, name: name });
      }
      if (out.length < 50) {
        throw makeError("bad_response", "The holiday service returned a response this app could not read.");
      }
      out.sort(function (a, b) { return a.name.localeCompare(b.name, "en"); });
      return out;
    });
  }

  /* --------------------------------------------------------------- holidays */

  function normalizeHoliday(row) {
    if (!row || typeof row !== "object") return null;
    var date = String(row.date || "");
    if (!parseISO(date)) return null;
    var localName = String(row.localName || row.name || "").trim();
    var name = String(row.name || row.localName || "").trim();
    if (!name && !localName) return null;
    var types = [];
    if (Array.isArray(row.types)) {
      for (var i = 0; i < row.types.length; i++) {
        var t = String(row.types[i] || "").trim();
        if (t && types.indexOf(t) === -1) types.push(t);
      }
    }
    var counties = [];
    if (Array.isArray(row.counties)) {
      for (var j = 0; j < row.counties.length; j++) {
        var c = String(row.counties[j] || "").trim();
        if (c) counties.push(c);
      }
    }
    return {
      date: date,
      localName: localName || name,
      name: name || localName,
      global: row.global !== false,
      types: types,
      counties: counties
    };
  }

  function fetchHolidays(year, country) {
    return fetchJson(API_BASE + "/PublicHolidays/" + encodeURIComponent(year) + "/" + encodeURIComponent(country)).then(function (data) {
      if (!Array.isArray(data)) {
        throw makeError("bad_response", "The holiday service returned a response this app could not read.");
      }
      var out = [];
      for (var i = 0; i < data.length; i++) {
        var h = normalizeHoliday(data[i]);
        if (h && h.date.slice(0, 4) === String(year)) out.push(h);
      }
      out.sort(function (a, b) { return a.date < b.date ? -1 : (a.date > b.date ? 1 : 0); });
      return out;
    });
  }

  function normalizeLongWeekend(row) {
    if (!row || typeof row !== "object") return null;
    var startDate = String(row.startDate || "");
    var endDate = String(row.endDate || "");
    if (!parseISO(startDate) || !parseISO(endDate)) return null;
    var dayCount = Number(row.dayCount);
    if (!isFinite(dayCount) || dayCount < 1) dayCount = diffDays(startDate, endDate) + 1;
    var bridgeDays = [];
    var bridgeStart = null;
    if (Array.isArray(row.bridgeDays)) {
      for (var i = 0; i < row.bridgeDays.length; i++) {
        var raw = row.bridgeDays[i];
        /* Nager.Date returns bridge days as plain ISO date strings; accept
         * holiday-shaped objects too in case the API adds detail later. */
        var b = null;
        if (typeof raw === "string") {
          var iso = raw.slice(0, 10);
          if (parseISO(iso)) {
            b = { date: iso, localName: "Bridge day", name: "Bridge day", global: true, types: [], counties: [] };
          }
        } else {
          b = normalizeHoliday(raw);
        }
        if (b) {
          bridgeDays.push(b);
          if (!bridgeStart || b.date < bridgeStart) bridgeStart = b.date;
        }
      }
    }
    return {
      startDate: startDate,
      endDate: endDate,
      dayCount: dayCount,
      needBridgeDay: !!row.needBridgeDay || bridgeDays.length > 0,
      bridgeDays: bridgeDays,
      bridgeStart: bridgeStart
    };
  }

  function fetchLongWeekends(year, country) {
    return fetchJson(API_BASE + "/LongWeekend/" + encodeURIComponent(year) + "/" + encodeURIComponent(country)).then(function (data) {
      if (data === null) return [];
      if (!Array.isArray(data)) {
        throw makeError("bad_response", "The holiday service returned a response this app could not read.");
      }
      var out = [];
      for (var i = 0; i < data.length; i++) {
        var lw = normalizeLongWeekend(data[i]);
        if (lw) out.push(lw);
      }
      out.sort(function (a, b) { return a.startDate < b.startDate ? -1 : (a.startDate > b.startDate ? 1 : 0); });
      return out;
    });
  }

  /* --------------------------------------------------------------- cache */

  function readCache(key, maxStale) {
    try {
      var raw = root.localStorage.getItem(key);
      if (!raw) return null;
      var obj = JSON.parse(raw);
      if (!obj || typeof obj.savedAt !== "number" || !isFinite(obj.savedAt)) return null;
      var age = Date.now() - obj.savedAt;
      if (age > (maxStale || MAX_STALE) || age < -5 * 60 * 1000) return null;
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

  function countriesKey() { return "hp.countries.v1"; }
  function holidaysKey(country, year) { return "hp.hol.v1." + country + "." + year; }
  function longWeekendsKey(country, year) { return "hp.lw.v1." + country + "." + year; }

  /* --------------------------------------------------------------- prefs */

  function regionDefault() {
    var region = "";
    try {
      var m = /[-_]([A-Za-z]{2})$/.exec(root.navigator.language || "");
      if (m) region = m[1].toUpperCase();
    } catch (e) { /* ignore */ }
    return REGION_OK[region] ? region : "ZA";
  }

  function defaultPrefs() {
    return { country: regionDefault(), year: new Date().getFullYear() };
  }

  function readPrefs() {
    try {
      var raw = root.localStorage.getItem(PREF_KEY);
      if (!raw) return null;
      var obj = JSON.parse(raw);
      if (!obj || typeof obj !== "object") return null;
      var country = String(obj.country || "").toUpperCase();
      var year = Number(obj.year);
      var y = new Date().getFullYear();
      if (!/^[A-Z]{2}$/.test(country)) return null;
      if (!isFinite(year) || Math.floor(year) !== year || year < 1970 || year > y + 4) return null;
      return { country: country, year: year };
    } catch (e) {
      return null;
    }
  }

  function writePrefs(prefs) {
    try {
      root.localStorage.setItem(PREF_KEY, JSON.stringify({ country: prefs.country, year: prefs.year }));
    } catch (e) { /* storage full or blocked */ }
  }

  root.HP = {
    API_BASE: API_BASE,
    SERVICE: SERVICE,
    TTL_COUNTRIES: TTL_COUNTRIES,
    TTL_DATA: TTL_DATA,
    MAX_STALE: MAX_STALE,
    FALLBACK_COUNTRIES: FALLBACK_COUNTRIES,
    FALLBACK_CODES: FALLBACK_CODES,
    makeError: makeError,
    fetchJson: fetchJson,
    fetchCountries: fetchCountries,
    fetchHolidays: fetchHolidays,
    fetchLongWeekends: fetchLongWeekends,
    readCache: readCache,
    writeCache: writeCache,
    countriesKey: countriesKey,
    holidaysKey: holidaysKey,
    longWeekendsKey: longWeekendsKey,
    regionDefault: regionDefault,
    defaultPrefs: defaultPrefs,
    readPrefs: readPrefs,
    writePrefs: writePrefs,
    parseISO: parseISO,
    addDays: addDays,
    diffDays: diffDays,
    todayISO: todayISO,
    isWeekend: isWeekend,
    countdown: countdown,
    fmtFull: fmtFull,
    fmtDayMonth: fmtDayMonth,
    fmtDayMonthYear: fmtDayMonthYear,
    fmtWeekdayShort: fmtWeekdayShort,
    fmtWeekdayLong: fmtWeekdayLong,
    fmtMonth: fmtMonth,
    fmtRange: fmtRange,
    fmtClock: fmtClock
  };
})(window);
