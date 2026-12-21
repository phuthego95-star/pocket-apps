/* Air Brief — application shell.
 *
 * Hash routing (#/, #/about), location lookup, a 20-minute localStorage cache,
 * and one rendered brief. No framework; explicit render functions are easier
 * to audit than a template layer for an app this size.
 */

(function () {
  "use strict";

  var AB = window.AB;

  var state = {
    place: null,
    brief: null,
    stale: false,
    loading: false,
    refreshing: false,
    refreshFailed: false,
    lookingUp: false,
    geolocating: false,
    error: null,
    formOpen: true
  };

  var requestId = 0;
  var toastTimer = null;

  /* --------------------------------------------------------------- helpers */

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function toast(message) {
    var el = $("#toast");
    if (!el) return;
    el.textContent = message;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, 4200);
  }

  function show(id) {
    $$("main > section").forEach(function (s) { s.hidden = s.id !== id; });
  }

  function scrollTop() {
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  function fmtInt(v) {
    if (v === null || v === undefined || !isFinite(Number(v))) return "\u2014";
    return Math.round(Number(v)).toLocaleString("en-US");
  }

  function fmt1(v) {
    if (v === null || v === undefined || !isFinite(Number(v))) return "\u2014";
    return (Math.round(Number(v) * 10) / 10).toLocaleString("en-US", { maximumFractionDigits: 1 });
  }

  function clock(ts) {
    if (!ts) return "";
    try {
      return new Date(ts).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
    } catch (e) {
      return "";
    }
  }

  function coords(place) {
    if (!place) return "";
    return Number(place.lat).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) +
      ", " + Number(place.lon).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function messageFor(err) {
    var code = err && err.code;
    if (code === "invalid_zip") return "Enter a five-digit US ZIP code, for example 90210.";
    if (code === "not_found") return "That ZIP code was not found. Check the five digits and try again.";
    if (code === "timeout") return "The weather service took too long to answer. Try again.";
    if (code === "network") return "Could not reach the weather service. Check your connection and try again.";
    if (code === "bad_response") return "The weather service returned a forecast this app could not read. Try again in a moment.";
    if (code === "bad_coords") return "That location does not have usable coordinates. Enter a ZIP code instead.";
    return (err && err.message) || "Could not load the brief.";
  }

  function average(values) {
    var nums = values.filter(function (v) { return v !== null && v !== undefined && isFinite(Number(v)); }).map(Number);
    if (!nums.length) return null;
    return nums.reduce(function (a, b) { return a + b; }, 0) / nums.length;
  }

  function maximum(values) {
    var nums = values.filter(function (v) { return v !== null && v !== undefined && isFinite(Number(v)); }).map(Number);
    if (!nums.length) return null;
    return Math.max.apply(Math, nums);
  }

  function addDay(dateStr) {
    var d = new Date(String(dateStr) + "T12:00:00");
    if (isNaN(d.getTime())) return "";
    d.setDate(d.getDate() + 1);
    function pad(n) { return (n < 10 ? "0" : "") + n; }
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }

  /* -------------------------------------------------------------- location */

  function renderLocation() {
    var card = $("#location-card");
    var summary = $("#location-summary");
    var form = $("#zip-form");
    var hint = $("#loc-hint");
    var hasPlace = !!state.place;
    var compact = hasPlace && !state.formOpen;

    card.classList.toggle("compact", compact);
    summary.hidden = !compact;
    form.hidden = compact;
    hint.hidden = compact;

    $("#place-label").textContent = hasPlace ? AB.placeLabel(state.place) : "";
    $("#loc-note").textContent = locationNote();

    var refresh = $("#refresh-btn");
    var zipSubmit = $("#zip-submit");
    var geo = $("#geo-btn");
    refresh.disabled = state.loading || state.refreshing;
    refresh.textContent = state.refreshing ? "Refreshing\u2026" : "Refresh";
    zipSubmit.disabled = state.lookingUp || state.loading;
    zipSubmit.textContent = state.lookingUp ? "Looking up\u2026" : "Show the brief";
    geo.disabled = state.geolocating || state.lookingUp;
    geo.textContent = state.geolocating ? "Locating\u2026" : "Use my location";
  }

  function locationNote() {
    if (!state.place) return "";
    if (state.refreshing) return "Refreshing\u2026";
    if (state.brief) {
      var cur = state.brief.data.current || {};
      var bits = [];
      if (cur.time) bits.push("Updated " + AB.formatTime(cur.time) + " local");
      else bits.push("Saved " + clock(state.brief.savedAt));
      if (state.stale) bits.push("saved " + clock(state.brief.savedAt));
      if (state.refreshFailed) bits.push("refresh failed");
      if (state.place.kind === "geo") bits.push(coords(state.place));
      else if (state.place.source === "built-in") bits.push("built-in ZIP");
      return bits.join(" \u00b7 ");
    }
    if (state.loading) return "Loading\u2026";
    if (state.error) return "Could not load";
    return "";
  }

  function showForm() {
    state.formOpen = true;
    renderLocation();
    var input = $("#zip-input");
    if (input) input.focus();
  }

  function showFormError(message) {
    var el = $("#loc-error");
    el.textContent = message;
    el.hidden = false;
    var input = $("#zip-input");
    if (input) input.focus();
  }

  function setPlace(place) {
    state.place = place;
    state.formOpen = false;
    state.brief = null;
    state.stale = false;
    state.refreshFailed = false;
    state.error = null;
    AB.savePlace(place);
    $("#zip-input").value = place.zip || "";
    $("#loc-error").hidden = true;
    renderLocation();
    loadBrief(place, { force: true });
  }

  function submitZip() {
    var input = $("#zip-input");
    var value = String(input.value || "").trim();
    $("#loc-error").hidden = true;
    state.lookingUp = true;
    renderLocation();

    AB.lookupZip(value).then(function (place) {
      state.lookingUp = false;
      setPlace(place);
    }).catch(function (err) {
      state.lookingUp = false;
      renderLocation();
      showFormError(messageFor(err));
    });
  }

  function locate() {
    if (!navigator.geolocation) {
      showFormError("This browser does not offer location. Enter a ZIP code instead.");
      return;
    }
    state.geolocating = true;
    $("#loc-error").hidden = true;
    renderLocation();

    navigator.geolocation.getCurrentPosition(function (pos) {
      state.geolocating = false;
      setPlace({
        kind: "geo",
        zip: "",
        city: "",
        state: "",
        lat: pos.coords.latitude,
        lon: pos.coords.longitude,
        label: "Your location",
        source: "geolocation"
      });
    }, function (err) {
      state.geolocating = false;
      renderLocation();
      var msg;
      if (err && err.code === 1) msg = "Location permission was denied. Enter a ZIP code instead.";
      else if (err && err.code === 2) msg = "Your location is not available right now. Enter a ZIP code instead.";
      else msg = "Location took too long. Enter a ZIP code instead.";
      showFormError(msg);
    }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 5 * 60 * 1000 });
  }

  /* ----------------------------------------------------------------- brief */

  function loadBrief(place, opts) {
    opts = opts || {};
    if (!place) return;
    var my = ++requestId;

    if (!opts.force) {
      var cached = AB.getCachedBrief(place.lat, place.lon);
      if (cached) {
        state.brief = cached;
        state.stale = cached.age > AB.TTL;
        state.loading = false;
        state.refreshing = false;
        state.refreshFailed = false;
        state.error = null;
        renderLocation();
        renderBrief();
        return;
      }
    }

    state.loading = true;
    state.refreshing = !!state.brief;
    state.error = null;
    state.refreshFailed = false;
    renderLocation();
    renderBrief();

    AB.fetchBrief(place.lat, place.lon).then(function (data) {
      if (my !== requestId) return;
      AB.saveBrief(place.lat, place.lon, data);
      state.brief = { data: data, savedAt: Date.now(), age: 0 };
      state.stale = false;
      state.refreshFailed = false;
      state.error = null;
    }).catch(function (err) {
      if (my !== requestId) return;
      if (state.brief) {
        state.refreshFailed = true;
        toast("Could not refresh. Showing the saved brief.");
      } else {
        state.error = err;
      }
    }).then(function () {
      if (my !== requestId) return;
      state.loading = false;
      state.refreshing = false;
      renderLocation();
      renderBrief();
    });
  }

  function refresh() {
    if (!state.place || state.loading) return;
    loadBrief(state.place, { force: true });
  }

  function renderBrief() {
    var root = $("#brief-root");
    if (!state.place) {
      root.innerHTML =
        '<div class="state"><h2>Where are you going outside?</h2>' +
        "<p>Enter a ZIP code above, or let the browser share your location. You will get one verdict for the next hour, " +
        "the next 24 hours of AQI and feels-like temperature, and a look at tomorrow morning.</p></div>";
      return;
    }

    if (!state.brief) {
      if (state.error) {
        root.innerHTML = errorState(state.error);
      } else {
        root.innerHTML = skeletonState();
      }
      return;
    }

    var data = state.brief.data;
    var cur = data.current || {};
    var heat = AB.heatIndex(cur.tempF, cur.humidity);
    if (heat === null) heat = cur.apparentF;

    var verdict = AB.verdict({ aqi: cur.aqi, heatIndex: heat, uv: cur.uv });
    var cat = AB.aqiCategory(cur.aqi);
    var uvCat = AB.uvCategory(cur.uv);
    var pm25Index = AB.pm25SubIndex(cur.pm25);
    /* The note is about particles, so it requires particles that are actually
     * elevated (EPA's 24-hour "sensitive groups" breakpoint, 35.5 µg/m³). A
     * PM2.5 sub-index near the overall AQI is normal in most cities and is not
     * evidence of smoke on its own. */
    var smoke = cur.pm25 !== null && cur.pm25 !== undefined && cur.pm25 >= 35.5;

    var daily = data.daily || [];
    var uvMax = daily[0] && daily[0].uvMax !== null ? daily[0].uvMax : null;

    var html = "";

    if (state.stale || state.refreshFailed) {
      var saved = clock(state.brief.savedAt);
      html +=
        '<div class="stale-banner" role="status">' +
          "<span><b>" + (state.refreshFailed ? "Could not refresh." : "Showing a saved brief.") + "</b> " +
          (saved ? "Saved at " + esc(saved) + ". " : "") +
          "The air may have changed.</span>" +
          '<button class="btn btn-ghost btn-small" type="button" data-refresh>Refresh</button>' +
        "</div>";
    }

    html +=
      '<div class="air-verdict ' + verdict.tone + '">' +
        '<p class="eyebrow">The verdict</p>' +
        "<h1>" + esc(verdict.title) + "</h1>" +
        '<p class="sentence">' + esc(verdict.sentence) + "</p>" +
        (verdict.reasons.length
          ? '<ul class="reasons">' + verdict.reasons.map(function (r) {
              return "<li>" + esc(r) + "</li>";
            }).join("") + "</ul>"
          : "") +
      "</div>" +
      '<p class="updated-line">' +
        "<span><b>Updated</b> " + esc(cur.time ? AB.formatTime(cur.time) + " local" : clock(state.brief.savedAt)) + "</span>" +
        "<span><b>Forecast</b> Open-Meteo</span>" +
        "<span><b>At</b> " + esc(coords(state.place)) + "</span>" +
      "</p>";

    html +=
      '<div class="metric-grid">' +
        metric("US AQI", fmtInt(cur.aqi), "", cat.label, "aq-" + cat.tone) +
        metric("PM2.5", fmt1(cur.pm25), "\u00b5g/m\u00b3", "fine particles", "") +
        metric("Heat index", heat === null ? "\u2014" : fmtInt(heat), "\u00b0F",
          cur.tempF === null || cur.tempF === undefined
            ? "temperature missing"
            : fmtInt(cur.tempF) + "\u00b0F air \u00b7 " + fmtInt(cur.humidity) + "% humidity", "") +
        metric("UV index", fmt1(cur.uv), "", uvCat.label + (uvMax !== null ? " \u00b7 peak " + fmt1(uvMax) + " today" : ""), "aq-" + uvCat.tone) +
      "</div>";

    if (smoke) {
      html +=
        '<p class="smoke-note"><b>Fine particles ' +
        (pm25Index !== null && cur.aqi !== null && pm25Index >= cur.aqi - 10 ? "are driving this verdict." : "are elevated.") +
        "</b> That pattern is consistent with wildfire or wood smoke, but Air Brief cannot detect fires. " +
        "Check your local air district for smoke advisories.</p>";
    }

    html += hourlySection(data);
    html += tomorrowSection(data);
    html += actionsSection();

    html +=
      '<p class="callout">' +
        "<strong>What this is.</strong> A modelled forecast for the point shown, not a measurement from a monitor on your street. " +
        "Air, heat and UV can vary block by block. It is not medical advice, and it cannot see indoor air, pollen or mold. " +
        '<a href="#/about">How the verdict is chosen</a>.' +
      "</p>" +
      '<p class="source-line">Air quality and weather: Open-Meteo. ZIP lookup: zippopotam.us. ' +
      "The brief is cached on this device for 20 minutes.</p>";

    root.innerHTML = html;
  }

  function metric(label, value, unit, sub, tone) {
    return (
      '<div class="metric ' + esc(tone || "") + '">' +
        '<span class="m-label">' + esc(label) + "</span>" +
        '<span class="m-value">' + esc(value) +
          (unit ? '<span class="m-unit">' + esc(unit) + "</span>" : "") +
        "</span>" +
        '<span class="m-sub">' + esc(sub) + "</span>" +
      "</div>"
    );
  }

  function hourlySection(data) {
    var hourly = (data.hourly || []).slice(0, 24);
    if (!hourly.length) return "";

    var html =
      '<div class="section-head"><h2>Next 24 hours</h2><span class="count">AQI \u00b7 feels-like \u00b0F</span></div>' +
      '<div class="hourly-wrap"><div class="hourly">';

    hourly.forEach(function (h, idx) {
      var c = AB.aqiCategory(h.aqi);
      var label = idx === 0 ? "Now" : AB.hourLabel(h.time);
      var title = AB.dayLabel(h.date) + " " + AB.hourLabel(h.time);
      html +=
        '<div class="hour aq-' + esc(c.tone) + (idx === 0 ? " now" : "") + '" title="' + esc(title) + '">' +
          '<span class="h-time">' + esc(label) + "</span>" +
          '<span class="h-aqi">' + (h.aqi === null ? "\u2014" : fmtInt(h.aqi)) + "</span>" +
          '<span class="h-temp">' + (h.apparentF === null ? "\u2014" : fmtInt(h.apparentF) + "\u00b0") + "</span>" +
        "</div>";
    });

    html += "</div></div>";
    return html;
  }

  function tomorrowSection(data) {
    var t = tomorrowOutlook(data);
    if (!t) return "";
    return (
      '<section class="tomorrow ' + t.tone + '">' +
        '<p class="eyebrow">Tomorrow morning</p>' +
        "<h2>" + esc(t.headline) + "</h2>" +
        "<p>" + esc(t.sentence) + "</p>" +
        (t.meta ? '<p class="t-meta">' + esc(t.meta) + "</p>" : "") +
      "</section>"
    );
  }

  function tomorrowOutlook(data) {
    var daily = data.daily || [];
    var cur = data.current || {};
    var today = String(cur.time || "").slice(0, 10);
    var tomorrowDate = (daily[1] && daily[1].date) || (today ? addDay(today) : "");
    if (!tomorrowDate) return null;

    var hourly = data.hourly || [];
    var morning = hourly.filter(function (h) {
      return h.date === tomorrowDate && h.hour >= 6 && h.hour <= 11 && h.aqi !== null;
    });
    var morningAvg = average(morning.map(function (h) { return h.aqi; }));

    var nextHours = hourly.slice(0, 6).filter(function (h) { return h.aqi !== null; });
    var baseline = average(nextHours.map(function (h) { return h.aqi; }));
    if (baseline === null) baseline = cur.aqi;

    var d = daily[1] || null;
    var meta = [];
    if (d) {
      if (d.tempMax !== null && d.tempMax !== undefined) meta.push("High " + fmtInt(d.tempMax) + "\u00b0F");
      if (d.uvMax !== null && d.uvMax !== undefined) meta.push("UV peak " + fmt1(d.uvMax));
    }
    var tomorrowHours = hourly.filter(function (h) { return h.date === tomorrowDate && h.apparentF !== null; });
    var maxApp = maximum(tomorrowHours.map(function (h) { return h.apparentF; }));
    if (d && d.apparentMax !== null && d.apparentMax !== undefined) maxApp = d.apparentMax;
    if (maxApp !== null) meta.push("feels like " + fmtInt(maxApp) + "\u00b0F at the hottest");

    if (morningAvg === null) {
      return {
        tone: "caution",
        headline: "Tomorrow morning is not in the forecast yet",
        sentence: "The two-day forecast does not reach tomorrow morning. Refresh later, or check a local air district.",
        meta: meta.join(" \u00b7 ")
      };
    }

    var diff = baseline === null ? 0 : morningAvg - baseline;
    var headline, tone, sentence;
    if (diff <= -8) {
      headline = "Tomorrow morning looks cleaner";
      tone = "good";
    } else if (diff >= 8) {
      headline = "Tomorrow morning looks worse";
      tone = "bad";
    } else {
      headline = "Tomorrow morning looks about the same";
      tone = "caution";
    }
    sentence = "AQI around " + fmtInt(morningAvg) + " tomorrow morning" +
      (baseline !== null ? ", versus " + fmtInt(baseline) + " for the next few hours today." : ".");
    if (morningAvg > 100) sentence += " It is still above the sensitive-groups threshold.";
    if (maxApp !== null && maxApp >= 90) sentence += " It will also feel like " + fmtInt(maxApp) + "\u00b0F.";

    return { tone: tone, headline: headline, sentence: sentence, meta: meta.join(" \u00b7 ") };
  }

  function actionsSection() {
    return (
      '<div class="btn-row no-print" style="margin: 6px 0 18px">' +
        '<button class="btn btn-ghost" type="button" data-refresh>Refresh the brief</button>' +
        '<button class="btn btn-ghost" type="button" data-change>Change location</button>' +
      "</div>"
    );
  }

  function skeletonState() {
    return (
      '<div class="brief-skeleton" aria-busy="true" aria-label="Loading the brief">' +
        '<div class="skel" style="height: 150px"></div>' +
        '<div class="skel" style="height: 96px"></div>' +
        '<div class="skel" style="height: 74px"></div>' +
        '<div class="skel" style="height: 74px"></div>' +
        '<p class="small muted" style="text-align:center">Reading the forecast\u2026</p>' +
      "</div>"
    );
  }

  function errorState(err) {
    var msg = messageFor(err);
    var offline = !navigator.onLine;
    return (
      '<div class="state"><h2>' + (offline ? "You are offline" : "Could not load the brief") + "</h2>" +
      "<p>" + esc(offline ? "The forecast needs a connection. The last saved brief will appear here once you have loaded one." : msg) + "</p>" +
      '<div class="btn-row" style="justify-content:center">' +
        (state.place ? '<button class="btn btn-small" type="button" data-retry>Try again</button>' : "") +
        '<button class="btn btn-ghost btn-small" type="button" data-change>Enter a ZIP code</button>' +
      "</div></div>"
    );
  }

  /* --------------------------------------------------------------- routing */

  function route() {
    var raw = location.hash.replace(/^#\/?/, "");
    var path = raw.split("?")[0];

    if (path === "about") {
      show("view-about");
      scrollTop();
      return;
    }
    if (path) {
      location.hash = "#/";
      return;
    }

    show("view-today");
    if (!state.place) {
      state.formOpen = true;
      renderLocation();
      renderBrief();
      return;
    }
    if (!state.brief && !state.loading) {
      if (state.error) {
        renderLocation();
        renderBrief();
      } else {
        state.formOpen = false;
        loadBrief(state.place, {});
      }
    } else {
      renderLocation();
      renderBrief();
    }
  }

  /* ------------------------------------------------------------------- boot */

  function registerWorker() {
    if (!("serviceWorker" in navigator)) return;
    var secure =
      location.protocol === "https:" ||
      location.hostname === "localhost" ||
      location.hostname === "127.0.0.1";
    if (!secure) return;
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js").catch(function () {});
    });
  }

  function bind() {
    $("#zip-form").addEventListener("submit", function (e) {
      e.preventDefault();
      submitZip();
    });

    $("#geo-btn").addEventListener("click", locate);
    $("#refresh-btn").addEventListener("click", refresh);
    $("#change-btn").addEventListener("click", showForm);

    $("#zip-input").addEventListener("input", function () {
      $("#loc-error").hidden = true;
    });

    document.addEventListener("click", function (e) {
      var el = e.target.closest("[data-refresh],[data-retry],[data-change]");
      if (!el) return;
      if (el.hasAttribute("data-refresh")) {
        e.preventDefault();
        refresh();
      } else if (el.hasAttribute("data-retry")) {
        e.preventDefault();
        if (state.place) loadBrief(state.place, { force: true });
        else showForm();
      } else if (el.hasAttribute("data-change")) {
        e.preventDefault();
        showForm();
      }
    });

    window.addEventListener("hashchange", route);

    window.addEventListener("offline", function () {
      toast("You are offline. The last saved brief still opens.");
    });
    window.addEventListener("online", function () {
      if (state.stale) toast("Back online. Refresh for the latest brief.");
    });
  }

  function boot() {
    bind();
    state.place = AB.loadPlace();
    state.formOpen = !state.place;
    if (state.place && state.place.zip) $("#zip-input").value = state.place.zip;
    route();
    registerWorker();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
