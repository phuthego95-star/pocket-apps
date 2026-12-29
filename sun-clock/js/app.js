/* Sun Clock - page logic.
 *
 * Reads the saved place and clock format, calculates today/tomorrow with
 * window.SC (NOAA solar maths, local device time zone), and renders the sun
 * card, altitude chart, light phases and moon. City and US ZIP searches are
 * the only network calls. No dependencies.
 */
(function () {
  "use strict";

  var SC = window.SC;

  function $(sel) { return document.querySelector(sel); }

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

  var SKY = {
    day: "#fbf1de",
    gold: "#f7d79c",
    blue: "#d9e0ee",
    twilight: "#e7dcd2",
    night: "#d9d2c8"
  };

  var WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  var MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  /* ---------------------------------------------------------------- state */

  var state = {
    prefs: { location: null, hour12: false },
    dayOffset: 0,          /* 0 = today, 1 = tomorrow */
    days: null,            /* { today, tomorrow, prev } */
    todayKey: "",
    results: [],
    req: 0,
    busyCity: false,
    busyZip: false,
    timer: null
  };

  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function dateKey(d) { return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()); }
  function shortDate(ms) {
    var d = new Date(ms);
    return WEEKDAY[d.getDay()] + " " + d.getDate() + " " + MONTH[d.getMonth()];
  }

  /* ----------------------------------------------------------- day model */

  function recomputeDays(d) {
    d = d || new Date();
    var p = state.prefs.location;
    var y = d.getFullYear(), m = d.getMonth(), day = d.getDate();
    state.days = {
      today: SC.computeDay(new Date(y, m, day), p.lat, p.lon),
      tomorrow: SC.computeDay(new Date(y, m, day + 1), p.lat, p.lon),
      prev: SC.computeDay(new Date(y, m, day - 1), p.lat, p.lon)
    };
    state.todayKey = dateKey(d);
  }

  function relTime(t, nowMs) {
    if (t === null || t === undefined) return "";
    var d = t - nowMs;
    if (d > -30000 && d < 30000) return "now";
    if (d > 0) return "in " + SC.formatCountdown(d);
    return SC.formatCountdown(-d) + " ago";
  }

  /* -------------------------------------------------------------- location */

  function renderLocation() {
    var p = state.prefs.location;
    var now = Date.now();
    $("#loc-name").textContent = p.name;
    var parts = [];
    if (p.admin1 && p.admin1.toLowerCase() !== p.name.toLowerCase()) parts.push(p.admin1);
    if (p.country && p.country.toLowerCase() !== p.name.toLowerCase()) parts.push(p.country);
    parts.push(SC.coordinatesText(p));
    $("#loc-sub").textContent = parts.join(" \u00b7 ");
    $("#loc-tz").textContent = "Times shown in your device time zone: " + SC.deviceTimeZone() +
      " (" + SC.tzOffsetLabel(now) + ").";
  }

  function syncToggles() {
    var dayBtns = document.querySelectorAll("#day-seg [data-day]");
    for (var i = 0; i < dayBtns.length; i++) {
      var on = Number(dayBtns[i].getAttribute("data-day")) === state.dayOffset;
      dayBtns[i].setAttribute("aria-pressed", on ? "true" : "false");
    }
    var fmtBtns = document.querySelectorAll("#fmt-seg [data-hour12]");
    for (var j = 0; j < fmtBtns.length; j++) {
      var want = fmtBtns[j].getAttribute("data-hour12") === "1";
      fmtBtns[j].setAttribute("aria-pressed", want === state.prefs.hour12 ? "true" : "false");
    }
  }

  /* ----------------------------------------------------------- form errors */

  function showLocError(msg) {
    var el = $("#loc-error");
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
  }
  function clearLocError() {
    var el = $("#loc-error");
    if (!el) return;
    el.textContent = "";
    el.hidden = true;
  }

  function startReq(which) {
    state.req++;
    state.busyCity = which === "city";
    state.busyZip = which === "zip";
    $("#city-btn").disabled = state.busyCity;
    $("#zip-btn").disabled = state.busyZip;
    return state.req;
  }
  function endReq() {
    state.busyCity = false;
    state.busyZip = false;
    $("#city-btn").disabled = false;
    $("#zip-btn").disabled = false;
  }

  function renderResults(list) {
    var html = '<div class="place-list">';
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      var name = p.name;
      if (p.admin1 && p.admin1.toLowerCase() !== String(p.name).toLowerCase()) name += ", " + p.admin1;
      html += '<button type="button" class="place-btn" data-idx="' + i + '">' +
        '<span class="place-name">' + esc(name) + '</span>' +
        '<span class="place-meta">' + esc(p.country || "") + '</span></button>';
    }
    html += "</div>";
    $("#loc-results").innerHTML = html;
  }

  function setLocation(loc, zip) {
    state.prefs.location = loc;
    SC.writePrefs(state.prefs);
    state.results = [];
    state.req++;
    endReq();
    $("#loc-results").innerHTML = "";
    clearLocError();
    recomputeDays();
    renderAll();
    toast("Location set to " + loc.name + (zip ? " (" + zip + ")" : "") + ".");
  }

  function doCitySearch(ev) {
    if (ev) ev.preventDefault();
    clearLocError();
    var q = String($("#city-input").value || "").replace(/^\s+|\s+$/g, "");
    if (q.length < 2) {
      showLocError("Type at least two letters of a city name.");
      $("#city-input").focus();
      return;
    }
    var token = startReq("city");
    state.results = [];
    $("#loc-results").innerHTML = '<p class="results-loading">Searching for &ldquo;' + esc(q) + '&rdquo;&hellip;</p>';
    SC.searchCities(q).then(function (list) {
      if (token !== state.req) return;
      endReq();
      if (!list.length) {
        $("#loc-results").innerHTML = "";
        showLocError('No places found for "' + q + '". Try a different spelling or add a country.');
        return;
      }
      state.results = list;
      renderResults(list);
    }).catch(function (err) {
      if (token !== state.req) return;
      endReq();
      state.results = [];
      $("#loc-results").innerHTML = "";
      showLocError(err && err.message ? err.message : "Could not search for places. Try again.");
    });
  }

  function doZipLookup(ev) {
    if (ev) ev.preventDefault();
    clearLocError();
    var zip = SC.normalizeZip($("#zip-input").value);
    if (!zip) {
      showLocError("Enter a 5-digit US ZIP code (for example 90210).");
      $("#zip-input").focus();
      return;
    }
    var token = startReq("zip");
    state.results = [];
    $("#loc-results").innerHTML = '<p class="results-loading">Looking up ZIP ' + esc(zip) + '&hellip;</p>';
    SC.lookupZip(zip).then(function (list) {
      if (token !== state.req) return;
      endReq();
      if (!list.length) {
        $("#loc-results").innerHTML = "";
        showLocError('No US ZIP code found for "' + zip + '". Check the digits and try again.');
        return;
      }
      if (list.length === 1) {
        $("#loc-results").innerHTML = "";
        setLocation(list[0], zip);
        return;
      }
      state.results = list;
      renderResults(list);
    }).catch(function (err) {
      if (token !== state.req) return;
      endReq();
      state.results = [];
      $("#loc-results").innerHTML = "";
      showLocError(err && err.message ? err.message : "Could not look up that ZIP code. Try again.");
    });
  }

  /* ------------------------------------------------------------ chart svg */

  function skyFill(el) {
    if (el >= SC.GOLDEN_HIGH) return SKY.day;
    if (el >= SC.GOLDEN_LOW) return SKY.gold;
    if (el >= SC.CIVIL) return SKY.blue;
    if (el >= SC.ASTRONOMICAL) return SKY.twilight;
    return SKY.night;
  }

  function chartAria(day, isToday, hour12) {
    var what = isToday ? "today" : "tomorrow";
    if (day.polarDay) return "Sun altitude " + what + ": the sun stays above the horizon all day.";
    if (day.polarNight) return "Sun altitude " + what + ": the sun does not rise.";
    if (day.sunrise !== null && day.sunset !== null) {
      return "Sun altitude " + what + ": rises " + SC.formatTime(day.sunrise, hour12) +
        ", peaks at " + day.solarNoonEl.toFixed(1) + " degrees at " + SC.formatTime(day.solarNoon, hour12) +
        ", sets " + SC.formatTime(day.sunset, hour12) + ".";
    }
    return "Sun altitude " + what + ": the sun does not cross the horizon on this day.";
  }

  function buildChartSvg(day, nowMs, isToday, hour12, lat, lon) {
    /* Match the viewBox to the box on narrow screens so the axis labels stay
     * the same size in CSS pixels instead of shrinking with the chart. */
    var box = $("#sun-chart");
    var cw = (box && box.clientWidth) ? box.clientWidth : 720;
    var compact = cw < 520;
    var W, H, padL, padR, padT, padB, fs, fsNow, dotR;
    if (compact) {
      W = Math.max(300, Math.round(cw)); H = 210;
      padL = 34; padR = 10; padT = 14; padB = 26;
      fs = 11; fsNow = 11.5; dotR = 5.5;
    } else {
      W = 720; H = 224;
      padL = 42; padR = 14; padT = 14; padB = 28;
      fs = 10.5; fsNow = 11.5; dotR = 6;
    }
    var plotW = W - padL - padR;
    var plotH = H - padT - padB;
    var yLow = Math.floor(Math.min(day.minEl, -18) / 12) * 12;
    var yHigh = Math.ceil(Math.max(day.maxEl, 24) / 12) * 12;
    if (yHigh - yLow < 36) yHigh = yLow + 36;

    function x(ms) { return padL + (ms - day.startMs) / day.durationMs * plotW; }
    function y(el) { return padT + (yHigh - el) / (yHigh - yLow) * plotH; }

    var aria = chartAria(day, isToday, hour12);
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(aria) + '">';
    s += "<title>" + esc(aria) + "</title>";

    var c = day.curve;
    var i;
    for (i = 0; i < c.length - 1; i++) {
      var x1 = x(c[i].t), x2 = x(c[i + 1].t);
      s += '<rect x="' + x1.toFixed(1) + '" y="' + padT + '" width="' + (x2 - x1 + 0.7).toFixed(1) +
        '" height="' + plotH + '" fill="' + skyFill((c[i].el + c[i + 1].el) / 2) + '"/>';
    }

    var gStart = Math.ceil(yLow / 30) * 30;
    for (var g = gStart; g <= yHigh; g += 30) {
      var gy = y(g);
      var isHorizon = g === 0;
      s += '<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + gy.toFixed(1) +
        '" stroke="' + (isHorizon ? "#5c3700" : "#1a1714") + '" stroke-opacity="' + (isHorizon ? "0.45" : "0.09") +
        '" stroke-width="' + (isHorizon ? "1.2" : "1") + '"' + (isHorizon ? ' stroke-dasharray="5 5"' : "") + "/>";
      s += '<text x="' + (padL - (compact ? 5 : 7)) + '" y="' + (gy + fs * 0.33).toFixed(1) +
        '" text-anchor="end" font-size="' + fs + '" fill="#6d635a">' + g + "\u00b0</text>";
    }

    var pts = [];
    for (i = 0; i < c.length; i++) pts.push(x(c[i].t).toFixed(1) + "," + y(c[i].el).toFixed(1));
    s += '<polyline points="' + pts.join(" ") +
      '" fill="none" stroke="#5c3700" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>';

    if (isToday) {
      var pos = SC.solarPosition(nowMs, lat, lon);
      var nx = Math.max(padL, Math.min(W - padR, x(nowMs)));
      var clampedEl = Math.max(yLow, Math.min(yHigh, pos.elevation));
      var ny = y(clampedEl);
      s += '<line x1="' + nx.toFixed(1) + '" y1="' + padT + '" x2="' + nx.toFixed(1) + '" y2="' + (H - padB) +
        '" stroke="#5c3700" stroke-opacity="0.5" stroke-width="1.3" stroke-dasharray="4 4"/>';
      s += '<circle cx="' + nx.toFixed(1) + '" cy="' + ny.toFixed(1) +
        '" r="' + dotR + '" fill="#d99a2b" stroke="#ffffff" stroke-width="2.2"/>';
      var labelY = (ny - 12 < padT + 12) ? ny + (compact ? 19 : 22) : ny - 12;
      var labelX = Math.max(padL + 16, Math.min(W - padR - 16, nx));
      s += '<text x="' + labelX.toFixed(1) + '" y="' + labelY.toFixed(1) +
        '" text-anchor="middle" font-size="' + fsNow + '" font-weight="700" fill="#5c3700">Now</text>';
    }

    var fracs = [0, 0.25, 0.5, 0.75, 1];
    for (i = 0; i < fracs.length; i++) {
      var f = fracs[i];
      var tx = padL + f * plotW;
      var anchor = f === 0 ? "start" : (f === 1 ? "end" : "middle");
      var lbl = SC.formatTime(day.startMs + f * day.durationMs, hour12);
      s += '<text x="' + tx.toFixed(1) + '" y="' + (H - (compact ? 7 : 8)) + '" text-anchor="' + anchor +
        '" font-size="' + fs + '" fill="#6d635a">' + esc(lbl) + "</text>";
    }

    s += "</svg>";
    return s;
  }

  /* -------------------------------------------------------------- sun card */

  function statCard(label, value, sub, accent) {
    return '<div class="stat' + (accent ? " accent" : "") + '">' +
      '<span class="stat-label">' + label + "</span>" +
      '<span class="stat-value">' + esc(value) + "</span>" +
      '<span class="stat-sub">' + esc(sub) + "</span></div>";
  }

  function renderSun() {
    var p = state.prefs.location;
    var hour12 = state.prefs.hour12;
    var isToday = state.dayOffset === 0;
    var today = state.days.today, tomorrow = state.days.tomorrow;
    var day = isToday ? today : tomorrow;
    var prevDay = isToday ? state.days.prev : today;
    var nowMs = Date.now();
    var sun = SC.sunNow(nowMs, p.lat, p.lon, today, tomorrow, state.days.prev);

    var headline, meta;
    if (isToday) {
      headline = sun.headline;
      var cp = SC.compassPoint(sun.position.azimuth);
      var el = sun.position.elevation;
      meta = sun.phase + " \u00b7 sun " + Math.abs(el).toFixed(1) + "\u00b0 " +
        (el >= 0 ? "above" : "below") + " the horizon \u00b7 from the " + cp.long +
        " (" + Math.round(sun.position.azimuth) + "\u00b0)";
    } else {
      if (day.polarDay) headline = "The sun stays above the horizon all day";
      else if (day.polarNight) headline = "The sun does not rise";
      else if (day.sunrise !== null && day.sunset !== null) {
        headline = "Sunrise at " + SC.formatTime(day.sunrise, hour12) + ", sunset at " + SC.formatTime(day.sunset, hour12);
      } else if (day.sunset !== null) headline = "Sun sets at " + SC.formatTime(day.sunset, hour12);
      else if (day.sunrise !== null) headline = "Sun rises at " + SC.formatTime(day.sunrise, hour12);
      else headline = "No sunrise or sunset on this day";

      var noonTxt = SC.formatTime(day.solarNoon, hour12);
      var degTxt = (day.solarNoonEl < 0 ? "\u2212" : "") + Math.abs(day.solarNoonEl).toFixed(1) + "\u00b0";
      if (day.polarDay || day.polarNight) {
        meta = day.solarNoonEl >= 0
          ? "Sun " + degTxt + " high at solar noon \u00b7 " + noonTxt
          : "Sun peaks at " + degTxt + ", below the horizon \u00b7 " + noonTxt;
      } else {
        meta = "Sun " + degTxt + " high at solar noon (" + noonTxt + ") \u00b7 " +
          (day.dayLengthMs !== null ? SC.formatDuration(day.dayLengthMs) + " of daylight" : "no single daylight window");
      }
    }

    $("#sun-kicker").textContent = isToday ? "The sun now" : "The sun tomorrow";
    $("#sun-headline").textContent = headline;
    $("#sun-meta").textContent = meta;
    $("#sun-date").textContent = (isToday ? "Today" : "Tomorrow") + " \u00b7 " + shortDate(day.startMs);
    $("#sun-chart").innerHTML = buildChartSvg(day, nowMs, isToday, hour12, p.lat, p.lon);

    var staysUp = day.polarDay || day.minEl > SC.SUNRISE_ELEV;

    var riseVal = SC.formatTime(day.sunrise, hour12);
    var riseSub = day.sunrise !== null ? relTime(day.sunrise, nowMs)
      : (staysUp ? "Sun stays above the horizon" : (day.polarNight ? "Polar night" : "No sunrise today"));

    var setVal = SC.formatTime(day.sunset, hour12);
    var setSub = day.sunset !== null ? relTime(day.sunset, nowMs)
      : (staysUp ? "Sun stays above the horizon" : (day.polarNight ? "Polar night" : "No sunset today"));

    var noonVal = SC.formatTime(day.solarNoon, hour12);
    var noonAbs = Math.abs(day.solarNoonEl).toFixed(1) + "\u00b0";
    var noonSub = (day.solarNoonEl >= 0
      ? noonAbs + " high \u00b7 "
      : "peaks at \u2212" + noonAbs + ", below the horizon \u00b7 ") + relTime(day.solarNoon, nowMs);

    var lenVal, lenSub;
    if (day.polarDay) {
      lenVal = SC.formatDuration(day.durationMs);
      lenSub = "Midnight sun \u00b7 sun stays up";
    } else if (day.polarNight) {
      lenVal = "0 h 00 m";
      lenSub = "Polar night \u00b7 sun stays down";
    } else if (day.dayLengthMs === null) {
      lenVal = "\u2014";
      lenSub = "No single daylight window";
    } else {
      lenVal = SC.formatDuration(day.dayLengthMs);
      if (prevDay.dayLengthMs === null) {
        lenSub = "vs yesterday: \u2014";
      } else {
        var diff = day.dayLengthMs - prevDay.dayLengthMs;
        var mins = Math.round(diff / 60000);
        if (mins === 0) lenSub = "about the same as yesterday";
        else lenSub = (diff > 0 ? "+" : "\u2212") + SC.formatDuration(Math.abs(diff)) + " vs yesterday";
      }
    }

    $("#sun-stats").innerHTML =
      statCard("Sunrise", riseVal, riseSub, true) +
      statCard("Sunset", setVal, setSub, false) +
      statCard("Solar noon", noonVal, noonSub, false) +
      statCard("Day length", lenVal, lenSub, false);
  }

  /* ------------------------------------------------------------ light card */

  function lightRow(dot, name, time, isSun) {
    var none = time === "\u2014";
    return '<div class="light-row' + (isSun && !none ? " sun" : "") + (none ? " none" : "") + '">' +
      '<span class="light-name"><span class="dot ' + dot + '"></span>' + name + "</span>" +
      '<span class="light-time">' + esc(time) + "</span></div>";
  }

  function renderLight() {
    var isToday = state.dayOffset === 0;
    var day = isToday ? state.days.today : state.days.tomorrow;
    var h12 = state.prefs.hour12;
    function t(ms) { return SC.formatTime(ms, h12); }
    function rng(w) { return w ? SC.formatTimeRange(w.start, w.end, h12) : "\u2014"; }

    var morningGolden = day.goldenMorning
      ? { name: "Golden hour", time: rng(day.goldenMorning) }
      : (day.softLight ? { name: "Soft light", time: rng(day.softLight) } : { name: "Golden hour", time: "\u2014" });
    var eveningGolden = day.goldenEvening
      ? { name: "Golden hour", time: rng(day.goldenEvening) }
      : { name: "Golden hour", time: "\u2014" };

    var html = '<div class="light-cols">';
    html += '<div class="light-group"><p class="group-title">Morning</p>';
    html += lightRow("dot-twilight", "First light", t(day.civilDawn), false);
    html += lightRow("dot-blue", "Blue hour", rng(day.blueMorning), false);
    html += lightRow("dot-day", "Sunrise", t(day.sunrise), true);
    html += lightRow("dot-gold", morningGolden.name, morningGolden.time, false);
    html += "</div>";
    html += '<div class="light-group"><p class="group-title">Evening</p>';
    html += lightRow("dot-gold", eveningGolden.name, eveningGolden.time, false);
    html += lightRow("dot-day", "Sunset", t(day.sunset), true);
    html += lightRow("dot-blue", "Blue hour", rng(day.blueEvening), false);
    html += lightRow("dot-twilight", "Last light", t(day.civilDusk), false);
    html += "</div></div>";

    html += '<div class="twilight-block"><p class="group-title">Twilight</p>';
    html += '<div class="tw-row tw-head"><span>Stage</span><span>Dawn</span><span>Dusk</span></div>';
    html += '<div class="tw-row"><span class="tw-label">Civil</span><span>' + esc(t(day.civilDawn)) + "</span><span>" + esc(t(day.civilDusk)) + "</span></div>";
    html += '<div class="tw-row"><span class="tw-label">Nautical</span><span>' + esc(t(day.nauticalDawn)) + "</span><span>" + esc(t(day.nauticalDusk)) + "</span></div>";
    html += '<div class="tw-row"><span class="tw-label">Astronomical</span><span>' + esc(t(day.astroDawn)) + "</span><span>" + esc(t(day.astroDusk)) + "</span></div>";
    html += "</div>";

    $("#light-body").innerHTML = html;
  }

  /* ------------------------------------------------------------- moon card */

  function renderMoon() {
    var isToday = state.dayOffset === 0;
    var day = isToday ? state.days.today : state.days.tomorrow;
    var ref = isToday ? Date.now() : (day.solarNoon !== null ? day.solarNoon : day.startMs + 12 * 3600000);
    var m = SC.moonInfo(ref);
    var h12 = state.prefs.hour12;
    var pct = Math.round(m.illumination);
    var aria = "Moon: " + m.name + ", " + pct + "% lit";
    var path = SC.moonLitPath(m.phase, 50, 50, 40);
    var svg = '<svg viewBox="0 0 100 100" role="img" aria-label="' + esc(aria) + '">' +
      '<circle cx="50" cy="50" r="40" fill="#332e29"/>' +
      (path ? '<path d="' + path + '" fill="#f5d27b"/>' : "") +
      '<circle cx="50" cy="50" r="40" fill="none" stroke="rgba(26,23,20,0.18)" stroke-width="1.5"/></svg>';
    $("#moon-art").innerHTML = svg;
    $("#moon-name").textContent = m.name;
    $("#moon-illum").textContent = pct + "% lit";
    $("#moon-age").textContent = "Age " + m.ageDays.toFixed(1) + " days \u00b7 " + (m.waxing ? "waxing" : "waning");
    $("#moon-bar-fill").style.width = Math.max(0, Math.min(100, m.illumination)).toFixed(1) + "%";
    $("#moon-new").textContent = SC.formatDateTimeShort(m.nextNew, h12);
    $("#moon-full").textContent = SC.formatDateTimeShort(m.nextFull, h12);
  }

  /* ------------------------------------------------------------------ tick */

  function renderAll() {
    renderLocation();
    renderSun();
    renderLight();
    renderMoon();
    syncToggles();
  }

  function tick() {
    if (document.hidden) return;
    var now = new Date();
    if (dateKey(now) !== state.todayKey) {
      recomputeDays(now);
      renderAll();
      return;
    }
    if (state.dayOffset === 0) renderSun();
  }

  /* --------------------------------------------------------------- routing */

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
      ? "How Sun Clock works"
      : "Sun Clock \u2014 sunrise, sunset, golden hour & moon";
    window.scrollTo(0, 0);
  }

  /* ---------------------------------------------------------------- events */

  function bind() {
    $("#city-form").addEventListener("submit", doCitySearch);
    $("#zip-form").addEventListener("submit", doZipLookup);

    $("#city-input").addEventListener("input", clearLocError);
    $("#zip-input").addEventListener("input", clearLocError);

    $("#day-seg").addEventListener("click", function (ev) {
      var btn = ev.target.closest ? ev.target.closest("[data-day]") : null;
      if (!btn) return;
      var v = Number(btn.getAttribute("data-day"));
      if (v !== 0 && v !== 1) return;
      if (state.dayOffset === v) return;
      state.dayOffset = v;
      syncToggles();
      renderSun();
      renderLight();
      renderMoon();
    });

    $("#fmt-seg").addEventListener("click", function (ev) {
      var btn = ev.target.closest ? ev.target.closest("[data-hour12]") : null;
      if (!btn) return;
      var want = btn.getAttribute("data-hour12") === "1";
      if (state.prefs.hour12 === want) return;
      state.prefs.hour12 = want;
      SC.writePrefs(state.prefs);
      syncToggles();
      renderSun();
      renderLight();
      renderMoon();
    });

    $("#loc-results").addEventListener("click", function (ev) {
      var btn = ev.target.closest ? ev.target.closest("[data-idx]") : null;
      if (!btn) return;
      var i = Number(btn.getAttribute("data-idx"));
      var loc = state.results[i];
      if (!loc) return;
      setLocation(loc, loc.zip || "");
    });

    window.addEventListener("hashchange", route);
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) tick();
    });
    var resizeTimer = null;
    window.addEventListener("resize", function () {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(renderSun, 120);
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

  /* ------------------------------------------------------------------ boot */

  function boot() {
    state.prefs = SC.readPrefs() || SC.defaultValue();
    SC.writePrefs(state.prefs);
    recomputeDays();
    bind();
    renderAll();
    route();
    registerWorker();
    state.timer = setInterval(tick, 10000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
