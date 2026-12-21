/* Air Brief — data access.
 *
 * Three public, keyless endpoints:
 *   - zippopotam.us for ZIP -> place and coordinates
 *   - Open-Meteo air-quality for US AQI and particulates
 *   - Open-Meteo forecast for temperature, humidity, apparent temperature, UV
 *
 * Responses are cached in localStorage by rounded coordinates for 20 minutes.
 * There is no backend, no key, no account and no request that identifies you.
 */

window.AB = window.AB || {};

(function (AB) {
  "use strict";

  var TTL = 20 * 60 * 1000;
  var ZIP_TTL = 30 * 24 * 60 * 60 * 1000;
  var ZIP_CACHE_PREFIX = "ab.zip.v1.";
  var BRIEF_CACHE_PREFIX = "ab.brief.v1.";
  var PLACE_KEY = "ab.place.v1";

  AB.TTL = TTL;

  /* A small built-in list so common ZIPs work even when zippopotam.us is
   * unreachable. Coordinates are the ZIP centroid, good enough for a city
   * forecast; this is not a street-level model. */
  AB.FALLBACK_ZIPS = {
    "02108": { city: "Boston", state: "MA", lat: 42.3574, lon: -71.0638 },
    "10001": { city: "New York", state: "NY", lat: 40.7506, lon: -73.9972 },
    "10011": { city: "New York", state: "NY", lat: 40.7421, lon: -74.0011 },
    "11201": { city: "Brooklyn", state: "NY", lat: 40.6939, lon: -73.9903 },
    "19103": { city: "Philadelphia", state: "PA", lat: 39.9522, lon: -75.1740 },
    "20001": { city: "Washington", state: "DC", lat: 38.9072, lon: -77.0187 },
    "28202": { city: "Charlotte", state: "NC", lat: 35.2271, lon: -80.8431 },
    "30303": { city: "Atlanta", state: "GA", lat: 33.7525, lon: -84.3916 },
    "33101": { city: "Miami", state: "FL", lat: 25.7791, lon: -80.1978 },
    "37203": { city: "Nashville", state: "TN", lat: 36.1563, lon: -86.7918 },
    "43215": { city: "Columbus", state: "OH", lat: 39.9612, lon: -83.0007 },
    "44114": { city: "Cleveland", state: "OH", lat: 41.5040, lon: -81.6910 },
    "46204": { city: "Indianapolis", state: "IN", lat: 39.7684, lon: -86.1581 },
    "48201": { city: "Detroit", state: "MI", lat: 42.3314, lon: -83.0458 },
    "55401": { city: "Minneapolis", state: "MN", lat: 44.9778, lon: -93.2650 },
    "60601": { city: "Chicago", state: "IL", lat: 41.8819, lon: -87.6278 },
    "63101": { city: "St. Louis", state: "MO", lat: 38.6270, lon: -90.1994 },
    "64106": { city: "Kansas City", state: "MO", lat: 39.0997, lon: -94.5786 },
    "70112": { city: "New Orleans", state: "LA", lat: 29.9511, lon: -90.0715 },
    "75201": { city: "Dallas", state: "TX", lat: 32.7767, lon: -96.7970 },
    "77002": { city: "Houston", state: "TX", lat: 29.7604, lon: -95.3698 },
    "78701": { city: "Austin", state: "TX", lat: 30.2672, lon: -97.7431 },
    "80202": { city: "Denver", state: "CO", lat: 39.7392, lon: -104.9903 },
    "85004": { city: "Phoenix", state: "AZ", lat: 33.4484, lon: -112.0740 },
    "89101": { city: "Las Vegas", state: "NV", lat: 36.1699, lon: -115.1398 },
    "90012": { city: "Los Angeles", state: "CA", lat: 34.0522, lon: -118.2437 },
    "90210": { city: "Beverly Hills", state: "CA", lat: 34.0901, lon: -118.4065 },
    "92101": { city: "San Diego", state: "CA", lat: 32.7157, lon: -117.1611 },
    "94103": { city: "San Francisco", state: "CA", lat: 37.7749, lon: -122.4194 },
    "95112": { city: "San Jose", state: "CA", lat: 37.3382, lon: -121.8863 },
    "97205": { city: "Portland", state: "OR", lat: 45.5231, lon: -122.6765 },
    "98101": { city: "Seattle", state: "WA", lat: 47.6062, lon: -122.3321 }
  };

  /* --------------------------------------------------------------- errors */

  function makeError(code, message) {
    var e = new Error(message);
    e.code = code;
    return e;
  }
  AB.makeError = makeError;

  /* ------------------------------------------------------------- fetch JSON */

  function fetchJson(url, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var done = false;
      var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        if (ctrl) {
          try { ctrl.abort(); } catch (e) { /* ignore */ }
        }
        reject(makeError("timeout", "The request took too long. Check your connection and try again."));
      }, timeoutMs || 15000);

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
            if (res.status === 404) throw makeError("not_found", "That ZIP code is not in the US ZIP database.");
            throw makeError("http", "The weather service answered with HTTP " + res.status + ".");
          }
          return res.json();
        })
        .then(function (data) { finish(resolve, data); })
        .catch(function (err) {
          if (err && err.code) finish(reject, err);
          else if (err && err.name === "AbortError") finish(reject, makeError("timeout", "The request took too long."));
          else finish(reject, makeError("network", "Could not reach the weather service. Check your connection and try again."));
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

  AB.lookupZip = function (raw) {
    var text = String(raw == null ? "" : raw).trim();
    var m = /^(\d{5})(?:-\d{4})?$/.exec(text);
    if (!m) {
      return Promise.reject(makeError("invalid_zip", "Enter a five-digit US ZIP code, for example 90210."));
    }
    var zip = m[1];

    if (AB.FALLBACK_ZIPS[zip]) {
      var f = AB.FALLBACK_ZIPS[zip];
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

    return fetchJson("https://api.zippopotam.us/us/" + encodeURIComponent(zip), 12000).then(function (data) {
      var place = data && data.places && data.places[0];
      if (!place) throw makeError("not_found", "That ZIP code was not found. Check the five digits and try again.");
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
    }).catch(function (err) {
      if (err && err.code === "not_found") throw err;
      if (err && err.code) throw err;
      throw makeError("network", "Could not look up that ZIP code. Check your connection, or try one of the built-in ZIPs such as 90210.");
    });
  };

  /* ----------------------------------------------------------- brief fetch */

  function num(v) {
    if (v === null || v === undefined || v === "") return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  }

  function normalize(air, weather, lat, lon) {
    var ac = (air && air.current) || {};
    var wc = (weather && weather.current) || {};
    if (!air || !air.current || !weather || !weather.current) {
      throw makeError("bad_response", "The weather service returned an incomplete forecast.");
    }

    var current = {
      time: ac.time || wc.time || "",
      aqi: num(ac.us_aqi),
      pm25: num(ac.pm2_5),
      pm10: num(ac.pm10),
      ozone: num(ac.ozone),
      no2: num(ac.nitrogen_dioxide),
      tempF: num(wc.temperature_2m),
      humidity: num(wc.relative_humidity_2m),
      apparentF: num(wc.apparent_temperature),
      uv: num(wc.uv_index),
      wind: num(wc.wind_speed_10m)
    };

    var weatherByTime = {};
    var wh = (weather.hourly) || {};
    var wt = wh.time || [];
    for (var i = 0; i < wt.length; i++) {
      weatherByTime[wt[i]] = {
        apparentF: num(wh.apparent_temperature ? wh.apparent_temperature[i] : null),
        uv: num(wh.uv_index ? wh.uv_index[i] : null)
      };
    }

    var ah = (air.hourly) || {};
    var at = ah.time || [];
    var start = 0;
    var curHour = String(current.time || "").slice(0, 13);
    for (i = 0; i < at.length; i++) {
      if (String(at[i]).slice(0, 13) === curHour) { start = i; break; }
      if (String(at[i]) > current.time) { start = i; break; }
    }

    /* 36 hours, not 24: the strip shows the next 24, but the tomorrow-morning
     * comparison needs tomorrow 06:00-11:00 even when it is late today. */
    var hourly = [];
    for (i = start; i < at.length && hourly.length < 36; i++) {
      var t = at[i];
      var wx = weatherByTime[t] || {};
      hourly.push({
        time: t,
        date: String(t).slice(0, 10),
        hour: parseInt(String(t).slice(11, 13), 10),
        aqi: num(ah.us_aqi ? ah.us_aqi[i] : null),
        pm25: num(ah.pm2_5 ? ah.pm2_5[i] : null),
        apparentF: wx.apparentF === undefined ? null : wx.apparentF,
        uv: wx.uv === undefined ? null : wx.uv
      });
    }

    var daily = [];
    var wd = (weather.daily) || {};
    var dt = wd.time || [];
    for (i = 0; i < dt.length; i++) {
      daily.push({
        date: dt[i],
        uvMax: num(wd.uv_index_max ? wd.uv_index_max[i] : null),
        tempMax: num(wd.temperature_2m_max ? wd.temperature_2m_max[i] : null),
        apparentMax: num(wd.apparent_temperature_max ? wd.apparent_temperature_max[i] : null)
      });
    }

    return {
      lat: Number(lat),
      lon: Number(lon),
      timezone: (air && air.timezone) || (weather && weather.timezone) || "",
      current: current,
      hourly: hourly,
      daily: daily,
      fetchedAt: Date.now()
    };
  }

  AB.fetchBrief = function (lat, lon) {
    var latitude = Number(lat);
    var longitude = Number(lon);
    if (!isFinite(latitude) || !isFinite(longitude)) {
      return Promise.reject(makeError("bad_coords", "That location does not have usable coordinates."));
    }

    var airUrl =
      "https://air-quality-api.open-meteo.com/v1/air-quality" +
      "?latitude=" + latitude.toFixed(4) +
      "&longitude=" + longitude.toFixed(4) +
      "&current=us_aqi,pm2_5,pm10,ozone,nitrogen_dioxide" +
      "&hourly=us_aqi,pm2_5" +
      "&timezone=auto&forecast_days=2";

    var weatherUrl =
      "https://api.open-meteo.com/v1/forecast" +
      "?latitude=" + latitude.toFixed(4) +
      "&longitude=" + longitude.toFixed(4) +
      "&current=temperature_2m,relative_humidity_2m,apparent_temperature,uv_index,wind_speed_10m" +
      "&hourly=apparent_temperature,uv_index" +
      "&daily=uv_index_max,temperature_2m_max,apparent_temperature_max" +
      "&timezone=auto&forecast_days=2" +
      "&temperature_unit=fahrenheit";

    return Promise.all([fetchJson(airUrl), fetchJson(weatherUrl)]).then(function (parts) {
      return normalize(parts[0], parts[1], latitude, longitude);
    });
  };

  /* ---------------------------------------------------------------- cache */

  function briefKey(lat, lon) {
    return BRIEF_CACHE_PREFIX + Number(lat).toFixed(2) + "_" + Number(lon).toFixed(2);
  }

  AB.cacheKey = briefKey;

  AB.getCachedBrief = function (lat, lon) {
    try {
      var raw = localStorage.getItem(briefKey(lat, lon));
      if (!raw) return null;
      var val = JSON.parse(raw);
      if (!val || !val.data || !val.savedAt) return null;
      if (!val.data.current || !val.data.hourly) return null;
      return { data: val.data, savedAt: val.savedAt, age: Date.now() - val.savedAt };
    } catch (e) {
      return null;
    }
  };

  AB.saveBrief = function (lat, lon, data) {
    try {
      localStorage.setItem(briefKey(lat, lon), JSON.stringify({ savedAt: Date.now(), data: data }));
      return true;
    } catch (e) {
      return false;
    }
  };

  /* --------------------------------------------------------------- place */

  AB.savePlace = function (place) {
    try {
      localStorage.setItem(PLACE_KEY, JSON.stringify(place));
    } catch (e) { /* optional */ }
  };

  AB.loadPlace = function () {
    try {
      var raw = localStorage.getItem(PLACE_KEY);
      if (!raw) return null;
      var p = JSON.parse(raw);
      if (!p || !isFinite(Number(p.lat)) || !isFinite(Number(p.lon))) return null;
      p.lat = Number(p.lat);
      p.lon = Number(p.lon);
      if (p.kind !== "zip" && p.kind !== "geo") return null;
      return p;
    } catch (e) {
      return null;
    }
  };

  AB.placeLabel = function (place) {
    if (!place) return "";
    if (place.kind === "geo") return "Your location";
    var bits = [];
    if (place.city && place.state) bits.push(place.city + ", " + place.state);
    else if (place.city) bits.push(place.city);
    if (place.zip) bits.push(place.zip);
    return bits.join(" ") || (place.zip || "Saved location");
  };
})(window.AB);
