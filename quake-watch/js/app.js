/* Quake Watch - application shell.
 *
 * Hash routing (#/, #/about), location lookup, per-window localStorage feed
 * cache with stale-while-revalidate, and one rendered list. No framework;
 * explicit render functions are easier to audit than a template layer for an
 * app this size.
 */

(function () {
  "use strict";

  var QW = window.QW;

  var state = {
    place: null,
    win: "day",
    sort: "strongest",
    radius: "any",
    minMag: "any",
    formOpen: true,
    feed: {},
    error: {},
    lookingUp: false,
    geolocating: false
  };

  var inflight = {};
  var toastTimer = null;
  var geoRequest = 0;
  var geoWatch = null;

  function endGeoWait() {
    if (geoWatch) {
      clearTimeout(geoWatch);
      geoWatch = null;
    }
  }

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

  function fmtKm(km) {
    if (km === null || km === undefined || !isFinite(Number(km))) return "\u2014";
    var n = Number(km);
    if (n < 10) return (Math.round(n * 10) / 10).toLocaleString("en-US", { maximumFractionDigits: 1 }) + " km";
    return Math.round(n).toLocaleString("en-US") + " km";
  }

  function fmtDepth(km) {
    var n = Math.abs(Number(km));
    if (n < 10) return (Math.round(n * 10) / 10).toLocaleString("en-US", { maximumFractionDigits: 1 }) + " km";
    return Math.round(n).toLocaleString("en-US") + " km";
  }

  function clock(ts) {
    if (!ts) return "";
    try {
      return new Date(ts).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
    } catch (e) {
      return "";
    }
  }

  function clockUTC(ts) {
    if (!ts) return "";
    try {
      return new Date(ts).toLocaleTimeString("en-US", {
        hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, timeZone: "UTC"
      });
    } catch (e) {
      return "";
    }
  }

  function stamp(ts) {
    if (!ts) return "";
    try {
      return new Date(ts).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    } catch (e) {
      return "";
    }
  }

  function fullTime(ts) {
    if (!ts) return "";
    try {
      return new Date(ts).toLocaleString("en-US", {
        weekday: "short", month: "short", day: "numeric",
        hour: "numeric", minute: "2-digit", second: "2-digit"
      });
    } catch (e) {
      return "";
    }
  }

  function coords(place) {
    if (!place) return "";
    return Number(place.lat).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) +
      ", " + Number(place.lon).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  /* "Your location" reads fine as a label, but "from your location" reads
   * better mid-sentence. */
  function placeInSentence(place) {
    if (!place) return "";
    return place.kind === "geo" ? "your location" : QW.placeLabel(place);
  }

  function messageFor(err) {
    if (err && err.message) return err.message;
    return "Something went wrong. Try again.";
  }

  function savePrefs() {
    QW.savePrefs({ window: state.win, sort: state.sort, radius: state.radius, minMag: state.minMag });
  }

  /* -------------------------------------------------------------- location */

  function locationNote() {
    if (!state.place) return "";
    if (state.place.kind === "geo") {
      return "Straight-line distances from your device location (" + coords(state.place) + ").";
    }
    var src = state.place.source === "built-in" ? "Built-in ZIP centroid" : "ZIP centroid";
    return src + " \u00b7 straight-line distances, approximate.";
  }

  function syncControls() {
    $$(".seg-btn").forEach(function (btn) {
      var pressed = false;
      if (btn.hasAttribute("data-window")) pressed = btn.getAttribute("data-window") === state.win;
      else if (btn.hasAttribute("data-radius")) pressed = btn.getAttribute("data-radius") === state.radius;
      else if (btn.hasAttribute("data-minmag")) pressed = btn.getAttribute("data-minmag") === state.minMag;
      else if (btn.hasAttribute("data-sort")) pressed = btn.getAttribute("data-sort") === state.sort;
      btn.setAttribute("aria-pressed", pressed ? "true" : "false");
    });
  }

  function renderLocation() {
    var hasPlace = !!state.place;
    var compact = hasPlace && !state.formOpen;
    var cur = state.feed[state.win];

    $("#location-card").classList.toggle("compact", compact);
    $("#location-summary").hidden = !compact;
    $("#zip-form").hidden = compact;
    $("#loc-hint").hidden = compact;

    $("#place-label").textContent = hasPlace ? QW.placeLabel(state.place) : "";
    $("#loc-note").textContent = compact ? locationNote() : "";

    var zipSubmit = $("#zip-submit");
    zipSubmit.disabled = state.lookingUp;
    zipSubmit.textContent = state.lookingUp ? "Looking up\u2026" : "Set location";

    var geo = $("#geo-btn");
    geo.disabled = state.geolocating || state.lookingUp;
    geo.textContent = state.geolocating ? "Locating\u2026" : "Use my location";

    var clear = $("#clear-place-btn");
    clear.hidden = !hasPlace;

    var busy = !!(cur && (cur.refreshing || cur.loading));
    ["#refresh-btn", "#feed-refresh-btn"].forEach(function (id) {
      var btn = $(id);
      if (!btn) return;
      btn.disabled = busy;
      btn.textContent = busy ? "Refreshing\u2026" : "Refresh";
    });

    $("#radius-group").hidden = !hasPlace;
    var nearestBtn = $('.seg-btn[data-sort="nearest"]');
    if (nearestBtn) nearestBtn.hidden = !hasPlace;

    syncControls();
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
    var hadPlace = !!state.place;
    state.place = place;
    state.formOpen = false;
    if (!hadPlace && state.sort === "strongest") state.sort = "nearest";
    if (!hadPlace) state.radius = "any";
    QW.savePlace(place);
    savePrefs();
    $("#zip-input").value = place.zip || "";
    $("#loc-error").hidden = true;
    renderLocation();
    renderResults();
  }

  function clearPlace() {
    state.place = null;
    state.formOpen = true;
    state.radius = "any";
    if (state.sort === "nearest") state.sort = "strongest";
    QW.savePlace(null);
    savePrefs();
    $("#zip-input").value = "";
    $("#loc-error").hidden = true;
    renderLocation();
    renderResults();
    var input = $("#zip-input");
    if (input) input.focus();
  }

  function submitZip() {
    var input = $("#zip-input");
    var value = String(input.value || "").trim();
    $("#loc-error").hidden = true;
    state.lookingUp = true;
    renderLocation();

    QW.lookupZip(value).then(function (place) {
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
    if (state.geolocating) return;

    var token = ++geoRequest;
    state.geolocating = true;
    $("#loc-error").hidden = true;
    renderLocation();

    /* A pending permission prompt can hold the callback for longer than the
     * geolocation timeout, so release the button on our own timer too. */
    endGeoWait();
    geoWatch = setTimeout(function () {
      if (token !== geoRequest) return;
      geoRequest++;
      geoWatch = null;
      state.geolocating = false;
      renderLocation();
      showFormError("Location took too long. Enter a ZIP code instead.");
    }, 15000);

    navigator.geolocation.getCurrentPosition(function (pos) {
      if (token !== geoRequest) return;
      endGeoWait();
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
      if (token !== geoRequest) return;
      endGeoWait();
      state.geolocating = false;
      renderLocation();
      var msg;
      if (err && err.code === 1) msg = "Location permission was denied. Enter a ZIP code instead.";
      else if (err && err.code === 2) msg = "Your location is not available right now. Enter a ZIP code instead.";
      else msg = "Location took too long. Enter a ZIP code instead.";
      showFormError(msg);
    }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 5 * 60 * 1000 });
  }

  /* ------------------------------------------------------------------ feed */

  function loadFeed(win, opts) {
    opts = opts || {};
    var cur = state.feed[win];

    if (!cur) {
      var cached = QW.getCachedFeed(win);
      if (cached) {
        cur = state.feed[win] = {
          events: cached.events,
          generated: cached.generated,
          savedAt: cached.savedAt,
          age: cached.age,
          stale: cached.age > QW.TTL,
          refreshing: false,
          refreshFailed: false,
          loading: false
        };
        state.error[win] = null;
        if (!opts.force && !cur.stale) return;
      }
    }

    if (cur && (cur.refreshing || cur.loading)) return;
    if (cur && !cur.stale && !opts.force && !state.error[win]) return;

    var token = (inflight[win] || 0) + 1;
    inflight[win] = token;
    state.error[win] = null;

    if (!state.feed[win]) {
      state.feed[win] = {
        events: null, generated: 0, savedAt: 0, age: 0,
        stale: false, refreshing: false, refreshFailed: false, loading: true
      };
    } else {
      state.feed[win].refreshing = true;
    }

    renderLocation();
    if (win === state.win) renderResults();

    QW.fetchFeed(win).then(function (data) {
      if (inflight[win] !== token) return;
      QW.saveFeed(win, data);
      state.feed[win] = {
        events: data.events,
        generated: data.generated,
        savedAt: Date.now(),
        age: 0,
        stale: false,
        refreshing: false,
        refreshFailed: false,
        loading: false
      };
      state.error[win] = null;
    }).catch(function (err) {
      if (inflight[win] !== token) return;
      var f = state.feed[win];
      if (f && f.events) {
        f.refreshing = false;
        f.loading = false;
        f.refreshFailed = true;
        f.stale = true;
        if (win === state.win) {
          toast("Could not refresh. Showing the feed saved at " + clock(f.savedAt) + ".");
        }
      } else {
        delete state.feed[win];
        state.error[win] = err;
      }
    }).then(function () {
      if (inflight[win] !== token) return;
      renderLocation();
      if (win === state.win) renderResults();
    });
  }

  function refresh() {
    var f = state.feed[state.win];
    if (f && (f.refreshing || f.loading)) return;
    loadFeed(state.win, { force: true });
  }

  /* --------------------------------------------------------------- results */

  function computeResults() {
    var f = state.feed[state.win];
    var all = (f && f.events) || [];
    var place = state.place;
    var minMag = state.minMag === "any" ? null : Number(state.minMag);
    var radius = place && state.radius !== "any" ? Number(state.radius) : null;

    var list = [];
    for (var i = 0; i < all.length; i++) {
      var ev = all[i];
      if (minMag !== null && (ev.mag === null || ev.mag < minMag)) continue;

      var d = null;
      var dir = "";
      if (place) {
        d = QW.haversineKm(place.lat, place.lon, ev.lat, ev.lon);
        if (d >= 1) dir = QW.compass(place.lat, place.lon, ev.lat, ev.lon);
      }
      if (radius !== null && (d === null || d > radius)) continue;

      list.push({ ev: ev, dist: d, dir: dir });
    }

    if (state.sort === "nearest" && place) {
      list.sort(function (a, b) {
        return (a.dist - b.dist) || (b.ev.time - a.ev.time);
      });
    } else if (state.sort === "newest") {
      list.sort(function (a, b) {
        return (b.ev.time - a.ev.time) || ((b.ev.mag === null ? -99 : b.ev.mag) - (a.ev.mag === null ? -99 : a.ev.mag));
      });
    } else {
      list.sort(function (a, b) {
        var am = a.ev.mag === null ? -99 : a.ev.mag;
        var bm = b.ev.mag === null ? -99 : b.ev.mag;
        return (bm - am) || (b.ev.time - a.ev.time);
      });
    }

    return { list: list, total: all.length, minMag: minMag, radius: radius };
  }

  function stat(label, value, sub, cls, title) {
    return (
      '<div class="stat ' + esc(cls || "") + '"' + (title ? ' title="' + esc(title) + '"' : "") + ">" +
        '<span class="stat-label">' + esc(label) + "</span>" +
        '<span class="stat-value">' + esc(value) + "</span>" +
        '<span class="stat-sub">' + esc(sub) + "</span>" +
      "</div>"
    );
  }

  var WAVE_SVG =
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1 9.5c1.3 0 1.3-1.5 2.6-1.5s1.3 1.5 2.6 1.5 1.3-1.5 2.6-1.5 1.3 1.5 2.6 1.5 1.3-1.5 2.6-1.5" ' +
    'fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';

  function pagerTitle(alert) {
    var meaning = {
      green: "little or no estimated losses",
      yellow: "local losses possible",
      orange: "regional losses possible",
      red: "national or international losses possible"
    }[alert] || "";
    return "USGS PAGER alert level: " + meaning + ". PAGER estimates likely economic losses and fatalities; it is not a warning for your location.";
  }

  function pagerLabel(alert) {
    return alert.charAt(0).toUpperCase() + alert.slice(1);
  }

  function eventCard(item, place) {
    var ev = item.ev;
    var info = QW.magInfo(ev.mag);
    var magText = ev.mag === null ? "?" : ev.mag.toFixed(1);
    var now = Date.now();

    var flags = "";
    if (ev.alert) {
      flags += '<span class="flag pager-' + esc(ev.alert) + '" title="' + esc(pagerTitle(ev.alert)) + '">PAGER ' + esc(pagerLabel(ev.alert)) + "</span>";
    }
    if (ev.tsunami === 1) {
      flags += '<span class="flag tsunami" title="USGS tsunami flag: a tsunami is possible in this region. This is not a warning for your coast. Check tsunami.gov.">' +
        WAVE_SVG + "Tsunami flag</span>";
    }

    var meta = "";
    meta += '<li title="' + esc(fullTime(ev.time)) + '"><b>' + esc(QW.timeAgo(ev.time, now)) + "</b><span>" + esc(clock(ev.time)) + " local</span></li>";
    if (place && item.dist !== null) {
      meta += '<li class="dist" title="Straight-line distance from ' + esc(placeInSentence(place)) + '"><b>' +
        esc(fmtKm(item.dist) + (item.dir ? " " + item.dir : "")) + "</b><span>away</span></li>";
    }
    if (ev.depth !== null) {
      meta += "<li><span>Depth</span><b>" + esc(fmtDepth(ev.depth)) + "</b></li>";
    }
    if (ev.felt !== null && ev.felt > 0) {
      meta += "<li><span>Felt reports</span><b>" + esc(fmtInt(ev.felt)) + "</b></li>";
    }

    return (
      '<article class="quake-item tone-' + info.key + '">' +
        '<div class="mag-badge" aria-hidden="true">' +
          '<span class="mag-num">' + esc(magText) + "</span>" +
          '<span class="mag-label">' + esc(info.label) + "</span>" +
        "</div>" +
        '<div class="quake-body">' +
          '<div class="quake-top">' +
            "<h3>" + esc(ev.place) + "</h3>" +
            (flags ? '<div class="quake-flags">' + flags + "</div>" : "") +
          "</div>" +
          '<ul class="quake-meta" aria-label="Magnitude ' + esc(magText) + ", " + esc(info.label) + '">' + meta + "</ul>" +
          '<div class="quake-foot">' +
            '<span class="quake-id">' + esc(ev.id) + "</span>" +
            '<a class="quake-link" href="' + esc(ev.url) + '" target="_blank" rel="noopener">USGS event page <span aria-hidden="true">\u2197</span></a>' +
          "</div>" +
        "</div>" +
      "</article>"
    );
  }

  function skeletonState() {
    return (
      '<div aria-busy="true" aria-label="Loading the earthquake feed">' +
        '<div class="skel" style="height:92px"></div>' +
        '<div class="skel"></div>' +
        '<div class="skel"></div>' +
        '<p class="small muted" style="text-align:center">Reading the USGS feed\u2026</p>' +
      "</div>"
    );
  }

  function errorState(err) {
    var offline = !navigator.onLine;
    var title = offline ? "You are offline" : "Could not load the earthquake feed";
    var body = offline
      ? "The feed needs a connection. Once you have loaded it, the last saved feed opens here even offline."
      : messageFor(err);
    return (
      '<div class="state"><h2>' + esc(title) + "</h2>" +
      "<p>" + esc(body) + "</p>" +
      '<div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center">' +
        '<button class="btn btn-small" type="button" data-retry>Try again</button>' +
      "</div></div>"
    );
  }

  function emptyState(res) {
    var filtersOn = state.minMag !== "any" || res.radius !== null;
    var place = state.place;
    var mText = state.minMag === "any" ? "M2.5+" : "M" + state.minMag + "+";
    var body;
    if (res.radius !== null) {
      body = "Nothing at " + mText + " within " + fmtKm(res.radius) + " of " + placeInSentence(place) + " in " +
        (state.win === "day" ? "the past day" : "the past 7 days") + ". Try a wider radius, a lower minimum size, or a longer window.";
    } else if (filtersOn) {
      body = "No earthquakes in the feed match these filters. Lower the minimum size or reset the filters.";
    } else if (state.win === "day") {
      body = "USGS returned an empty feed for the past day. That is unusual; try the past week or refresh.";
    } else {
      body = "USGS returned an empty feed for the past 7 days. Try refreshing in a moment.";
    }

    var buttons = "";
    if (filtersOn) {
      buttons += '<button class="btn btn-small" type="button" data-reset-filters>Reset filters</button>';
    }
    if (state.win === "day") {
      buttons += '<button class="btn btn-ghost btn-small" type="button" data-goto-window="week">Show past week</button>';
    } else if (res.radius !== null) {
      buttons += '<button class="btn btn-ghost btn-small" type="button" data-goto-window="day">Show past day</button>';
    }

    return (
      '<div class="state"><h2>No earthquakes match these filters</h2>' +
      "<p>" + esc(body) + "</p>" +
      (buttons ? '<div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center">' + buttons + "</div>" : "") +
      "</div>"
    );
  }

  function renderResults() {
    var staleRoot = $("#stale-root");
    var card = $("#summary-card");
    var root = $("#list-root");
    var f = state.feed[state.win];
    var err = state.error[state.win];

    staleRoot.innerHTML = "";

    if (!f || !f.events) {
      card.hidden = true;
      if (err) root.innerHTML = errorState(err);
      else root.innerHTML = skeletonState();
      return;
    }

    var res = computeResults();
    var place = state.place;
    var label = placeInSentence(place);

    if (f.refreshFailed || f.stale) {
      var leadText;
      if (f.refreshFailed) leadText = navigator.onLine ? "Could not refresh." : "You are offline.";
      else if (f.refreshing) leadText = "Checking for a newer feed\u2026";
      else leadText = "Showing a saved feed.";
      staleRoot.innerHTML =
        '<div class="stale-banner" role="status">' +
          "<span><b>" + esc(leadText) + "</b> Saved " + esc(stamp(f.savedAt)) + ". USGS may have newer events.</span>" +
          '<button class="btn btn-ghost btn-small" type="button" data-refresh' + (f.refreshing ? " disabled" : "") + ">" +
          (f.refreshing ? "Refreshing\u2026" : "Refresh") + "</button>" +
        "</div>";
    }

    /* ---------------------------------------------------------- summary */

    var mText = state.minMag === "any" ? "M2.5+" : "M" + state.minMag + "+";
    var when = state.win === "day" ? "the past day" : "the past 7 days";
    var n = res.list.length;
    var noun = n === 1 ? "earthquake" : "earthquakes";
    var lead;

    if (place && res.radius !== null) {
      lead = n === 0
        ? "No " + mText + " earthquakes within " + fmtKm(res.radius) + " of " + label + " in " + when + "."
        : n.toLocaleString("en-US") + " " + mText + " " + noun + " within " + fmtKm(res.radius) + " of " + label + " in " + when + ".";
    } else if (place) {
      lead = n === 0
        ? "No " + mText + " earthquakes in " + when + " match these filters."
        : n.toLocaleString("en-US") + " " + mText + " " + noun + " in " + when + ", with distances from " + label + ".";
    } else {
      lead = n === 0
        ? "No " + mText + " earthquakes in " + when + " match these filters."
        : n.toLocaleString("en-US") + " " + mText + " " + noun + " worldwide in " + when + ".";
    }

    var largest = null;
    var closest = null;
    var feltTotal = 0;
    var feltEvents = 0;
    var tsunamiCount = 0;

    res.list.forEach(function (item) {
      var ev = item.ev;
      if (ev.mag !== null && (!largest || ev.mag > largest.mag)) largest = ev;
      if (item.dist !== null && (!closest || item.dist < closest.dist)) closest = item;
      if (ev.felt !== null && ev.felt > 0) {
        feltTotal += ev.felt;
        feltEvents++;
      }
      if (ev.tsunami === 1) tsunamiCount++;
    });

    var statsHtml = "";
    if (largest) {
      statsHtml += stat(
        "Largest",
        "M" + largest.mag.toFixed(1),
        QW.magInfo(largest.mag).label + (largest.depth !== null ? " \u00b7 " + fmtDepth(largest.depth) + " deep" : ""),
        "largest",
        largest.place
      );
    } else {
      statsHtml += stat("Largest", "\u2014", "none in this list", "quiet");
    }

    if (place) {
      if (closest) {
        var csub = (closest.dir ? closest.dir + " \u00b7 " : "") + closest.ev.place;
        statsHtml += stat("Closest", fmtKm(closest.dist), csub, "closest", csub);
      } else {
        statsHtml += stat("Closest", "\u2014", "none within the filters", "quiet");
      }
    }

    statsHtml += stat("Shown", fmtInt(n), n === res.total ? "all in the feed" : "of " + fmtInt(res.total) + " in the feed", n ? "" : "quiet");
    statsHtml += stat(
      "Felt reports",
      fmtInt(feltTotal),
      feltEvents ? "across " + feltEvents + " " + (feltEvents === 1 ? "event" : "events") : "none reported yet",
      feltTotal > 0 ? "felt" : "quiet",
      "Total public Did You Feel It? reports for the earthquakes in this list."
    );
    statsHtml += stat(
      "Tsunami flags",
      fmtInt(tsunamiCount),
      tsunamiCount ? "not a warning" : "none in this list",
      tsunamiCount ? "warn" : "quiet",
      "USGS tsunami flag on " + tsunamiCount + " of the events in this list. A flag is not a tsunami warning; check tsunami.gov."
    );

    card.hidden = false;
    $("#result-lead").textContent = lead;
    $("#stats").innerHTML = statsHtml;
    $("#feed-status").textContent =
      "USGS feed generated " + clockUTC(f.generated) + " UTC \u00b7 fetched " + stamp(f.savedAt) +
      (f.stale ? " (saved copy)" : "") + " \u00b7 cached on this device for 2 minutes";

    /* ------------------------------------------------------------- list */

    if (!res.list.length) {
      root.innerHTML = emptyState(res);
      return;
    }

    var html = '<div class="quake-list">';
    for (var i = 0; i < res.list.length; i++) {
      html += eventCard(res.list[i], place);
    }
    html += "</div>";
    root.innerHTML = html;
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

    show("view-home");
    renderLocation();
    loadFeed(state.win, {});
    renderResults();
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

  function onSegment(btn) {
    if (btn.hasAttribute("data-window")) {
      var w = btn.getAttribute("data-window");
      if (w !== "day" && w !== "week") return;
      if (w === state.win) return;
      state.win = w;
      savePrefs();
      loadFeed(state.win, {});
      renderLocation();
      renderResults();
    } else if (btn.hasAttribute("data-radius")) {
      state.radius = btn.getAttribute("data-radius");
      savePrefs();
      renderResults();
      syncControls();
    } else if (btn.hasAttribute("data-minmag")) {
      state.minMag = btn.getAttribute("data-minmag");
      savePrefs();
      renderResults();
      syncControls();
    } else if (btn.hasAttribute("data-sort")) {
      var s = btn.getAttribute("data-sort");
      if (s === "nearest" && !state.place) return;
      state.sort = s;
      savePrefs();
      renderResults();
      syncControls();
    }
  }

  function bind() {
    $("#zip-form").addEventListener("submit", function (e) {
      e.preventDefault();
      submitZip();
    });

    $("#geo-btn").addEventListener("click", locate);
    $("#refresh-btn").addEventListener("click", refresh);
    $("#feed-refresh-btn").addEventListener("click", refresh);
    $("#change-btn").addEventListener("click", showForm);
    $("#clear-place-btn").addEventListener("click", clearPlace);

    $("#zip-input").addEventListener("input", function () {
      $("#loc-error").hidden = true;
    });

    $$(".controls-card .seg-btn").forEach(function (btn) {
      btn.addEventListener("click", function () { onSegment(btn); });
    });

    document.addEventListener("click", function (e) {
      var target = e.target && e.target.closest ? e.target : null;
      var el = target ? target.closest("[data-refresh],[data-retry],[data-reset-filters],[data-goto-window]") : null;
      if (!el) return;

      if (el.hasAttribute("data-refresh")) {
        e.preventDefault();
        refresh();
      } else if (el.hasAttribute("data-retry")) {
        e.preventDefault();
        loadFeed(state.win, { force: true });
      } else if (el.hasAttribute("data-reset-filters")) {
        e.preventDefault();
        state.radius = "any";
        state.minMag = "any";
        savePrefs();
        renderLocation();
        renderResults();
      } else if (el.hasAttribute("data-goto-window")) {
        e.preventDefault();
        var w = el.getAttribute("data-goto-window");
        if (w !== "day" && w !== "week") return;
        if (w === state.win) return;
        state.win = w;
        savePrefs();
        loadFeed(state.win, {});
        renderLocation();
        renderResults();
      }
    });

    window.addEventListener("hashchange", route);

    window.addEventListener("offline", function () {
      toast("You are offline. The last saved feed still opens.");
    });

    window.addEventListener("online", function () {
      var f = state.feed[state.win];
      if (f && f.events && f.stale && !f.refreshing) {
        toast("Back online. Checking for a newer feed\u2026");
        loadFeed(state.win, {});
      }
    });

    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState !== "visible") return;
      var f = state.feed[state.win];
      if (!f || !f.events) return;
      if (f.stale && !f.refreshing) loadFeed(state.win, {});
    });
  }

  function boot() {
    bind();

    var prefs = QW.loadPrefs();
    state.win = prefs.window;
    state.sort = prefs.sort;
    state.radius = prefs.radius;
    state.minMag = prefs.minMag;

    state.place = QW.loadPlace();
    if (state.place) {
      $("#zip-input").value = state.place.zip || "";
    } else {
      if (state.sort === "nearest") state.sort = "strongest";
      state.radius = "any";
    }
    state.formOpen = !state.place;

    route();
    registerWorker();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
