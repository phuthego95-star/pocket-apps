/* Rate Lens - page logic.
 *
 * State lives in memory, refreshed from localStorage caches on load. Rates for
 * the current base are cached for 30 minutes, a pair's 30-day history for 6
 * hours; a saved copy is shown immediately while a fresh copy loads, and is
 * kept with a note if the refresh fails.
 */
(function () {
  "use strict";

  var RL = window.RL;
  var CURRENCIES = RL.CURRENCIES;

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

  function clock(ts) { return RL.fmtClock(ts); }

  /* ---------------------------------------------------------------- state */

  var state = {
    prefs: { from: "USD", to: "ZAR", amount: 100 },
    amount: 100,                  /* number or null when empty / invalid */
    amountError: null,
    rates: null,                  /* { base, data, savedAt, age, stale, refreshing, refreshFailed } */
    ratesLoading: false,
    ratesError: null,             /* { message, offline } */
    hist: null,                   /* { key, base, quote, points, savedAt, age, stale, error } */
    histLoading: false,
    histError: null               /* { key, message } */
  };

  var rateReq = 0;
  var histReq = 0;

  function pairKey() { return RL.historyKey(state.prefs.from, state.prefs.to); }

  function savePrefs() {
    RL.writePrefs({ from: state.prefs.from, to: state.prefs.to, amount: state.amountError ? null : state.amount });
  }

  /* -------------------------------------------------------------- selects */

  function initSelects() {
    var from = $("#from-select");
    var to = $("#to-select");
    var html = "";
    for (var i = 0; i < CURRENCIES.length; i++) {
      var c = CURRENCIES[i];
      html += '<option value="' + c.code + '">' + esc(c.code + " \u2014 " + c.name) + "</option>";
    }
    from.innerHTML = html;
    to.innerHTML = html;
    syncSelects();
  }

  function syncSelects() {
    $("#from-select").value = state.prefs.from;
    $("#to-select").value = state.prefs.to;
  }

  /* ---------------------------------------------------------------- rates */

  function ratesFromCache(base) {
    var key = RL.latestKey(base);
    var cached = RL.readCache(key);
    if (!cached || !cached.data) return null;
    var d = cached.data;
    if (d.base !== base || typeof d.date !== "string" || !d.rates || typeof d.rates !== "object") return null;
    if (!isFinite(Number(d.rates[base]))) return null;
    var age = Date.now() - cached.savedAt;
    return {
      base: base,
      data: { base: base, date: d.date, rates: d.rates },
      savedAt: cached.savedAt,
      age: age,
      stale: age > RL.TTL_RATES,
      refreshing: false,
      refreshFailed: false
    };
  }

  function loadRates(base, opts) {
    opts = opts || {};
    var token = ++rateReq;
    var cached = ratesFromCache(base);
    state.rates = cached;
    state.ratesError = null;
    state.ratesLoading = false;

    if (cached && !cached.stale && !opts.force) {
      renderRates();
      return Promise.resolve({ ok: true, kept: true });
    }

    if (cached) {
      cached.refreshing = true;
      renderRates();
    } else {
      state.ratesLoading = true;
      renderRates();
    }

    return RL.fetchLatest(base).then(function (data) {
      if (token !== rateReq) return { ok: false, staleToken: true };
      var savedAt = Date.now();
      RL.writeCache(RL.latestKey(base), { savedAt: savedAt, data: data });
      state.ratesLoading = false;
      state.rates = {
        base: base,
        data: data,
        savedAt: savedAt,
        age: 0,
        stale: false,
        refreshing: false,
        refreshFailed: false
      };
      state.ratesError = null;
      renderRates();
      return { ok: true, kept: false };
    }, function (err) {
      if (token !== rateReq) return { ok: false, staleToken: true };
      state.ratesLoading = false;
      if (state.rates && state.rates.base === base) {
        state.rates.refreshing = false;
        state.rates.refreshFailed = true;
        state.rates.stale = true;
        state.rates.age = Date.now() - state.rates.savedAt;
        renderRates();
        return { ok: false, kept: true };
      }
      state.rates = null;
      state.ratesError = {
        message: (err && err.message) || "Could not load the rates.",
        offline: typeof navigator !== "undefined" && navigator.onLine === false
      };
      renderRates();
      return { ok: false, kept: false };
    });
  }

  /* -------------------------------------------------------------- history */

  function historyFromCache(base, quote, key) {
    var cached = RL.readCache(key);
    if (!cached || !cached.data) return null;
    var d = cached.data;
    if (d.base !== base || d.quote !== quote || !Array.isArray(d.points) || d.points.length < 2) return null;
    var age = Date.now() - cached.savedAt;
    return {
      key: key,
      base: base,
      quote: quote,
      points: d.points,
      savedAt: cached.savedAt,
      age: age,
      stale: age > RL.TTL_HIST,
      error: null
    };
  }

  function loadHistory(base, quote, opts) {
    opts = opts || {};
    var token = ++histReq;
    var key = RL.historyKey(base, quote);
    var cached = historyFromCache(base, quote, key);
    state.hist = cached;
    state.histLoading = false;
    if (state.histError && state.histError.key === key) state.histError = null;

    if (cached && !cached.stale && !opts.force) {
      renderStats();
      renderTrend();
      return Promise.resolve({ ok: true, kept: true });
    }

    if (!cached) {
      state.histLoading = true;
    } else {
      cached.refreshing = true;
    }
    renderStats();
    renderTrend();

    return RL.fetchHistory(base, quote).then(function (data) {
      if (token !== histReq) return { ok: false, staleToken: true };
      var savedAt = Date.now();
      RL.writeCache(key, { savedAt: savedAt, data: data });
      state.histLoading = false;
      state.hist = {
        key: key,
        base: base,
        quote: quote,
        points: data.points,
        savedAt: savedAt,
        age: 0,
        stale: false,
        error: null
      };
      renderStats();
      renderTrend();
      return { ok: true, kept: false };
    }, function (err) {
      if (token !== histReq) return { ok: false, staleToken: true };
      state.histLoading = false;
      var msg = (err && err.message) || "Could not load the 30-day history.";
      if (state.hist && state.hist.key === key) {
        state.hist.error = msg;
        state.hist.stale = true;
        state.hist.age = Date.now() - state.hist.savedAt;
        renderStats();
        renderTrend();
        return { ok: false, kept: true };
      }
      state.hist = null;
      state.histError = { key: key, message: msg };
      renderStats();
      renderTrend();
      return { ok: false, kept: false };
    });
  }

  /* ------------------------------------------------------------- actions */

  function setPair(from, to) {
    if (!RL.NAMES[from] || !RL.NAMES[to] || from === to) return;
    if (from === state.prefs.from && to === state.prefs.to) return;
    var baseChanged = from !== state.prefs.from;
    state.prefs.from = from;
    state.prefs.to = to;
    savePrefs();
    syncSelects();
    if (baseChanged) loadRates(from);
    loadHistory(from, to);
    renderRates();
  }

  function refreshAll(opts) {
    opts = opts || {};
    var p1 = loadRates(state.prefs.from, { force: true });
    var p2 = loadHistory(state.prefs.from, state.prefs.to, { force: true });
    return Promise.all([p1, p2]).then(function (res) {
      if (opts.silent) return;
      var anyOk = res[0].ok || res[1].ok;
      var anyKept = res[0].kept || res[1].kept;
      if (anyOk) {
        toast(res[1].ok ? "Rates refreshed." : "Rates refreshed. The 30-day history could not be updated.");
      } else if (anyKept) {
        toast("Could not refresh. Showing the saved copy.");
      } else {
        toast("Could not refresh. Check your connection.");
      }
    });
  }

  function maybeAutoRefresh() {
    if (document.hidden) return;
    var needRates = !state.rates || state.rates.stale || state.rates.refreshFailed;
    var needHist = state.histError || !state.hist || state.hist.stale || state.hist.error;
    if (needRates || needHist) refreshAll({ silent: true });
  }

  /* ------------------------------------------------------------- rendering */

  function rateValue() {
    var r = state.rates;
    if (!r || !r.data || !r.data.rates) return null;
    var v = Number(r.data.rates[state.prefs.to]);
    return isFinite(v) && v > 0 ? v : null;
  }

  function renderStale() {
    var root = $("#stale-root");
    var r = state.rates;
    if (!r || !r.stale) {
      root.innerHTML = "";
      return;
    }
    var msg;
    var showRefresh = !r.refreshing;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      msg = "You are offline. Saved " + clock(r.savedAt) + ". Rates may have moved since.";
    } else if (r.refreshFailed) {
      msg = "Could not refresh. Saved " + clock(r.savedAt) + ". The rate service may be unreachable.";
    } else if (r.refreshing) {
      msg = "Showing saved rates from " + clock(r.savedAt) + ". Checking for newer rates\u2026";
      showRefresh = false;
    } else {
      msg = "Showing saved rates from " + clock(r.savedAt) + ".";
    }
    root.innerHTML = '<div class="stale-banner" role="status"><span>' + esc(msg) + "</span>" +
      (showRefresh ? '<button class="btn btn-ghost btn-small" type="button" data-refresh>Refresh</button>' : "") +
      "</div>";
  }

  function renderRefreshButtons() {
    var busy = !!(state.rates && state.rates.refreshing) || state.ratesLoading;
    var btn = $("#refresh-btn");
    if (btn) {
      btn.disabled = busy;
      btn.textContent = busy ? "Refreshing\u2026" : "Refresh";
    }
  }

  function renderStatus() {
    var el = $("#rate-status");
    var r = state.rates;
    if (!el || !r) return;
    var txt = "ECB rate dated " + RL.fmtDate(r.data.date) + " \u00b7 fetched " + clock(r.savedAt) +
      " \u00b7 cached on this device for 30 minutes";
    if (r.stale) txt += " (saved copy)";
    el.textContent = txt;
  }

  function renderResult() {
    var block = $("#result-block");
    var stateEl = $("#result-state");
    var r = state.rates;

    if (!r) {
      block.hidden = true;
      if (state.ratesError) {
        var offline = state.ratesError.offline || (typeof navigator !== "undefined" && navigator.onLine === false);
        stateEl.hidden = false;
        stateEl.innerHTML = offline
          ? '<div class="state"><h2>You are offline</h2><p>The rates need a connection. Once you have loaded them, the last saved rates open here even offline.</p><button class="btn" type="button" data-retry>Try again</button></div>'
          : '<div class="state"><h2>Could not load the rates</h2><p>' + esc(state.ratesError.message) + '</p><button class="btn" type="button" data-retry>Try again</button></div>';
      } else {
        stateEl.hidden = false;
        stateEl.innerHTML = '<div class="skel" aria-label="Loading rates"></div>';
      }
      return;
    }

    stateEl.hidden = true;
    stateEl.innerHTML = "";
    block.hidden = false;

    var from = state.prefs.from;
    var to = state.prefs.to;
    var rate = rateValue();
    var main = $("#result-main");
    var line = $("#result-rate");

    if (rate === null) {
      main.innerHTML = '<span class="muted">' + esc(from + " \u2192 " + to) + "</span>";
      line.textContent = "";
    } else if (state.amount === null || state.amountError) {
      main.innerHTML = '<span class="muted">' + esc(from + " \u2192 " + to) + "</span>";
      line.innerHTML = "1 " + esc(from) + " = <b>" + esc(RL.fmtRate(rate) + " " + to) + "</b> \u00b7 1 " + esc(to) + " = <b>" +
        esc(RL.fmtRate(1 / rate) + " " + from) + "</b>";
    } else {
      var converted = state.amount * rate;
      main.innerHTML = esc(RL.fmtTypedAmount(state.amount) + " " + from) + ' = <span class="res-to">' +
        esc(RL.fmtConverted(converted) + " " + to) + "</span>";
      line.innerHTML = "1 " + esc(from) + " = <b>" + esc(RL.fmtRate(rate) + " " + to) + "</b> \u00b7 1 " + esc(to) + " = <b>" +
        esc(RL.fmtRate(1 / rate) + " " + from) + "</b>";
    }

    /* Quick-amount chips */
    var pressedVal = (state.amount !== null && !state.amountError) ? String(state.amount) : "";
    $all(".quick-row [data-quick]").forEach(function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-quick") === pressedVal ? "true" : "false");
    });
  }

  function renderStats() {
    var card = $("#stats-card");
    var r = state.rates;
    if (!r) {
      card.hidden = true;
      return;
    }
    card.hidden = false;
    var from = state.prefs.from;
    var to = state.prefs.to;
    var key = pairKey();
    var hist = state.hist && state.hist.key === key ? state.hist : null;
    var st = hist ? RL.trendStats(hist.points, RL.HIST_DAYS) : null;

    var items = [];

    if (st) {
      var cls = st.changePct > 0.00005 ? "up" : (st.changePct < -0.00005 ? "down" : "flat");
      var sub = st.changePct > 0.00005 ? "1 " + from + " buys more " + to
        : (st.changePct < -0.00005 ? "1 " + from + " buys less " + to : "little changed");
      items.push({ label: "30-day change", value: RL.fmtSignedPct(st.changePct), sub: sub + " than " + RL.fmtDayMonth(st.firstDate), cls: cls });
      items.push({ label: "30-day high", value: RL.fmtRate(st.high), sub: "1 " + from + " in " + to + " \u00b7 " + RL.fmtDayMonth(st.highDate) });
      items.push({ label: "30-day low", value: RL.fmtRate(st.low), sub: "1 " + from + " in " + to + " \u00b7 " + RL.fmtDayMonth(st.lowDate) });
    } else {
      var pending = state.histLoading || (state.histError && state.histError.key !== key);
      var reason = pending ? "loading history\u2026" : "history unavailable";
      items.push({ label: "30-day change", value: "\u2014", sub: reason, cls: "flat" });
      items.push({ label: "30-day high", value: "\u2014", sub: reason });
      items.push({ label: "30-day low", value: "\u2014", sub: reason });
    }
    items.push({ label: "ECB rate date", value: RL.fmtDate(r.data.date), sub: "Published around 16:00 CET on business days" });

    var html = "";
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      html += '<div class="stat' + (it.cls ? " " + it.cls : "") + '"><span class="stat-label">' + esc(it.label) +
        '</span><span class="stat-value">' + esc(it.value) + '</span><span class="stat-sub">' + esc(it.sub || "") + "</span></div>";
    }
    $("#stats").innerHTML = html;
  }

  function drawSparkline(st) {
    var svg = $("#trend-svg");
    var wrap = $("#spark-wrap");
    if (!svg || !wrap || !st) return;
    var pts = st.window;
    if (!pts || pts.length < 2) return;

    var W = Math.max(280, Math.round(wrap.clientWidth || svg.clientWidth || 600));
    var H = W < 540 ? 172 : 190;
    var padL = 10, padR = 12, padT = 24, padB = 26;
    var innerW = W - padL - padR;
    var innerH = H - padT - padB;

    var min = st.low;
    var max = st.high;
    var span = max - min;
    if (span <= 0) span = Math.abs(max) * 0.02 || 1;
    var lo = min - span * 0.16;
    var hi = max + span * 0.16;

    function X(i) { return padL + (innerW * i) / (pts.length - 1); }
    function Y(v) { return padT + innerH * (1 - (v - lo) / (hi - lo)); }

    var line = "";
    var i;
    for (i = 0; i < pts.length; i++) {
      line += (i === 0 ? "M" : "L") + X(i).toFixed(1) + " " + Y(pts[i][1]).toFixed(1) + " ";
    }
    var baseY = (padT + innerH).toFixed(1);
    var area = line + "L" + X(pts.length - 1).toFixed(1) + " " + baseY + " L" + X(0).toFixed(1) + " " + baseY + " Z";

    var yHigh = Y(st.high);
    var yLow = Y(st.low);
    var parts = [];
    parts.push('<line class="sp-grid" x1="' + padL + '" y1="' + yHigh.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + yHigh.toFixed(1) + '" stroke-dasharray="2 4"/>');
    parts.push('<line class="sp-grid" x1="' + padL + '" y1="' + yLow.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + yLow.toFixed(1) + '" stroke-dasharray="2 4"/>');
    parts.push('<path class="sp-area" d="' + area + '"/>');
    parts.push('<path class="sp-line" d="' + line.trim() + '"/>');
    parts.push('<circle class="sp-dot" cx="' + X(pts.length - 1).toFixed(1) + '" cy="' + Y(pts[pts.length - 1][1]).toFixed(1) + '" r="4"/>');
    /* High and low labels, kept clear of each other when the range is tiny */
    var highY = Math.max(12, yHigh - 6);
    var lowY = Math.min(H - 10, yLow + 15);
    if (max - min > 0) {
      parts.push('<text class="sp-value" x="' + padL + '" y="' + highY.toFixed(1) + '">high ' + esc(RL.fmtRate(st.high)) + "</text>");
      parts.push('<text class="sp-value" x="' + padL + '" y="' + lowY.toFixed(1) + '">low ' + esc(RL.fmtRate(st.low)) + "</text>");
    }
    parts.push('<text class="sp-label" x="' + padL + '" y="' + (H - 6) + '" text-anchor="start">' + esc(RL.fmtDayMonth(pts[0][0])) + "</text>");
    parts.push('<text class="sp-label" x="' + (W - padR) + '" y="' + (H - 6) + '" text-anchor="end">' + esc(RL.fmtDayMonth(pts[pts.length - 1][0])) + "</text>");

    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    svg.setAttribute("width", W);
    svg.setAttribute("height", H);
    svg.innerHTML = parts.join("");
  }

  function renderTrend() {
    var card = $("#trend-card");
    var r = state.rates;
    if (!r) {
      card.hidden = true;
      return;
    }
    card.hidden = false;

    var from = state.prefs.from;
    var to = state.prefs.to;
    var key = pairKey();
    var hist = state.hist && state.hist.key === key ? state.hist : null;
    var st = hist ? RL.trendStats(hist.points, RL.HIST_DAYS) : null;

    $("#trend-title").textContent = from + " \u2192 " + to + ", last 30 days";
    $("#trend-sub").textContent = "ECB reference rate, one point per business day";

    var wrap = $("#spark-wrap");
    var desc = $("#trend-desc");
    var trendState = $("#trend-state");
    var retry = $("#hist-retry-btn");

    if (st) {
      wrap.hidden = false;
      trendState.hidden = true;
      trendState.innerHTML = "";
      retry.hidden = true;
      var pctAbs = (Math.abs(st.changePct) * 100).toFixed(2) + "%";
      var move;
      if (st.changePct > 0.00005) move = "rose " + pctAbs;
      else if (st.changePct < -0.00005) move = "fell " + pctAbs;
      else move = "held steady";
      var foot = "1 " + from + " " + move + " against " + to +
        " over 30 days: " + RL.fmtRate(st.first) + " on " + RL.fmtDayMonth(st.firstDate) + " to " + RL.fmtRate(st.last) +
        " on " + RL.fmtDayMonth(st.lastDate) + ", across " + st.count + " ECB observations.";
      if (hist.error) foot += " Could not refresh, so this is the saved copy from " + clock(hist.savedAt) + ".";
      else if (hist.stale) foot += " Checking for a newer copy\u2026";
      desc.textContent = foot;
      desc.hidden = false;
      drawSparkline(st);
    } else if (state.histLoading) {
      wrap.hidden = true;
      retry.hidden = true;
      desc.hidden = true;
      trendState.hidden = false;
      trendState.innerHTML = '<div class="skel" aria-label="Loading 30-day history"></div>';
    } else {
      wrap.hidden = true;
      desc.hidden = true;
      retry.hidden = true;
      trendState.hidden = false;
      var msg = state.histError && state.histError.key === key ? state.histError.message : "Could not load the 30-day history for this pair.";
      trendState.innerHTML = "<p>" + esc(msg) + "</p>" +
        '<button class="btn btn-ghost btn-small" type="button" data-hist-retry>Try again</button>';
    }
  }

  function renderBoard() {
    var card = $("#board-card");
    var r = state.rates;
    if (!r) {
      card.hidden = true;
      return;
    }
    card.hidden = false;
    var base = state.prefs.from;
    var to = state.prefs.to;
    $("#board-title").textContent = "1 " + base + " in other currencies";
    var html = "";
    for (var i = 0; i < CURRENCIES.length; i++) {
      var c = CURRENCIES[i];
      if (c.code === base) continue;
      var v = Number(r.data.rates[c.code]);
      var has = isFinite(v) && v > 0;
      var current = c.code === to;
      html += '<button type="button" class="board-row' + (current ? " current" : "") + '" data-code="' + c.code +
        '" aria-pressed="' + (current ? "true" : "false") + '" title="Convert ' + esc(base) + " to " + esc(c.code) + '">' +
        '<span class="board-code">' + c.code + "</span>" +
        '<span class="board-name">' + esc(c.name) + "</span>" +
        '<span class="board-rate">' + (has ? esc(RL.fmtRate(v)) : "\u2014") + "</span></button>";
    }
    $("#board").innerHTML = html;
  }

  function renderRates() {
    renderStale();
    renderRefreshButtons();
    renderStatus();
    renderResult();
    renderStats();
    renderTrend();
    renderBoard();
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
    window.scrollTo(0, 0);
  }

  /* --------------------------------------------------------------- events */

  function onAmountInput() {
    var input = $("#amount-input");
    var errEl = $("#amount-error");
    var res = RL.parseAmount(input.value);
    if (res.ok) {
      state.amount = res.value;
      state.amountError = null;
      input.setAttribute("aria-invalid", "false");
      errEl.hidden = true;
      errEl.textContent = "";
    } else if (res.empty) {
      state.amount = null;
      state.amountError = null;
      input.setAttribute("aria-invalid", "false");
      errEl.hidden = true;
      errEl.textContent = "";
    } else {
      state.amount = null;
      state.amountError = res.error;
      input.setAttribute("aria-invalid", "true");
      errEl.hidden = false;
      errEl.textContent = res.error;
    }
    savePrefs();
    renderResult();
  }

  var resizeTimer = null;
  function onResize() {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      var key = pairKey();
      if (state.hist && state.hist.key === key && !$("#spark-wrap").hidden) {
        var st = RL.trendStats(state.hist.points, RL.HIST_DAYS);
        if (st) drawSparkline(st);
      }
    }, 150);
  }

  function bind() {
    $("#amount-input").addEventListener("input", onAmountInput);

    $("#from-select").addEventListener("change", function () {
      var from = this.value;
      var to = state.prefs.to;
      if (from === to) to = state.prefs.from;
      setPair(from, to);
    });
    $("#to-select").addEventListener("change", function () {
      var to = this.value;
      var from = state.prefs.from;
      if (to === from) from = state.prefs.to;
      setPair(from, to);
    });
    $("#swap-btn").addEventListener("click", function () {
      setPair(state.prefs.to, state.prefs.from);
    });

    $(".quick-row").addEventListener("click", function (ev) {
      var btn = ev.target.closest ? ev.target.closest("[data-quick]") : null;
      if (!btn) return;
      var val = btn.getAttribute("data-quick");
      var input = $("#amount-input");
      input.value = val;
      onAmountInput();
    });

    $("#board").addEventListener("click", function (ev) {
      var row = ev.target.closest ? ev.target.closest(".board-row") : null;
      if (!row) return;
      var code = row.getAttribute("data-code");
      if (!code || code === state.prefs.to) return;
      setPair(state.prefs.from, code);
      var card = $(".conv-card");
      if (card && card.scrollIntoView) card.scrollIntoView({ block: "start", behavior: "smooth" });
      var main = $("#result-main");
      if (main) main.focus && main.focus();
    });

    $("#refresh-btn").addEventListener("click", function () { refreshAll(); });

    document.addEventListener("click", function (ev) {
      var t = ev.target;
      if (!t || !t.closest) return;
      if (t.closest("[data-retry]")) { refreshAll(); return; }
      if (t.closest("[data-refresh]")) { refreshAll(); return; }
      if (t.closest("[data-hist-retry]")) {
        loadHistory(state.prefs.from, state.prefs.to, { force: true });
        return;
      }
    });

    window.addEventListener("hashchange", route);
    window.addEventListener("resize", onResize);
    window.addEventListener("online", maybeAutoRefresh);
    document.addEventListener("visibilitychange", maybeAutoRefresh);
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
    state.prefs = RL.readPrefs() || RL.defaultPrefs();
    state.amount = state.prefs.amount;
    state.amountError = null;

    initSelects();
    var input = $("#amount-input");
    input.value = state.prefs.amount === null ? "" : String(state.prefs.amount);
    savePrefs();

    bind();
    route();
    registerWorker();

    loadRates(state.prefs.from);
    loadHistory(state.prefs.from, state.prefs.to);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
