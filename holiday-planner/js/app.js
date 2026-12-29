/* Holiday Planner - page logic.
 *
 * Picks a country and year, loads public holidays and long weekends from
 * window.HP (Nager.Date), and caches them in localStorage. A saved copy is
 * shown at once with its fetch time while a newer one loads; if the refresh
 * fails the saved copy stays with a note. No dependencies.
 */
(function () {
  "use strict";

  var HP = window.HP;

  function $(sel) { return document.querySelector(sel); }
  function $all(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  var toastTimer = null;
  function toast(msg) {
    var el = $("#toast");
    if (!el) return;
    if (!msg) {
      el.classList.remove("show");
      el.textContent = "";
      return;
    }
    el.textContent = msg;
    el.classList.add("show");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, 3600);
  }

  function clock(ts) { return HP.fmtClock(ts); }

  /* ---------------------------------------------------------------- state */

  var state = {
    prefs: { country: "ZA", year: new Date().getFullYear() },
    countries: [],
    data: null,      /* { key, country, year, holidays, longWeekends, savedAt, lwSavedAt, stale, refreshing, refreshFailed, lwError } */
    loading: false,
    error: null,     /* { message, offline } */
    nextYear: { key: null, holidays: null, loading: false, error: false }
  };

  var dataReq = 0;
  var nextReq = 0;
  var countriesReq = 0;
  var lastToday = HP.todayISO();

  function offeredYears() {
    var y = new Date().getFullYear();
    return [y - 1, y, y + 1, y + 2];
  }

  function countryName(code) {
    for (var i = 0; i < state.countries.length; i++) {
      if (state.countries[i].countryCode === code) return state.countries[i].name;
    }
    return code;
  }

  function dataKey(country, year) { return country + "." + year; }

  function savePrefs() { HP.writePrefs(state.prefs); }

  /* ------------------------------------------------------------- countries */

  function sortCountries(list) {
    return list.slice().sort(function (a, b) {
      return a.name.localeCompare(b.name, "en");
    });
  }

  function populateCountries() {
    var sel = $("#country-select");
    if (!sel) return;
    var list = state.countries.slice();
    var have = false;
    for (var i = 0; i < list.length; i++) {
      if (list[i].countryCode === state.prefs.country) { have = true; break; }
    }
    if (!have && /^[A-Z]{2}$/.test(state.prefs.country)) {
      list.push({ countryCode: state.prefs.country, name: state.prefs.country });
      list = sortCountries(list);
      state.countries = list;
    }
    var html = "";
    for (var j = 0; j < list.length; j++) {
      html += '<option value="' + esc(list[j].countryCode) + '">' + esc(list[j].name) + "</option>";
    }
    sel.innerHTML = html;
    sel.value = state.prefs.country;
    var eyebrow = document.querySelector(".eyebrow");
    if (eyebrow) eyebrow.textContent = list.length + " countries \u00b7 Public holidays & long weekends";
  }

  function loadCountries(opts) {
    opts = opts || {};
    var token = ++countriesReq;
    var cached = HP.readCache(HP.countriesKey());
    var list = null;
    var stale = true;
    if (cached && Array.isArray(cached.data) && cached.data.length >= 50) {
      list = cached.data;
      stale = (Date.now() - cached.savedAt) > HP.TTL_COUNTRIES;
      state.countries = sortCountries(list);
      populateCountries();
    }
    if (list && !stale && !opts.force) return Promise.resolve(true);

    return HP.fetchCountries().then(function (data) {
      if (token !== countriesReq) return false;
      HP.writeCache(HP.countriesKey(), { savedAt: Date.now(), data: data });
      state.countries = sortCountries(data);
      populateCountries();
      return true;
    }, function () {
      /* Keep a stale saved list or the small built-in fallback. */
      return false;
    });
  }

  /* ----------------------------------------------------------------- data */

  function holidaysFromCache(country, year) {
    var c = HP.readCache(HP.holidaysKey(country, year));
    if (!c || !Array.isArray(c.data)) return null;
    return c;
  }

  function longWeekendsFromCache(country, year) {
    var c = HP.readCache(HP.longWeekendsKey(country, year));
    if (!c || !Array.isArray(c.data)) return null;
    return c;
  }

  function isDataStale(d) {
    if (!d) return true;
    if (d.stale || d.refreshFailed || d.lwError) return true;
    var now = Date.now();
    if (now - d.savedAt > HP.TTL_DATA) return true;
    if (!d.lwSavedAt || now - d.lwSavedAt > HP.TTL_DATA) return true;
    return false;
  }

  function settled(promise) {
    return promise.then(
      function (data) { return { ok: true, data: data }; },
      function (err) { return { ok: false, err: err }; }
    );
  }

  function loadData(country, year, opts) {
    opts = opts || {};
    var token = ++dataReq;
    var key = dataKey(country, year);
    var hc = holidaysFromCache(country, year);
    var lc = longWeekendsFromCache(country, year);
    var cached = null;

    if (hc) {
      var age = Date.now() - hc.savedAt;
      var lwAge = lc ? (Date.now() - lc.savedAt) : Infinity;
      cached = {
        key: key,
        country: country,
        year: year,
        holidays: hc.data,
        longWeekends: lc ? lc.data : [],
        savedAt: hc.savedAt,
        lwSavedAt: lc ? lc.savedAt : 0,
        age: age,
        stale: age > HP.TTL_DATA || !lc || lwAge > HP.TTL_DATA,
        refreshing: false,
        refreshFailed: false,
        lwError: !lc
      };
    }

    state.data = cached;
    state.error = null;
    state.loading = false;
    state.nextYear = { key: null, holidays: null, loading: false, error: false };

    if (cached && !cached.stale && !opts.force) {
      renderAll();
      return Promise.resolve({ ok: true, kept: true, lwOk: true });
    }

    if (cached) cached.refreshing = true;
    else state.loading = true;
    renderAll();

    var ph = settled(HP.fetchHolidays(year, country));
    var pl = settled(HP.fetchLongWeekends(year, country));

    return Promise.all([ph, pl]).then(function (res) {
      if (token !== dataReq) return { ok: false, staleToken: true };
      var hOk = res[0].ok;
      var lOk = res[1].ok;
      var now = Date.now();
      var cur = state.data && state.data.key === key ? state.data : null;
      state.loading = false;

      if (hOk) {
        HP.writeCache(HP.holidaysKey(country, year), { savedAt: now, data: res[0].data });
      }
      if (lOk) {
        HP.writeCache(HP.longWeekendsKey(country, year), { savedAt: now, data: res[1].data });
      }

      if (hOk) {
        state.data = {
          key: key,
          country: country,
          year: year,
          holidays: res[0].data,
          longWeekends: lOk ? res[1].data : (cur ? cur.longWeekends : []),
          savedAt: now,
          lwSavedAt: lOk ? now : (cur ? cur.lwSavedAt : 0),
          age: 0,
          stale: false,
          refreshing: false,
          refreshFailed: !lOk,
          lwError: !lOk
        };
        state.error = null;
        renderAll();
        return { ok: true, kept: false, lwOk: lOk };
      }

      if (cur) {
        cur.refreshing = false;
        cur.refreshFailed = true;
        cur.stale = true;
        cur.age = Date.now() - cur.savedAt;
        if (lOk) {
          cur.longWeekends = res[1].data;
          cur.lwSavedAt = now;
          cur.lwError = false;
        } else if (!cur.lwSavedAt) {
          cur.lwError = true;
        }
        renderAll();
        return { ok: false, kept: true, lwOk: lOk };
      }

      state.data = null;
      state.error = {
        message: (res[0].err && res[0].err.message) || "Could not load the holidays.",
        offline: typeof navigator !== "undefined" && navigator.onLine === false
      };
      renderAll();
      return { ok: false, kept: false, lwOk: lOk };
    });
  }

  /* Next year's first holiday for the year-end banner (current year only). */
  function ensureNextYear(country, year) {
    var key = dataKey(country, year);
    if (state.nextYear && state.nextYear.key === key) return;

    var c = holidaysFromCache(country, year);
    var stale = !c || (Date.now() - c.savedAt) > HP.TTL_DATA;
    state.nextYear = {
      key: key,
      holidays: c ? c.data : null,
      loading: !!stale,
      error: false
    };
    if (!stale) return;

    var token = ++nextReq;
    HP.fetchHolidays(year, country).then(function (list) {
      if (token !== nextReq) return;
      if (!state.nextYear || state.nextYear.key !== key) return;
      HP.writeCache(HP.holidaysKey(country, year), { savedAt: Date.now(), data: list });
      state.nextYear = { key: key, holidays: list, loading: false, error: false };
      renderBanner();
    }, function () {
      if (token !== nextReq) return;
      if (!state.nextYear || state.nextYear.key !== key) return;
      state.nextYear.loading = false;
      state.nextYear.error = true;
      renderBanner();
    });
  }

  /* -------------------------------------------------------------- actions */

  function setCountry(code) {
    if (!/^[A-Z]{2}$/.test(code) || code === state.prefs.country) return;
    state.prefs.country = code;
    savePrefs();
    loadData(code, state.prefs.year);
  }

  function setYear(year) {
    if (offeredYears().indexOf(year) === -1) return;
    if (year === state.prefs.year) return;
    state.prefs.year = year;
    savePrefs();
    syncYearButtons();
    loadData(state.prefs.country, year);
  }

  function refreshAll(opts) {
    opts = opts || {};
    loadCountries();
    return loadData(state.prefs.country, state.prefs.year, { force: true }).then(function (res) {
      if (opts.silent) return;
      if (res.ok && res.lwOk !== false) {
        toast("Holidays refreshed.");
      } else if (res.ok) {
        toast("Holidays refreshed. Long weekends could not be updated.");
      } else if (res.kept) {
        if (typeof navigator !== "undefined" && navigator.onLine === false) toast("You are offline. Showing the saved copy.");
        else toast("Could not refresh. Showing the saved copy.");
      } else {
        toast("Could not refresh. Check your connection.");
      }
    });
  }

  function maybeAutoRefresh() {
    if (document.hidden) return;
    if (state.loading || (state.data && state.data.refreshing)) return;
    if (!state.data || state.error || isDataStale(state.data)) refreshAll({ silent: true });
  }

  /* ------------------------------------------------------------ rendering */

  function syncYearButtons() {
    var root = $("#year-seg");
    if (!root) return;
    var years = offeredYears();
    var html = "";
    for (var i = 0; i < years.length; i++) {
      var y = years[i];
      html += '<button type="button" class="seg-btn" data-year="' + y + '" aria-pressed="' +
        (y === state.prefs.year ? "true" : "false") + '">' + y + "</button>";
    }
    root.innerHTML = html;
  }

  function renderStale() {
    var root = $("#stale-root");
    var d = state.data;
    if (!d) { root.innerHTML = ""; return; }

    var msg = "";
    var showRefresh = !d.refreshing;
    var offline = typeof navigator !== "undefined" && navigator.onLine === false;

    if (d.refreshing) {
      msg = "Showing saved holidays from " + clock(d.savedAt) + ". Checking for a newer copy\u2026";
      showRefresh = false;
    } else if (d.refreshFailed && d.lwError && !d.stale) {
      msg = "Holidays are up to date, but long weekends could not be updated.";
    } else if (d.refreshFailed && offline) {
      msg = "You are offline. Saved " + clock(d.savedAt) + ". Holidays may have changed since.";
    } else if (d.refreshFailed) {
      msg = "Could not refresh. Saved " + clock(d.savedAt) + ". The holiday service may be unreachable.";
    } else if (d.stale && offline) {
      msg = "You are offline. Saved " + clock(d.savedAt) + ". Holidays may have changed since.";
    } else if (d.stale) {
      msg = "Showing saved holidays from " + clock(d.savedAt) + ".";
    } else {
      root.innerHTML = "";
      return;
    }

    root.innerHTML = '<div class="stale-banner" role="status"><span>' + esc(msg) + "</span>" +
      (showRefresh ? '<button class="btn btn-ghost btn-small" type="button" data-refresh>Refresh</button>' : "") +
      "</div>";
  }

  function renderRefreshState() {
    var btn = $("#refresh-btn");
    if (!btn) return;
    var busy = !!state.loading || !!(state.data && state.data.refreshing);
    btn.disabled = busy;
    btn.textContent = busy ? "Refreshing\u2026" : "Refresh";
  }

  function renderStatus() {
    var el = $("#data-status");
    if (!el) return;
    var d = state.data;
    if (!d) {
      el.textContent = state.loading ? "Loading holidays\u2026" : "";
      return;
    }
    var txt = countryName(d.country) + " " + d.year + ": " + d.holidays.length +
      (d.holidays.length === 1 ? " holiday" : " holidays") + " \u00b7 " +
      d.longWeekends.length + (d.longWeekends.length === 1 ? " long weekend" : " long weekends") +
      " \u00b7 fetched " + clock(d.savedAt);
    if (d.refreshing) txt += " \u00b7 checking for a newer copy\u2026";
    else if (d.stale) txt += " (saved copy)";
    else if (!d.lwError) txt += " \u00b7 cached on this device for 12 hours";
    if (d.lwError) txt += " \u00b7 long weekends unavailable";
    el.textContent = txt;
  }

  function renderBannerCard(h, kicker, metaExtra, today) {
    var c = HP.countdown(today, h.date);
    var pill;
    if (c.days === 0) {
      pill = '<span class="count-num word">Today</span><span class="count-label">public holiday</span>';
    } else if (c.days > 0) {
      pill = '<span class="count-num">' + c.days + '</span><span class="count-label">' +
        (c.days === 1 ? "day to go" : "days to go") + "</span>";
    } else {
      pill = '<span class="count-num">' + Math.abs(c.days) + '</span><span class="count-label">' +
        (c.days === -1 ? "day ago" : "days ago") + "</span>";
    }
    var en = "";
    if (h.name && h.name.toLowerCase() !== h.localName.toLowerCase()) {
      en = '<p class="next-en">' + esc(h.name) + "</p>";
    }
    var meta = HP.fmtFull(h.date) + " \u00b7 " + metaExtra;
    return '<div class="next-card" role="status">' +
      '<div class="next-main"><p class="next-kicker">' + esc(kicker) + "</p>" +
      '<p class="next-name">' + esc(h.localName) + "</p>" + en +
      '<p class="next-meta">' + esc(meta) + "</p></div>" +
      '<div class="count-pill" aria-label="' + esc(c.text) + '">' + pill + "</div></div>";
  }

  function renderBanner() {
    var root = $("#banner-root");
    var d = state.data;
    if (!d) { root.innerHTML = ""; return; }

    var today = HP.todayISO();
    var nowYear = new Date().getFullYear();
    var country = countryName(d.country);
    var hols = d.holidays || [];

    if (d.year < nowYear) {
      root.innerHTML = "";
      return;
    }

    if (d.year > nowYear) {
      if (!hols.length) {
        root.innerHTML = '<div class="next-card past"><div class="next-main"><p class="next-kicker">' +
          esc(String(d.year)) + '</p><p class="next-name">No public holidays listed yet</p>' +
          '<p class="next-meta">Nager.Date has no published entries for ' + esc(country) + " in " +
          esc(String(d.year)) + ". Try another year or refresh later.</p></div></div>";
        return;
      }
      root.innerHTML = renderBannerCard(hols[0], "First public holiday of " + d.year,
        country + " \u00b7 first of " + d.year, today);
      return;
    }

    var next = null;
    for (var i = 0; i < hols.length; i++) {
      if (hols[i].date >= today) { next = hols[i]; break; }
    }
    if (next) {
      root.innerHTML = renderBannerCard(next, "Next public holiday", country, today);
      return;
    }

    var ny = d.year + 1;
    ensureNextYear(d.country, ny);
    var s = state.nextYear;

    if (s && s.key === dataKey(d.country, ny)) {
      if (s.holidays && s.holidays.length) {
        root.innerHTML = renderBannerCard(s.holidays[0], "Next public holiday",
          country + " \u00b7 first of " + ny, today);
        return;
      }
      if (!s.loading && s.error) {
        root.innerHTML = '<div class="next-card past"><div class="next-main"><p class="next-kicker">Next public holiday</p>' +
          '<p class="next-name">Nothing listed for ' + esc(String(ny)) + " yet</p>" +
          '<p class="next-meta">No more public holidays in ' + esc(String(d.year)) + ", and the " +
          esc(String(ny)) + " list could not be loaded. Check the " + esc(String(ny)) +
          " year selector later or refresh.</p></div></div>";
        return;
      }
    }

    root.innerHTML = '<div class="next-card"><div class="next-main"><p class="next-kicker">Next public holiday</p>' +
      '<p class="next-name">Looking into ' + esc(String(ny)) + "\u2026</p>" +
      '<p class="next-meta">No more public holidays left in ' + esc(String(d.year)) +
      ". Checking the first one of " + esc(String(ny)) + ".</p></div></div>";
  }

  function renderStats() {
    var card = $("#stats-card");
    var d = state.data;
    if (!d) { card.hidden = true; return; }
    card.hidden = false;

    var hols = d.holidays || [];
    var lws = d.longWeekends || [];
    var weekend = 0;
    var i;
    for (i = 0; i < hols.length; i++) {
      if (HP.isWeekend(hols[i].date)) weekend++;
    }

    var noLeave = 0, withBridge = 0, longest = null;
    for (i = 0; i < lws.length; i++) {
      var lw = lws[i];
      var need = !!lw.needBridgeDay || (lw.bridgeDays && lw.bridgeDays.length > 0);
      if (need) withBridge++; else noLeave++;
      if (!longest || lw.dayCount > longest.dayCount ||
          (lw.dayCount === longest.dayCount && lw.startDate < longest.startDate)) {
        longest = lw;
      }
    }

    var items = [];
    items.push({
      label: "Public holidays",
      value: String(hols.length),
      sub: hols.length ? "Listed for " + countryName(d.country) + " in " + d.year
        : "None listed for " + d.country + " in " + d.year,
      accent: true
    });

    if (d.lwError && !lws.length) {
      items.push({ label: "Long weekends", value: "\u2014", sub: "Long weekends unavailable right now" });
    } else {
      var lwSub;
      if (!lws.length) lwSub = "No 3-day breaks listed";
      else {
        lwSub = noLeave + (noLeave === 1 ? " needs" : " need") + " no leave";
        if (withBridge) lwSub += ", " + withBridge + (withBridge === 1 ? " needs" : " need") + " a bridge day";
      }
      items.push({ label: "Long weekends", value: String(lws.length), sub: lwSub });
    }

    if (longest) {
      items.push({
        label: "Longest break",
        value: longest.dayCount + (longest.dayCount === 1 ? " day" : " days"),
        sub: HP.fmtRange(longest.startDate, longest.endDate)
      });
    } else {
      items.push({
        label: "Longest break",
        value: "\u2014",
        sub: (d.lwError && !lws.length) ? "Long weekends unavailable" : "No break of 3 days or more"
      });
    }

    items.push({
      label: "Weekend holidays",
      value: String(weekend),
      sub: hols.length
        ? (weekend === 1 ? "1 of " + hols.length + " falls on a weekend" : weekend + " of " + hols.length + " fall on a weekend")
        : "No holidays listed"
    });

    var html = "";
    for (i = 0; i < items.length; i++) {
      var it = items[i];
      html += '<div class="stat' + (it.accent ? " accent" : "") + '"><span class="stat-label">' + esc(it.label) +
        '</span><span class="stat-value">' + esc(it.value) + '</span><span class="stat-sub">' + esc(it.sub || "") + "</span></div>";
    }
    $("#stats").innerHTML = html;
  }

  function holidayNamesIn(d, lw) {
    var names = [];
    var seen = {};
    for (var i = 0; i < d.holidays.length; i++) {
      var h = d.holidays[i];
      if (h.date >= lw.startDate && h.date <= lw.endDate) {
        var key = String(h.localName || h.name).toLowerCase();
        if (!seen[key]) {
          seen[key] = true;
          names.push(h.localName || h.name);
        }
      }
    }
    return names;
  }

  function renderLongWeekends() {
    var card = $("#lw-card");
    var root = $("#lw-body");
    var d = state.data;
    if (!d) { card.hidden = true; return; }
    card.hidden = false;

    $("#lw-title").textContent = "Long weekends in " + d.year;
    var lws = d.longWeekends || [];

    if (d.lwError && !lws.length) {
      root.innerHTML = '<p class="lw-empty">Long weekends for ' + esc(countryName(d.country)) +
        " in " + d.year + " could not be loaded. Use Refresh to try again.</p>";
      return;
    }
    if (!lws.length) {
      root.innerHTML = '<p class="lw-empty">No long weekends of three days or more are listed for ' +
        esc(countryName(d.country)) + " in " + d.year + ".</p>";
      return;
    }

    var today = HP.todayISO();
    var markedNext = false;
    var html = '<div class="lw-grid">';
    for (var i = 0; i < lws.length; i++) {
      var lw = lws[i];
      var passed = lw.endDate < today;
      var cls = "lw-item";
      if (passed) cls += " passed";
      else if (!markedNext) { cls += " next"; markedNext = true; }

      var names = holidayNamesIn(d, lw);
      var holLine = names.length ? names.join(" \u00b7 ") : "Weekend break";

      var need = !!lw.needBridgeDay || (lw.bridgeDays && lw.bridgeDays.length > 0);
      var note, noteCls;
      if (need) {
        var parts = [];
        for (var b = 0; b < (lw.bridgeDays || []).length; b++) {
          var bd = lw.bridgeDays[b];
          parts.push(HP.fmtWeekdayShort(bd.date) + " " + HP.fmtDayMonth(bd.date));
        }
        noteCls = "lw-note leave";
        if (parts.length) {
          note = "Needs " + parts.length + (parts.length === 1 ? " day" : " days") + " leave: " + parts.join(", ");
        } else {
          note = "Needs a bridge day (leave)";
        }
      } else {
        noteCls = "lw-note";
        note = "No leave needed";
      }

      html += '<div class="' + cls + '">' +
        '<div class="lw-top"><span class="lw-range">' + esc(HP.fmtRange(lw.startDate, lw.endDate)) + "</span>" +
        '<span class="lw-days">' + lw.dayCount + (lw.dayCount === 1 ? " day" : " days") + "</span></div>" +
        '<p class="lw-holiday">' + esc(holLine) + "</p>" +
        '<p class="' + noteCls + '">' + esc(note) + "</p></div>";
    }
    html += "</div>";
    root.innerHTML = html;
  }

  function holidayHtml(h, today) {
    var c = HP.countdown(today, h.date);
    var cls = "hol";
    if (h.date === today) cls += " today";
    else if (h.date < today) cls += " passed";
    else cls += " upcoming";

    var chips = "";
    for (var i = 0; i < (h.types || []).length; i++) {
      chips += '<span class="chip chip-type">' + esc(h.types[i]) + "</span>";
    }
    if (h.global) {
      chips += '<span class="chip">Global</span>';
    } else {
      chips += '<span class="chip chip-regional">Regional / local</span>';
    }
    if (h.counties && h.counties.length) {
      var shown = h.counties.slice(0, 6);
      var label = shown.join(", ");
      if (h.counties.length > shown.length) label += " +" + (h.counties.length - shown.length) + " more";
      chips += '<span class="chip chip-area" title="' + esc(h.counties.join(", ")) + '">' + esc(label) + "</span>";
    }

    var en = "";
    if (h.name && h.name.toLowerCase() !== h.localName.toLowerCase()) {
      en = '<div class="hol-en">' + esc(h.name) + "</div>";
    }

    var day = String(Number(h.date.slice(8, 10)));
    return '<div class="' + cls + '">' +
      '<div class="date-block"><span class="date-day">' + esc(day) + '</span><span class="date-wd">' +
      esc(HP.fmtWeekdayShort(h.date)) + "</span></div>" +
      '<div class="hol-body"><div class="hol-name">' + esc(h.localName || h.name) + "</div>" + en +
      '<div class="chips">' + chips + "</div></div>" +
      '<div class="hol-side"><span class="hol-when" title="' + esc(c.text) + '">' + esc(c.short) + "</span>" +
      '<span class="hol-day">' + esc(HP.fmtWeekdayLong(h.date)) + "</span></div></div>";
  }

  function renderHolidays() {
    var card = $("#list-card");
    var root = $("#holiday-list");
    var d = state.data;
    if (!d) { card.hidden = true; return; }
    card.hidden = false;

    $("#list-title").textContent = "Public holidays in " + d.year;
    var hols = d.holidays || [];
    if (!hols.length) {
      root.innerHTML = '<p class="lw-empty">No public holidays are listed for ' +
        esc(countryName(d.country)) + " in " + d.year + " yet. Nager.Date may not have published this year.</p>";
      $("#list-sub").textContent = "Grouped by month";
      return;
    }
    $("#list-sub").textContent = hols.length + (hols.length === 1 ? " day" : " days") +
      " \u00b7 grouped by month \u00b7 dates as listed by the source";

    var today = HP.todayISO();
    var counts = {};
    var i;
    for (i = 0; i < hols.length; i++) {
      var k = hols[i].date.slice(0, 7);
      counts[k] = (counts[k] || 0) + 1;
    }

    var html = "";
    var currentYm = null;
    for (i = 0; i < hols.length; i++) {
      var h = hols[i];
      var ym = h.date.slice(0, 7);
      if (ym !== currentYm) {
        if (currentYm !== null) html += "</div>";
        currentYm = ym;
        var n = counts[ym];
        html += '<div class="month"><div class="month-head"><span class="month-name">' + esc(HP.fmtMonth(ym)) +
          '</span><span class="month-count">' + n + (n === 1 ? " holiday" : " holidays") + "</span></div>";
      }
      html += holidayHtml(h, today);
    }
    if (currentYm !== null) html += "</div>";
    root.innerHTML = html;
  }

  function renderMainState() {
    var root = $("#main-state");
    if (state.data) { root.innerHTML = ""; return; }
    if (state.error) {
      var offline = state.error.offline || (typeof navigator !== "undefined" && navigator.onLine === false);
      root.innerHTML = offline
        ? '<div class="state"><h2>You are offline</h2><p>Holidays need a connection the first time you open a country and year. Once loaded, the saved copy opens here offline.</p><button class="btn" type="button" data-retry>Try again</button></div>'
        : '<div class="state"><h2>Could not load the holidays</h2><p>' + esc(state.error.message) + '</p><button class="btn" type="button" data-retry>Try again</button></div>';
      return;
    }
    root.innerHTML = '<div class="skel tall" aria-label="Loading holidays"></div><div class="skel" aria-hidden="true"></div>';
  }

  function renderAll() {
    renderStale();
    renderRefreshState();
    renderStatus();

    if (!state.data) {
      $("#banner-root").innerHTML = "";
      $("#stats-card").hidden = true;
      $("#lw-card").hidden = true;
      $("#list-card").hidden = true;
      renderMainState();
      return;
    }

    $("#main-state").innerHTML = "";
    renderBanner();
    renderStats();
    renderLongWeekends();
    renderHolidays();
  }

  /* ------------------------------------------------------------- routing */

  function route() {
    var hash = location.hash;
    if (hash !== "#/" && hash !== "#/about") {
      if (hash) {
        try { history.replaceState(null, "", "#/"); } catch (e) { location.hash = "#/"; }
      }
      hash = "#/";
    }
    var about = hash === "#/about";
    $("#view-home").hidden = about;
    $("#view-about").hidden = !about;
    document.title = about
      ? "How Holiday Planner works"
      : "Holiday Planner \u2014 public holidays and long weekends";
    window.scrollTo(0, 0);
  }

  /* --------------------------------------------------------------- events */

  function bind() {
    $("#country-select").addEventListener("change", function () {
      setCountry(this.value);
    });

    $("#year-seg").addEventListener("click", function (ev) {
      var btn = ev.target.closest ? ev.target.closest("[data-year]") : null;
      if (!btn) return;
      setYear(Number(btn.getAttribute("data-year")));
    });

    $("#refresh-btn").addEventListener("click", function () { refreshAll(); });

    document.addEventListener("click", function (ev) {
      var t = ev.target;
      if (!t || !t.closest) return;
      if (t.closest("[data-retry]")) { refreshAll(); return; }
      if (t.closest("[data-refresh]")) { refreshAll(); return; }
    });

    window.addEventListener("hashchange", route);
    window.addEventListener("online", maybeAutoRefresh);
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) return;
      var t = HP.todayISO();
      if (t !== lastToday) {
        lastToday = t;
        if (state.data) renderAll();
      }
      maybeAutoRefresh();
    });
  }

  function registerWorker() {
    if (!("serviceWorker" in navigator)) return;
    var ok = location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1";
    if (!ok) return;
    try {
      navigator.serviceWorker.register("sw.js").catch(function () { /* offline shell is optional */ });
    } catch (e) { /* ignore */ }
  }

  /* ----------------------------------------------------------------- boot */

  function boot() {
    var offered = offeredYears();
    state.prefs = HP.readPrefs() || HP.defaultPrefs();
    if (offered.indexOf(state.prefs.year) === -1) state.prefs.year = new Date().getFullYear();
    state.countries = sortCountries(HP.FALLBACK_COUNTRIES);

    loadCountries();
    syncYearButtons();
    populateCountries();
    savePrefs();

    bind();
    route();
    registerWorker();

    loadData(state.prefs.country, state.prefs.year);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
