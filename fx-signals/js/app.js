/* FX Signal Desk — browser app.
 *
 * Daily bars: Yahoo Finance chart API, fetched through r.jina.ai because Yahoo
 * does not send CORS headers to browsers. Live quotes: CNBC's public quote
 * endpoint (CORS-open, no key). Both are cached in localStorage; the engine in
 * engine.js recomputes every signal and the five-year backtest in the page.
 */
(function () {
  "use strict";

  var E = window.FxEngine;
  var LS_BARS = "fxdesk.bars.v1.";
  var LS_QUOTES = "fxdesk.quotes.v1";
  var BARS_TTL_MS = 15 * 60 * 1000;
  var QUOTE_POLL_MS = 60 * 1000;
  var QUIET_MS = 30 * 60 * 1000;
  var DAILY_CHECK_MS = 2 * 60 * 1000;

  var state = {
    barsByPair: {},
    barsFetchedAt: {},
    barsErrors: {},
    quotes: {},
    quotesFetchedAt: 0,
    quotesOk: 0,
    quotesFail: 0,
    lastQuoteError: "",
    quotesInFlight: false,
    pollCount: 0,
    signals: null,
    computeError: "",
    loadingBars: false,
    barsAttempted: false,
    lastComputeAt: 0
  };

  var els = {};

  function $(id) { return document.getElementById(id); }

  function isNum(v) { return typeof v === "number" && isFinite(v); }

  function num(v) {
    if (typeof v === "number") return v;
    if (v === null || v === undefined) return NaN;
    var n = parseFloat(String(v).replace(/,/g, "").replace(/%/g, "").trim());
    return isFinite(n) ? n : NaN;
  }

  function esc(s) {
    return String(s === null || s === undefined ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function trimNum(s) {
    if (s.indexOf(".") >= 0) s = s.replace(/0+$/, "").replace(/\.$/, "");
    return s;
  }

  function timeStr(ts) {
    if (!ts) return "—";
    try { return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }); }
    catch (e) { return "—"; }
  }

  function dateTimeStr(ts) {
    if (!ts) return "—";
    try { return new Date(ts).toLocaleString([], { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }); }
    catch (e) { return "—"; }
  }

  function ageText(ms) {
    if (!isNum(ms) || ms < 0) return "—";
    var m = Math.round(ms / 60000);
    if (m < 1) return "just now";
    if (m < 60) return m + "m ago";
    var h = Math.floor(m / 60);
    if (h < 24) return h + "h " + (m % 60) + "m ago";
    return Math.floor(h / 24) + "d " + (h % 24) + "h ago";
  }

  function fmtPrice(v, dp) {
    if (!isNum(v)) return "—";
    return v.toFixed(dp);
  }

  function fmtPct(v, dp) {
    if (!isNum(v)) return "—";
    var s = v.toFixed(dp === undefined ? 2 : dp);
    return (v > 0 ? "+" : "") + s + "%";
  }

  function fmtSigned(v, dp, suffix) {
    if (!isNum(v)) return "—";
    var s = v.toFixed(dp);
    if (v > 0) s = "+" + s;
    return s + (suffix || "");
  }

  function numOrDash(v, dp) {
    return isNum(v) ? v.toFixed(dp) : "—";
  }

  // ------------------------------------------------------------ fetch helpers

  function fetchWithTimeout(url, ms) {
    if (typeof AbortController === "undefined") return fetch(url);
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, ms);
    return fetch(url, { signal: ctrl.signal, cache: "no-store" }).then(function (res) {
      clearTimeout(timer);
      return res;
    }, function (err) {
      clearTimeout(timer);
      throw err;
    });
  }

  function jinaUrl(yahooSymbol) {
    // Keep '=' literal in the Yahoo path; escaping it returns 404.
    return "https://r.jina.ai/https://query1.finance.yahoo.com/v8/finance/chart/" +
      yahooSymbol + "?range=5y&interval=1d&includePrePost=false";
  }

  function parseYahooChartText(text) {
    var marker = "Markdown Content:";
    var idx = text.indexOf(marker);
    var jsonText = idx >= 0 ? text.slice(idx + marker.length).trim() : text.trim();
    var data;
    try {
      data = JSON.parse(jsonText);
    } catch (e) {
      // Jina occasionally wraps or trails; fall back to the outermost object.
      var first = jsonText.indexOf("{");
      var last = jsonText.lastIndexOf("}");
      if (first < 0 || last <= first) throw new Error("daily data reader returned non-JSON");
      data = JSON.parse(jsonText.slice(first, last + 1));
    }
    var result = data && data.chart && data.chart.result && data.chart.result[0];
    if (!result) throw new Error("no chart data");
    var ts = result.timestamp || [];
    var q = result.indicators && result.indicators.quote && result.indicators.quote[0];
    if (!q) throw new Error("no quote arrays");
    var o = q.open || [], h = q.high || [], l = q.low || [], c = q.close || [];
    var bars = [];
    for (var i = 0; i < ts.length; i++) {
      if (c[i] === null || c[i] === undefined || o[i] === null || o[i] === undefined ||
          h[i] === null || h[i] === undefined || l[i] === null || l[i] === undefined) continue;
      var ov = Number(o[i]), hv = Number(h[i]), lv = Number(l[i]), cv = Number(c[i]);
      if (!isFinite(ov) || !isFinite(hv) || !isFinite(lv) || !isFinite(cv)) continue;
      bars.push({
        date: new Date(Number(ts[i]) * 1000).toISOString().slice(0, 10),
        open: ov, high: hv, low: lv, close: cv
      });
    }
    if (bars.length < 60) throw new Error("only " + bars.length + " usable daily bars");
    return bars;
  }

  function fetchDailyBars(pair) {
    var inst = E.INSTRUMENTS[pair];
    return fetchWithTimeout(jinaUrl(inst.yahoo), 30000).then(function (res) {
      if (!res.ok) throw new Error("daily data reader HTTP " + res.status);
      return res.text();
    }).then(parseYahooChartText);
  }

  function fetchQuotes() {
    var symbols = E.ORDER.map(function (pair) { return E.INSTRUMENTS[pair].cnbc; }).join("|");
    var url = "https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=" +
      encodeURIComponent(symbols) +
      "&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json";
    return fetchWithTimeout(url, 15000).then(function (res) {
      if (!res.ok) throw new Error("quotes HTTP " + res.status);
      return res.json();
    }).then(function (data) {
      var list = data && data.FormattedQuoteResult && data.FormattedQuoteResult.FormattedQuote;
      if (!list) throw new Error("unexpected quote response");
      if (!Array.isArray(list)) list = [list];
      var bySym = {};
      list.forEach(function (q) { if (q && q.symbol) bySym[String(q.symbol)] = q; });
      var now = Date.now();
      var got = 0;
      E.ORDER.forEach(function (pair) {
        var inst = E.INSTRUMENTS[pair];
        var q = bySym[inst.cnbc];
        if (!q) return;
        var price = num(q.last);
        if (!isNum(price) || price <= 0) return;
        var prev = num(q.previous_day_closing);
        var chg = num(q.change_pct);
        if (!isNum(chg) && isNum(prev) && prev > 0) chg = 100 * (price / prev - 1);
        var t = Date.parse(q.last_time);
        if (isNaN(t)) t = now;
        state.quotes[pair] = {
          price: price,
          changePct: isNum(chg) ? chg : NaN,
          prevClose: isNum(prev) ? prev : NaN,
          quoteTime: t,
          fetchedAt: now,
          delayed: !(q.realTime === true || q.realTime === "true"),
          symbol: String(q.symbol || ""),
          name: String(q.name || "")
        };
        got++;
      });
      if (got === 0) throw new Error("no usable quotes returned");
      return now;
    });
  }

  // ------------------------------------------------------------ local cache

  function loadBarsCache() {
    E.ORDER.forEach(function (pair) {
      try {
        var raw = localStorage.getItem(LS_BARS + pair);
        if (!raw) return;
        var obj = JSON.parse(raw);
        if (!obj || !Array.isArray(obj.bars) || obj.bars.length < 60) return;
        var bars = [];
        obj.bars.forEach(function (a) {
          if (!Array.isArray(a) || a.length < 5) return;
          var b = { date: String(a[0]), open: Number(a[1]), high: Number(a[2]), low: Number(a[3]), close: Number(a[4]) };
          if (isFinite(b.open) && isFinite(b.high) && isFinite(b.low) && isFinite(b.close)) bars.push(b);
        });
        if (bars.length < 60) return;
        state.barsByPair[pair] = bars;
        state.barsFetchedAt[pair] = Number(obj.fetchedAt) || 0;
      } catch (e) { /* corrupt cache: ignore */ }
    });
  }

  function saveBarsCache(pair, bars, fetchedAt) {
    try {
      var compact = bars.map(function (b) { return [b.date, b.open, b.high, b.low, b.close]; });
      localStorage.setItem(LS_BARS + pair, JSON.stringify({ fetchedAt: fetchedAt, bars: compact }));
    } catch (e) { /* quota or private mode: keep working in memory */ }
  }

  function loadQuoteCache() {
    try {
      var raw = localStorage.getItem(LS_QUOTES);
      if (!raw) return;
      var obj = JSON.parse(raw);
      if (!obj || !obj.quotes) return;
      E.ORDER.forEach(function (pair) {
        var q = obj.quotes[pair];
        if (q && isNum(Number(q.price)) && Number(q.price) > 0) {
          state.quotes[pair] = {
            price: Number(q.price), changePct: num(q.changePct), prevClose: num(q.prevClose),
            quoteTime: Number(q.quoteTime) || 0, fetchedAt: Number(q.fetchedAt) || 0,
            delayed: !!q.delayed, symbol: String(q.symbol || ""), name: String(q.name || "")
          };
        }
      });
      state.quotesFetchedAt = Number(obj.fetchedAt) || 0;
    } catch (e) { /* ignore */ }
  }

  function saveQuoteCache() {
    try {
      localStorage.setItem(LS_QUOTES, JSON.stringify({ fetchedAt: state.quotesFetchedAt, quotes: state.quotes }));
    } catch (e) { /* ignore */ }
  }

  // ------------------------------------------------------------ updates

  function refreshBars(pairs) {
    if (state.loadingBars) return;
    var list = (pairs && pairs.length ? pairs : E.ORDER.slice()).filter(Boolean);
    if (!list.length) return;
    state.loadingBars = true;
    list.forEach(function (p) { state.barsErrors[p] = ""; });
    render();
    var jobs = list.map(function (pair) {
      return fetchDailyBars(pair).then(function (bars) {
        var now = Date.now();
        state.barsByPair[pair] = bars;
        state.barsFetchedAt[pair] = now;
        saveBarsCache(pair, bars, now);
      }).catch(function (err) {
        state.barsErrors[pair] = (err && err.message) ? err.message : String(err);
      });
    });
    Promise.all(jobs).then(function () {
      state.loadingBars = false;
      state.barsAttempted = true;
      recomputeAndRender();
    });
  }

  function recomputeAndRender() {
    var any = E.ORDER.some(function (p) { return !!state.barsByPair[p]; });
    if (!any) {
      state.signals = null;
      render();
      return;
    }
    try {
      state.signals = E.computeAll(state.barsByPair);
      state.lastComputeAt = Date.now();
      state.computeError = "";
    } catch (err) {
      state.computeError = (err && err.message) ? err.message : String(err);
    }
    render();
  }

  function pollQuotes() {
    if (state.quotesInFlight) return;
    state.quotesInFlight = true;
    render();
    fetchQuotes().then(function (now) {
      state.quotesFetchedAt = now;
      state.quotesOk = E.ORDER.filter(function (p) { return !!state.quotes[p]; }).length;
      state.quotesFail = 0;
      state.lastQuoteError = "";
      state.pollCount++;
      saveQuoteCache();
    }).catch(function (err) {
      state.quotesFail++;
      state.quotesOk = 0;
      state.lastQuoteError = (err && err.message) ? err.message : String(err);
    }).then(function () {
      state.quotesInFlight = false;
      render();
    });
  }

  // ------------------------------------------------------------ live levels

  function computeLive(sig, quote) {
    var hasLevels = (["BUY", "SELL", "HOLD", "EXIT"].indexOf(sig.action) >= 0) &&
      (sig.side === "LONG" || sig.side === "SHORT") &&
      isNum(sig.entry) && isNum(sig.stop) && isNum(sig.target);
    var atr = isNum(sig.atrPips) ? sig.atrPips * sig.pip : NaN;
    var out = {
      hasLevels: hasLevels, atr: atr,
      price: NaN, changePct: NaN, quoteAgeMin: NaN, delayed: false, fresh: false,
      rNow: NaN, stopBuf: NaN, targetBuf: NaN, stopStatus: "", targetStatus: ""
    };
    if (quote && isNum(quote.price)) {
      out.price = quote.price;
      out.changePct = quote.changePct;
      out.delayed = !!quote.delayed;
      out.quoteAgeMin = Math.max(0, (Date.now() - quote.quoteTime) / 60000);
      out.fresh = out.quoteAgeMin <= 30;
    }
    if (hasLevels && isNum(out.price)) {
      var risk = Math.abs(sig.entry - sig.stop);
      if (risk > 0) {
        if (sig.side === "LONG") {
          out.rNow = (out.price - sig.entry) / risk;
          out.stopBuf = out.price - sig.stop;
          out.targetBuf = sig.target - out.price;
        } else {
          out.rNow = (sig.entry - out.price) / risk;
          out.stopBuf = sig.stop - out.price;
          out.targetBuf = out.price - sig.target;
        }
      }
      var nearThreshold = (isNum(atr) && atr > 0) ? E.CONFIG.watch.approachAtr * atr : 0;
      out.stopStatus = out.stopBuf <= 0 ? "hit" : ((nearThreshold > 0 && out.stopBuf <= nearThreshold) ? "near" : "none");
      out.targetStatus = out.targetBuf <= 0 ? "hit" : ((nearThreshold > 0 && out.targetBuf <= nearThreshold) ? "near" : "none");
    }
    return out;
  }

  function levelChips(live) {
    if (!live.hasLevels) return "";
    function chip(name, status, buf) {
      if (status === "hit") return '<span class="chip hit">' + name + " HIT</span>";
      if (status === "near") return '<span class="chip near">NEAR ' + name + "</span>";
      var txt = "—";
      if (isNum(live.atr) && live.atr > 0 && isNum(buf)) txt = (Math.max(0, buf) / live.atr).toFixed(1) + " ATR";
      return '<span class="chip none">' + name + " " + txt + "</span>";
    }
    return chip("STOP", live.stopStatus, live.stopBuf) + chip("TARGET", live.targetStatus, live.targetBuf);
  }

  // ------------------------------------------------------------ rendering

  function sparkline(chart) {
    if (!chart || !chart.close || chart.close.length < 2) return "";
    var all = [];
    ["close", "emaFast", "emaSlow"].forEach(function (k) {
      (chart[k] || []).forEach(function (v) { if (isNum(v)) all.push(v); });
    });
    if (all.length < 2) return "";
    var min = Math.min.apply(null, all), max = Math.max.apply(null, all);
    if (max === min) { max += 1; min -= 1; }
    var pad = (max - min) * 0.08;
    min -= pad; max += pad;
    var w = 320, h = 66, n = chart.close.length;
    function path(key) {
      var arr = chart[key] || [], d = "", started = false;
      for (var i = 0; i < n; i++) {
        var v = arr[i];
        if (!isNum(v)) continue;
        var x = (i / (n - 1)) * w;
        var y = h - ((v - min) / (max - min)) * h;
        d += (started ? "L" : "M") + x.toFixed(1) + " " + y.toFixed(1);
        started = true;
      }
      return d;
    }
    var paths = [
      { k: "emaSlow", c: "#a78bfa", w: 1.1, o: 0.65 },
      { k: "emaFast", c: "#f59e0b", w: 1.2, o: 0.9 },
      { k: "close", c: "#9fb0cb", w: 1.4, o: 1 }
    ].map(function (p) {
      var d = path(p.k);
      if (!d) return "";
      return '<path d="' + d + '" fill="none" stroke="' + p.c + '" stroke-width="' + p.w + '" stroke-opacity="' + p.o + '" vector-effect="non-scaling-stroke"/>';
    }).join("");
    return '<svg class="spark" viewBox="0 0 ' + w + " " + h + '" preserveAspectRatio="none" aria-hidden="true" focusable="false">' + paths + "</svg>";
  }

  function actionInfo(sig) {
    var side = sig.side === "LONG" ? "long" : (sig.side === "SHORT" ? "short" : "");
    var dp = sig.priceDp;
    switch (sig.action) {
      case "BUY":
        return { cls: "buy", text: "New long setup. Enter at the next open (or now, at market).", plan: "Long entry " + fmtPrice(sig.entry, dp) + " · stop " + fmtPrice(sig.stop, dp) + " · target " + fmtPrice(sig.target, dp) };
      case "SELL":
        return { cls: "sell", text: "New short setup. Enter at the next open (or now, at market).", plan: "Short entry " + fmtPrice(sig.entry, dp) + " · stop " + fmtPrice(sig.stop, dp) + " · target " + fmtPrice(sig.target, dp) };
      case "HOLD":
        return { cls: "hold", text: "In a " + side + " position from an earlier signal. Stop and target still stand.", plan: side.charAt(0).toUpperCase() + side.slice(1) + " from " + fmtPrice(sig.entry, dp) + " · stop " + fmtPrice(sig.stop, dp) + " · target " + fmtPrice(sig.target, dp) };
      case "EXIT":
        return { cls: "exit", text: "Close the open position at the next open. Levels below belong to the position being closed.", plan: "Exit signal — close the " + side + " position at the next open" };
      case "WAIT":
        return { cls: "wait", text: "No setup. Stay flat. Do not force a trade.", plan: "No setup — wait" };
      default:
        return { cls: "wait", text: "", plan: "" };
    }
  }

  function cardHtml(sig) {
    var pair = sig.pair;
    var inst = E.INSTRUMENTS[pair];
    if (!sig || sig.action === "ERR") {
      return '<article class="card inst-card act-wait" data-pair="' + esc(pair) + '">' +
        '<div class="inst-head"><div><div class="inst-name">' + esc(inst.pretty) + ' <span class="inst-sub">' + esc(inst.name) + "</span></div>" +
        '<div class="inst-plan">Daily bars unavailable</div></div><span class="badge err">ERR</span></div>' +
        '<p class="no-setup">' + esc((sig && sig.error) || "Could not load daily data for this instrument.") + "</p>" +
        "</article>";
    }

    var quote = state.quotes[pair];
    var live = computeLive(sig, quote);
    var info = actionInfo(sig);
    var dp = sig.priceDp;
    var b = sig.backtest || {};

    // Live price + change.
    var priceTxt = "—";
    var priceCls = "price";
    if (isNum(live.price)) {
      priceTxt = fmtPrice(live.price, dp);
      if (isNum(sig.lastClose) && live.price !== sig.lastClose) priceCls += live.price > sig.lastClose ? " up" : " down";
    }
    var chgCls = "flat", chgTxt = "—";
    if (isNum(live.changePct)) {
      chgCls = live.changePct > 0 ? "up" : (live.changePct < 0 ? "down" : "flat");
      chgTxt = fmtPct(live.changePct, 2);
    }
    var ageTxt = isNum(live.quoteAgeMin) ? ageText(live.quoteAgeMin * 60000) : "no quote yet";
    if (isNum(live.quoteAgeMin) && live.quoteAgeMin > 30) ageTxt = "stale · " + ageTxt;
    var delayTag = live.delayed ? '<span class="delay-tag" title="CNBC marks this futures quote as delayed (typically about 10 minutes).">delayed</span>' : "";

    // R now.
    var rTxt = "—", rCls = "r-val";
    if (isNum(live.rNow)) {
      rTxt = fmtSigned(live.rNow, 2, "R");
      rCls += live.rNow > 0 ? " pos" : (live.rNow < 0 ? " neg" : "");
    }
    var chips = levelChips(live);

    // Plan grid.
    var levelsHtml = "";
    if (live.hasLevels) {
      var sizeTxt = "—";
      if (isNum(sig.lots)) {
        sizeTxt = sig.lots.toFixed(3) + " lots";
        if (isNum(sig.units)) {
          sizeTxt += '<span class="sub-val">' + esc(trimNum(sig.units.toFixed(sig.unitDecimals))) + " " + esc(sig.unit) + "</span>";
        }
      }
      var riskTxt = isNum(sig.riskUsd) ? "$" + sig.riskUsd.toFixed(0) : "—";
      levelsHtml = '<div class="levels">' +
        '<div><span>Entry</span><b>' + fmtPrice(sig.entry, dp) + "</b></div>" +
        '<div><span>Stop loss</span><b class="neg">' + fmtPrice(sig.stop, dp) + "</b></div>" +
        '<div><span>Target</span><b class="pos">' + fmtPrice(sig.target, dp) + "</b></div>" +
        '<div><span>R:R</span><b>1 : ' + numOrDash(sig.rr, 1) + "</b></div>" +
        '<div><span>Size</span><b>' + sizeTxt + "</b></div>" +
        '<div><span>Risk</span><b>' + riskTxt + "</b></div>" +
        '<div><span>Stop distance</span><b>' + numOrDash(sig.stopPips, 0) + " pips</b></div>" +
        '<div><span>ATR</span><b>' + numOrDash(sig.atrPips, 0) + " pips (" + numOrDash(sig.atrPct, 2) + "%)</b></div>" +
        "</div>";
    } else {
      levelsHtml = '<div class="no-setup">No setup. Stay flat. Do not force a trade.</div>';
    }

    var retCls = b.totalReturn > 0 ? "pos" : (b.totalReturn < 0 ? "neg" : "");
    var retTxt = isNum(b.totalReturn) ? fmtPct(b.totalReturn * 100, 1) : "—";
    var pfTxt = isNum(b.profitFactor) ? b.profitFactor.toFixed(2) : "—";
    var btRow = '<div class="bt-row">' +
      "<span><b>5y backtest</b></span>" +
      '<span>Return <b class="' + retCls + '">' + retTxt + "</b></span>" +
      "<span>PF <b>" + pfTxt + "</b></span>" +
      "<span><b>" + esc(b.trades) + "</b> trades</span>" +
      "<span>Win <b>" + numOrDash(b.winRate, 1) + "%</b></span>" +
      "<span>DD <b>" + (isNum(b.maxDD) ? (b.maxDD * 100).toFixed(1) + "%" : "—") + "</b></span>" +
      "<span>Exp <b>" + fmtSigned(b.expectancyR, 2, "R") + "</b></span>" +
      "</div>";

    var reasonsHtml = (sig.reasons || []).map(function (r) { return "<li>" + esc(r) + "</li>"; }).join("");
    var barsWarn = state.barsErrors[pair] ? '<p class="card-warn">Daily refresh failed (' + esc(state.barsErrors[pair]) + ") — using cached bars from " + esc(dateTimeStr(state.barsFetchedAt[pair])) + ".</p>" : "";

    return '<article class="card inst-card act-' + info.cls + '" data-pair="' + esc(pair) + '">' +
      '<div class="inst-head">' +
        "<div>" +
          '<div class="inst-name">' + esc(sig.pretty) + ' <span class="inst-sub">' + esc(sig.name) + " · " + esc(sig.sourceShort) + "</span></div>" +
          '<div class="inst-plan">' + esc(info.plan) + "</div>" +
        "</div>" +
        '<span class="badge ' + info.cls + '">' + esc(sig.action) + "</span>" +
      "</div>" +
      '<div class="price-row">' +
        "<div>" +
          '<div class="' + priceCls + '">' + priceTxt + "</div>" +
          '<div class="price-meta"><span class="' + chgCls + '">' + chgTxt + '</span><span class="dot">·</span><span>' + esc(ageTxt) + "</span>" + delayTag + "</div>" +
        "</div>" +
        '<div class="r-box"><div class="r-label">Now</div><div class="' + rCls + '">' + rTxt + '</div><div class="r-sub">since entry, in risk</div></div>' +
      "</div>" +
      (chips ? '<div class="chip-row">' + chips + "</div>" : "") +
      '<div class="spark-wrap">' + sparkline(sig.chart) + "</div>" +
      '<p class="action-note">' + esc(info.text) + "</p>" +
      levelsHtml +
      btRow +
      '<details class="why" data-k="' + esc(pair) + '-why"><summary>Why this signal</summary><ul>' + reasonsHtml + "</ul></details>" +
      '<details class="why" data-k="' + esc(pair) + '-data"><summary>Data note</summary><p>' + esc(sig.note) + "</p><p>Last daily bar: " + esc(sig.lastDate) + " (Yahoo Finance, via the public r.jina.ai reader).</p></details>" +
      barsWarn +
      "</article>";
  }

  function backtestTableHtml(signals) {
    if (!signals || !signals.instruments) return "";
    var rows = "";
    E.ORDER.forEach(function (pair) {
      var s = signals.instruments[pair];
      if (!s || s.action === "ERR") return;
      var b = s.backtest || {};
      var cls = isNum(b.totalReturn) ? (b.totalReturn > 0 ? "pos" : (b.totalReturn < 0 ? "neg" : "")) : "";
      rows += "<tr>" +
        "<td><b>" + esc(s.pretty) + '</b><span class="tbl-sub">' + esc(E.INSTRUMENTS[pair].sourceShort) + "</span></td>" +
        '<td class="' + cls + '">' + (isNum(b.totalReturn) ? fmtPct(b.totalReturn * 100, 1) : "—") + "</td>" +
        "<td>" + (isNum(b.profitFactor) ? b.profitFactor.toFixed(2) : "—") + "</td>" +
        "<td>" + esc(b.trades) + "</td>" +
        "<td>" + numOrDash(b.winRate, 1) + "%</td>" +
        "<td>" + fmtSigned(b.expectancyR, 2, "R") + "</td>" +
        "<td>" + (isNum(b.maxDD) ? (b.maxDD * 100).toFixed(1) + "%" : "—") + "</td>" +
        "<td>" + numOrDash(b.sharpe, 2) + "</td>" +
        "</tr>";
    });
    var p = signals.portfolio;
    if (p && p.trades > 0) {
      var pcls = isNum(p.totalReturn) ? (p.totalReturn > 0 ? "pos" : (p.totalReturn < 0 ? "neg" : "")) : "";
      rows += '<tr class="pooled-row">' +
        "<td><b>Pooled (equal weight)</b></td>" +
        '<td class="' + pcls + '">' + (isNum(p.totalReturn) ? fmtPct(p.totalReturn * 100, 1) : "—") + "</td>" +
        "<td>" + (isNum(p.profitFactor) ? p.profitFactor.toFixed(2) : "—") + "</td>" +
        "<td>" + esc(p.trades) + "</td>" +
        "<td>" + numOrDash(p.winRate, 1) + "%</td>" +
        "<td>" + fmtSigned(p.expectancyR, 2, "R") + "</td>" +
        "<td>" + (isNum(p.maxDD) ? (p.maxDD * 100).toFixed(1) + "%" : "—") + "</td>" +
        "<td>" + numOrDash(p.sharpe, 2) + "</td>" +
        "</tr>";
    }
    if (!rows) return "";
    return '<div class="tscroll"><table class="bt-table"><thead><tr><th>Instrument</th><th>5y return</th><th>PF</th><th>Trades</th><th>Win %</th><th>Expectancy</th><th>Max DD</th><th>Sharpe</th></tr></thead><tbody>' + rows + "</tbody></table></div>";
  }

  function renderPortfolio(signals) {
    if (!signals || !signals.portfolio || !signals.portfolio.trades) {
      els.portfolio.innerHTML = '<div class="pooled-title">Pooled 5-year backtest</div><div class="pooled-empty">Waiting for daily data…</div>';
      return;
    }
    var p = signals.portfolio;
    var retCls = p.totalReturn > 0 ? "pos" : (p.totalReturn < 0 ? "neg" : "");
    els.portfolio.innerHTML =
      '<div class="pooled-head"><div><div class="pooled-title">Pooled 5-year backtest</div>' +
      '<div class="pooled-sub">Equal weight, costs included, in-sample · ' + esc(signals.history) + " daily bars through " + esc(signals.barsAsOf) + "</div></div>" +
      '<div class="pooled-ret ' + retCls + '">' + fmtPct(p.totalReturn * 100, 1) + "</div></div>" +
      '<div class="pooled-metrics">' +
        "<div><span>Profit factor</span><b>" + numOrDash(p.profitFactor, 2) + "</b></div>" +
        "<div><span>Trades</span><b>" + esc(p.trades) + "</b></div>" +
        "<div><span>Win rate</span><b>" + numOrDash(p.winRate, 1) + "%</b></div>" +
        "<div><span>Expectancy</span><b>" + fmtSigned(p.expectancyR, 2, "R") + "</b></div>" +
        "<div><span>Max drawdown</span><b>" + (isNum(p.maxDD) ? (p.maxDD * 100).toFixed(1) + "%" : "—") + "</b></div>" +
        "<div><span>Sharpe</span><b>" + numOrDash(p.sharpe, 2) + "</b></div>" +
      "</div>";
  }

  function buildNotice() {
    var msgs = [];
    if (state.computeError) msgs.push("Engine error: " + state.computeError);
    E.ORDER.forEach(function (pair) {
      if (!state.barsErrors[pair]) return;
      var label = E.INSTRUMENTS[pair].pretty;
      if (state.barsByPair[pair]) {
        msgs.push(label + ": daily refresh failed (" + state.barsErrors[pair] + ") — using cached bars from " + dateTimeStr(state.barsFetchedAt[pair]) + ".");
      } else {
        msgs.push(label + ": daily bars unavailable (" + state.barsErrors[pair] + ").");
      }
    });
    var oldest = 0;
    E.ORDER.forEach(function (pair) {
      var t = state.barsFetchedAt[pair];
      if (t && (!oldest || t < oldest)) oldest = t;
    });
    if (oldest && Date.now() - oldest > 45 * 60 * 1000) {
      msgs.push("Daily bars were last refreshed " + ageText(Date.now() - oldest) + " (" + dateTimeStr(oldest) + "). Signals may be out of date.");
    }
    var quoteCount = E.ORDER.filter(function (p) { return !!state.quotes[p]; }).length;
    if (state.lastQuoteError) {
      if (quoteCount > 0) msgs.push("Live quote refresh failed (" + state.lastQuoteError + ") — showing last quotes from " + timeStr(state.quotesFetchedAt) + ".");
      else msgs.push("Live quotes unavailable (" + state.lastQuoteError + "). Signal levels below still come from the daily engine.");
    }
    if (!msgs.length) {
      els.notice.hidden = true;
      els.notice.innerHTML = "";
    } else {
      els.notice.hidden = false;
      els.notice.innerHTML = msgs.map(function (m) { return "<p>" + esc(m) + "</p>"; }).join("");
    }
  }

  function render() {
    if (!els.cards) return;
    var signals = state.signals;

    // Mode pill and status.
    var fresh = 0, quoteCount = 0;
    E.ORDER.forEach(function (pair) {
      var q = state.quotes[pair];
      if (!q) return;
      quoteCount++;
      if ((Date.now() - q.quoteTime) <= QUIET_MS) fresh++;
    });
    var mode, modeCls;
    if (state.quotesOk > 0) {
      if (fresh > 0) { mode = "LIVE"; modeCls = "live"; }
      else { mode = "QUIET"; modeCls = "quiet"; }
    } else if (quoteCount > 0) { mode = "STALE"; modeCls = "quiet"; }
    else if (state.quotesInFlight) { mode = "LOADING"; modeCls = "quiet"; }
    else { mode = "OFFLINE"; modeCls = "quiet"; }
    els.modePill.textContent = mode;
    els.modePill.className = "pill " + modeCls;

    var bits = [];
    if (signals && signals.barsAsOf) bits.push("daily bars through " + signals.barsAsOf);
    if (state.lastComputeAt) bits.push("signals computed " + timeStr(state.lastComputeAt));
    if (state.pollCount) bits.push("quote poll #" + state.pollCount);
    if (state.quotesFetchedAt) bits.push("quotes fetched " + timeStr(state.quotesFetchedAt));
    if (state.loadingBars) bits.push("refreshing daily bars…");
    els.statusLine.textContent = bits.length ? bits.join(" · ") : "Loading daily bars and computing signals…";

    els.refreshBtn.disabled = state.loadingBars;

    buildNotice();
    renderPortfolio(signals);

    if (!signals) {
      if (!state.barsAttempted || state.loadingBars) {
        if (!els.cards.querySelector(".card")) {
          els.cards.innerHTML = '<div class="card loading-card"><div class="spinner" aria-hidden="true"></div><p>Fetching five years of daily bars for gold, Bitcoin, Ethereum and WTI crude&hellip;</p><p class="small muted">First visit takes a few seconds; after that the bars are cached on this device for 15 minutes.</p></div>';
        }
      } else {
        els.cards.innerHTML = '<div class="card loading-card"><p><b>Daily bars are unavailable right now.</b></p><p class="small muted">The board could not reach the daily data reader. Check your connection, then press Refresh. Signals are hidden rather than showing stale numbers.</p></div>';
      }
      els.backtest.innerHTML = "";
      return;
    }

    // Preserve open details across re-renders.
    var openKeys = {};
    Array.prototype.forEach.call(els.cards.querySelectorAll("details[data-k]"), function (d) {
      if (d.open) openKeys[d.getAttribute("data-k")] = true;
    });

    var html = "";
    E.ORDER.forEach(function (pair) { html += cardHtml(signals.instruments[pair]); });
    els.cards.innerHTML = html;
    Array.prototype.forEach.call(els.cards.querySelectorAll("details[data-k]"), function (d) {
      if (openKeys[d.getAttribute("data-k")]) d.open = true;
    });

    els.backtest.innerHTML = backtestTableHtml(signals);
  }

  // ------------------------------------------------------------ boot

  function refreshEverything() {
    var forceAll = E.ORDER.slice();
    refreshBars(forceAll);
    pollQuotes();
  }

  function init() {
    els.modePill = $("mode-pill");
    els.statusLine = $("status-line");
    els.notice = $("notice");
    els.portfolio = $("portfolio");
    els.cards = $("cards");
    els.backtest = $("backtest-table");
    els.refreshBtn = $("refresh-btn");
    els.installBtn = $("install-btn");
    if (!els.modePill || !els.cards) return;

    els.refreshBtn.addEventListener("click", refreshEverything);

    var deferredPrompt = null;
    window.addEventListener("beforeinstallprompt", function (e) {
      e.preventDefault();
      deferredPrompt = e;
      if (els.installBtn) els.installBtn.hidden = false;
    });
    if (els.installBtn) {
      els.installBtn.addEventListener("click", function () {
        if (!deferredPrompt) return;
        deferredPrompt.prompt();
        deferredPrompt.userChoice.then(function () {
          deferredPrompt = null;
          els.installBtn.hidden = true;
        });
      });
    }
    window.addEventListener("appinstalled", function () {
      if (els.installBtn) els.installBtn.hidden = true;
    });

    loadBarsCache();
    loadQuoteCache();
    if (Object.keys(state.barsByPair).length) recomputeAndRender();
    render();

    // Fetch bars that are missing or older than the cache TTL.
    var needBars = E.ORDER.filter(function (pair) {
      return !state.barsByPair[pair] || (Date.now() - (state.barsFetchedAt[pair] || 0) > BARS_TTL_MS);
    });
    if (needBars.length) refreshBars(needBars);
    pollQuotes();

    setInterval(pollQuotes, QUOTE_POLL_MS);
    setInterval(render, 30 * 1000);
    setInterval(function () {
      var stale = E.ORDER.filter(function (pair) {
        return !state.barsByPair[pair] || (Date.now() - (state.barsFetchedAt[pair] || 0) > BARS_TTL_MS);
      });
      if (stale.length) refreshBars(stale);
    }, DAILY_CHECK_MS);

    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) {
        pollQuotes();
        var stale = E.ORDER.filter(function (pair) {
          return !state.barsByPair[pair] || (Date.now() - (state.barsFetchedAt[pair] || 0) > BARS_TTL_MS);
        });
        if (stale.length) refreshBars(stale);
      }
    });

    if ("serviceWorker" in navigator) {
      window.addEventListener("load", function () {
        navigator.serviceWorker.register("./sw.js").catch(function () { /* offline shell is optional */ });
      });
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
