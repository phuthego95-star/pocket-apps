/* Quake Watch - data access.
 *
 * Two public, keyless endpoints:
 *   - USGS real-time GeoJSON summary feeds (M2.5+ past day, M2.5+ past week)
 *   - zippopotam.us for US ZIP -> place and coordinates
 *
 * Feed responses are cached in localStorage for two minutes and kept for up
 * to seven days so the last feed opens offline. There is no backend, no key,
 * no account and no request that identifies you.
 */

window.QW = window.QW || {};

(function (QW) {
  "use strict";

  var TTL = 2 * 60 * 1000;
  var MAX_STALE = 7 * 24 * 60 * 60 * 1000;
  var ZIP_TTL = 30 * 24 * 60 * 60 * 1000;
  var ZIP_CACHE_PREFIX = "qw.zip.v1.";
  var FEED_CACHE_PREFIX = "qw.feed.v1.";
  var PLACE_KEY = "qw.place.v1";
  var PREFS_KEY = "qw.prefs.v1";

  QW.TTL = TTL;
  QW.MAX_STALE = MAX_STALE;

  QW.FEEDS = {
    day: {
      url: "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson",
      label: "past day"
    },
    week: {
      url: "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_week.geojson",
      label: "past 7 days"
    }
  };

  /* A small built-in list so common ZIPs work even when zippopotam.us is
   * unreachable. Coordinates are the ZIP centroid, good enough for a
   * straight-line distance to an epicentre. */
  QW.FALLBACK_ZIPS = {
    "02108": { city: "Boston", state: "MA", lat: 42.3574, lon: -71.0638 },
    "10001": { city: "New York", state: "NY", lat: 40.7506, lon: -73.9972 },
    "11201": { city: "Brooklyn", state: "NY", lat: 40.6939, lon: -73.9903 },
    "19103": { city: "Philadelphia", state: "PA", lat: 39.9522, lon: -75.1740 },
    "20001": { city: "Washington", state: "DC", lat: 38.9072, lon: -77.0187 },
    "28202": { city: "Charlotte", state: "NC", lat: 35.2271, lon: -80.8431 },
    "30303": { city: "Atlanta", state: "GA", lat: 33.7525, lon: -84.3916 },
    "33101": { city: "Miami", state: "FL", lat: 25.7791, lon: -80.1978 },
    "37203": { city: "Nashville", state: "TN", lat: 36.1563, lon: -86.7918 },
    "43215": { city: "Columbus", state: "OH", lat: 39.9612, lon: -83.0007 },
    "48201": { city: "Detroit", state: "MI", lat: 42.3314, lon: -83.0458 },
    "55401": { city: "Minneapolis", state: "MN", lat: 44.9778, lon: -93.2650 },
    "59718": { city: "Bozeman", state: "MT", lat: 45.6791, lon: -111.1518 },
    "60601": { city: "Chicago", state: "IL", lat: 41.8819, lon: -87.6278 },
    "64106": { city: "Kansas City", state: "MO", lat: 39.0997, lon: -94.5786 },
    "70112": { city: "New Orleans", state: "LA", lat: 29.9511, lon: -90.0715 },
    "75201": { city: "Dallas", state: "TX", lat: 32.7767, lon: -96.7970 },
    "77002": { city: "Houston", state: "TX", lat: 29.7604, lon: -95.3698 },
    "78701": { city: "Austin", state: "TX", lat: 30.2672, lon: -97.7431 },
    "80202": { city: "Denver", state: "CO", lat: 39.7392, lon: -104.9903 },
    "83702": { city: "Boise", state: "ID", lat: 43.6150, lon: -116.2023 },
    "84101": { city: "Salt Lake City", state: "UT", lat: 40.7608, lon: -111.8910 },
    "85004": { city: "Phoenix", state: "AZ", lat: 33.4484, lon: -112.0740 },
    "89101": { city: "Las Vegas", state: "NV", lat: 36.1699, lon: -115.1398 },
    "90012": { city: "Los Angeles", state: "CA", lat: 34.0522, lon: -118.2437 },
    "90210": { city: "Beverly Hills", state: "CA", lat: 34.0901, lon: -118.4065 },
    "92101": { city: "San Diego", state: "CA", lat: 32.7157, lon: -117.1611 },
    "94103": { city: "San Francisco", state: "CA", lat: 37.7749, lon: -122.4194 },
    "96813": { city: "Honolulu", state: "HI", lat: 21.3099, lon: -157.8581 },
    "97205": { city: "Portland", state: "OR", lat: 45.5231, lon: -122.6765 },
    "98101": { city: "Seattle", state: "WA", lat: 47.6062, lon: -122.3321 },
    "99501": { city: "Anchorage", state: "AK", lat: 61.2181, lon: -149.9003 }
  };

  /* --------------------------------------------------------------- errors */

  function makeError(code, message) {
    var e = new Error(message);
    e.code = code;
    return e;
  }
  QW.makeError = makeError;

  /* ------------------------------------------------------------- fetch JSON */

  function fetchJson(url, opts) {
    opts = opts || {};
    var timeoutMs = opts.timeoutMs || 15000;
    var service = opts.service || "service";

    return new Promise(function (resolve, reject) {
      var done = false;
      var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        if (ctrl) {
          try { ctrl.abort(); } catch (e) { /* ignore */ }
        }
        reject(makeError("timeout", "The " + service + " took too long to answer. Check your connection and try again."));
      }, timeoutMs);

      function finish(fn, value) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        fn(value);
      }

      fetch(url, {
        signal: ctrl ? ctrl.signal : undefined,
        cache: "no-store",
        headers: { Accept: "application/json" }
      })
        .then(function (res) {
          if (!res.ok) {
            if (res.status === 404 && opts.notFoundMessage) throw makeError("not_found", opts.notFoundMessage);
            throw makeError("http", "The " + service + " answered with HTTP " + res.status + ".");
          }
          return res.text();
        })
        .then(function (text) {
          var data;
          try {
            data = JSON.parse(text);
          } catch (e) {
            throw makeError("bad_response", "The " + service + " returned a response this app could not read. Try again in a moment.");
          }
          finish(resolve, data);
        })
        .catch(function (err) {
          if (err && err.code) finish(reject, err);
          else if (err && err.name === "AbortError") finish(reject, makeError("timeout", "The " + service + " took too long to answer. Check your connection and try again."));
          else finish(reject, makeError("network", "Could not reach the " + service + ". Check your connection and try again."));
        });
    });
  }

  /* --------------------------------------------------------------- ZIP code */

  function readZipCache(zip) {
    try {
      var raw = localStorage.getItem(ZIP_CACHE_PREFIX + zip);
      if (!raw) return null;
      var val = JSON.parse(raw);
      if (!val || !val.savedAt || Date.now() - val.savedAt > ZIP_TTL) return null;
      if (!isFinite(val.lat) || !isFinite(val.lon)) return null;
      return val;
    } catch (e) {
      return null;
    }
  }

  function writeZipCache(zip, place) {
    try {
      localStorage.setItem(ZIP_CACHE_PREFIX + zip, JSON.stringify({
        savedAt: Date.now(), city: place.city, state: place.state, lat: place.lat, lon: place.lon
      }));
    } catch (e) { /* storage is optional */ }
  }

  QW.lookupZip = function (raw) {
    var text = String(raw == null ? "" : raw).trim();
    var m = /^(\d{5})(?:-\d{4})?$/.exec(text);
    if (!m) {
      return Promise.reject(makeError("invalid_zip", "Enter a five-digit US ZIP code, for example 90210."));
    }
    var zip = m[1];

    if (QW.FALLBACK_ZIPS[zip]) {
      var f = QW.FALLBACK_ZIPS[zip];
      return Promise.resolve({
        kind: "zip", zip: zip, city: f.city, state: f.state,
        lat: f.lat, lon: f.lon, source: "built-in"
      });
    }

    var cached = readZipCache(zip);
    if (cached) {
      return Promise.resolve({
        kind: "zip", zip: zip, city: cached.city, state: cached.state,
        lat: cached.lat, lon: cached.lon, source: "cache"
      });
    }

    return fetchJson("https://api.zippopotam.us/us/" + encodeURIComponent(zip), {
      timeoutMs: 12000,
      service: "ZIP lookup",
      notFoundMessage: "That ZIP code was not found in the US ZIP database. Check the five digits and try again."
    }).then(function (data) {
      var place = data && data.places && data.places[0];
      if (!place) throw makeError("not_found", "That ZIP code was not found in the US ZIP database. Check the five digits and try again.");
      var lat = Number(place.latitude);
      var lon = Number(place.longitude);
      if (!isFinite(lat) || !isFinite(lon)) {
        throw makeError("bad_response", "The ZIP lookup returned coordinates this app could not read.");
      }
      var out = {
        kind: "zip", zip: zip,
        city: String(place["place name"] || "").trim(),
        state: String(place["state abbreviation"] || "").trim(),
        lat: lat, lon: lon, source: "zippopotam"
      };
      writeZipCache(zip, out);
      return out;
    });
  };

  /* ------------------------------------------------------------ feed parsing */

  function num(v) {
    if (v === null || v === undefined || v === "") return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  }

  function normalizeFeed(data) {
    if (!data || data.type !== "FeatureCollection" || !Array.isArray(data.features)) {
      throw makeError("bad_response", "The earthquake service returned an incomplete feed. Try again in a moment.");
    }

    var events = [];
    var seen = {};

    data.features.forEach(function (f) {
      if (!f || !f.properties || !f.geometry) return;
      var c = f.geometry.coordinates;
      if (!c || c.length < 2) return;

      var lon = Number(c[0]);
      var lat = Number(c[1]);
      var depth = c.length > 2 ? num(c[2]) : null;
      var p = f.properties;
      var time = Number(p.time);
      if (!isFinite(lat) || !isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) return;
      if (!isFinite(time) || time <= 0) return;

      var id = String(f.id || p.code || ("evt-" + lat + "-" + lon + "-" + time));
      if (seen[id]) return;
      seen[id] = 1;

      var mag = num(p.mag);
      var url = typeof p.url === "string" && /^https:\/\/earthquake\.usgs\.gov\//.test(p.url)
        ? p.url
        : "https://earthquake.usgs.gov/earthquakes/map/";
      var alert = typeof p.alert === "string" && /^(green|yellow|orange|red)$/i.test(p.alert)
        ? p.alert.toLowerCase()
        : null;
      var felt = num(p.felt);
      if (felt !== null && felt < 0) felt = null;

      events.push({
        id: id,
        mag: mag,
        place: String(p.place || "Unknown location").trim() || "Unknown location",
        time: time,
        updated: num(p.updated),
        url: url,
        lat: lat,
        lon: lon,
        depth: depth,
        tsunami: Number(p.tsunami) === 1 ? 1 : 0,
        felt: felt,
        alert: alert,
        sig: num(p.sig),
        status: typeof p.status === "string" ? p.status : "",
        magType: typeof p.magType === "string" ? p.magType : "",
        type: typeof p.type === "string" ? p.type : "earthquake"
      });
    });

    events.sort(function (a, b) { return b.time - a.time; });

    var meta = data.metadata || {};
    var generated = Number(meta.generated);
    if (!isFinite(generated) || generated <= 0) generated = Date.now();

    return {
      events: events,
      generated: generated,
      title: String(meta.title || ""),
      count: events.length
    };
  }
  QW.normalizeFeed = normalizeFeed;

  QW.fetchFeed = function (win) {
    var feed = QW.FEEDS[win];
    if (!feed) return Promise.reject(makeError("bad_window", "Unknown feed window."));
    return fetchJson(feed.url, { timeoutMs: 15000, service: "earthquake service" }).then(normalizeFeed);
  };

  /* ---------------------------------------------------------------- cache */

  function feedKey(win) { return FEED_CACHE_PREFIX + win; }

  QW.feedCacheKey = feedKey;

  QW.getCachedFeed = function (win) {
    try {
      var raw = localStorage.getItem(feedKey(win));
      if (!raw) return null;
      var val = JSON.parse(raw);
      if (!val || !Array.isArray(val.events) || !val.savedAt) return null;
      var age = Date.now() - Number(val.savedAt);
      if (!isFinite(age)) return null;
      if (age < 0) age = 0;
      if (age > MAX_STALE) return null;
      return {
        events: val.events,
        generated: Number(val.generated) || Number(val.savedAt),
        savedAt: Number(val.savedAt),
        age: age
      };
    } catch (e) {
      return null;
    }
  };

  QW.saveFeed = function (win, data) {
    try {
      localStorage.setItem(feedKey(win), JSON.stringify({
        savedAt: Date.now(),
        generated: data.generated,
        events: data.events
      }));
      return true;
    } catch (e) {
      return false;
    }
  };

  /* ------------------------------------------------------- geometry helpers */

  function toRad(deg) { return deg * Math.PI / 180; }

  QW.haversineKm = function (lat1, lon1, lat2, lon2) {
    var R = 6371;
    var dLat = toRad(lat2 - lat1);
    var dLon = toRad(lon2 - lon1);
    var a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    var c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
    return R * c;
  };

  var COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

  QW.compass = function (lat1, lon1, lat2, lon2) {
    var lat1r = toRad(lat1);
    var lat2r = toRad(lat2);
    var dLon = toRad(lon2 - lon1);
    var y = Math.sin(dLon) * Math.cos(lat2r);
    var x = Math.cos(lat1r) * Math.sin(lat2r) - Math.sin(lat1r) * Math.cos(lat2r) * Math.cos(dLon);
    var brng = (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
    return COMPASS[Math.round(brng / 45) % 8];
  };

  /* ------------------------------------------------------ magnitude, time */

  QW.magInfo = function (mag) {
    if (mag === null || mag === undefined || !isFinite(mag)) return { key: "unknown", label: "Unknown" };
    if (mag < 3) return { key: "micro", label: "Micro" };
    if (mag < 4) return { key: "minor", label: "Minor" };
    if (mag < 5) return { key: "light", label: "Light" };
    if (mag < 6) return { key: "moderate", label: "Moderate" };
    if (mag < 7) return { key: "strong", label: "Strong" };
    if (mag < 8) return { key: "major", label: "Major" };
    return { key: "great", label: "Great" };
  };

  QW.timeAgo = function (ms, now) {
    now = now || Date.now();
    var s = Math.max(0, Math.round((now - ms) / 1000));
    if (s < 45) return "just now";
    var m = Math.round(s / 60);
    if (m < 60) return m + " min ago";
    var h = Math.round(m / 60);
    if (h < 24) return h + (h === 1 ? " hr ago" : " hrs ago");
    var d = Math.round(h / 24);
    if (d < 14) return d + (d === 1 ? " day ago" : " days ago");
    var w = Math.round(d / 7);
    return w + (w === 1 ? " week ago" : " weeks ago");
  };

  /* --------------------------------------------------------------- place */

  QW.savePlace = function (place) {
    try {
      localStorage.setItem(PLACE_KEY, JSON.stringify(place));
    } catch (e) { /* optional */ }
  };

  QW.loadPlace = function () {
    try {
      var raw = localStorage.getItem(PLACE_KEY);
      if (!raw) return null;
      var p = JSON.parse(raw);
      if (!p || !isFinite(Number(p.lat)) || !isFinite(Number(p.lon))) return null;
      p.lat = Number(p.lat);
      p.lon = Number(p.lon);
      if (p.kind !== "zip" && p.kind !== "geo") return null;
      if (Math.abs(p.lat) > 90 || Math.abs(p.lon) > 180) return null;
      return p;
    } catch (e) {
      return null;
    }
  };

  QW.placeLabel = function (place) {
    if (!place) return "";
    if (place.kind === "geo") return "Your location";
    var bits = [];
    if (place.city && place.state) bits.push(place.city + ", " + place.state);
    else if (place.city) bits.push(place.city);
    if (place.zip) bits.push(place.zip);
    return bits.join(" ") || (place.zip || "Saved location");
  };

  /* --------------------------------------------------------------- prefs */

  var DEFAULT_PREFS = { window: "day", sort: "strongest", radius: "any", minMag: "any" };

  QW.loadPrefs = function () {
    var out = { window: DEFAULT_PREFS.window, sort: DEFAULT_PREFS.sort, radius: DEFAULT_PREFS.radius, minMag: DEFAULT_PREFS.minMag };
    try {
      var raw = localStorage.getItem(PREFS_KEY);
      if (!raw) return out;
      var p = JSON.parse(raw);
      if (!p || typeof p !== "object") return out;
      if (p.window === "day" || p.window === "week") out.window = p.window;
      if (p.sort === "nearest" || p.sort === "strongest" || p.sort === "newest") out.sort = p.sort;
      if (p.radius === "any" || p.radius === "500" || p.radius === "1000" || p.radius === "2500") out.radius = p.radius;
      if (p.minMag === "any" || p.minMag === "3" || p.minMag === "4.5" || p.minMag === "5") out.minMag = p.minMag;
    } catch (e) { /* defaults */ }
    return out;
  };

  QW.savePrefs = function (prefs) {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({
        window: prefs.window, sort: prefs.sort, radius: prefs.radius, minMag: prefs.minMag
      }));
    } catch (e) { /* optional */ }
  };
})(window.QW);
