/* Sun Clock - solar maths, place lookup, moon phase and formatting helpers.
 *
 * All sun and moon figures are calculated locally from the device clock and
 * coordinates (NOAA solar position equations). The only network calls are
 * Open-Meteo geocoding for a typed city and Zippopotam.us for a US ZIP code.
 * No dependencies. Exposes everything on window.SC.
 */
(function (root) {
  "use strict";

  var GEO_BASE = "https://geocoding-api.open-meteo.com/v1/search";
  var ZIP_BASE = "https://api.zippopotam.us/us/";
  var PREF_KEY = "sc.prefs.v1";

  var SUNRISE_ELEV = -0.833;   /* upper limb of the sun at the horizon, with refraction */
  var GOLDEN_LOW = -4;         /* golden hour: sun between -4 and +6 degrees */
  var GOLDEN_HIGH = 6;
  var CIVIL = -6;
  var NAUTICAL = -12;
  var ASTRONOMICAL = -18;

  var SYNODIC_DAYS = 29.530588853;
  var NEW_MOON_EPOCH = Date.UTC(2000, 0, 6, 18, 14, 0); /* a known new moon */

  /* Representative city for common device time zones, used only for the
   * first-run default. The sun times always use the device time zone; a
   * searched location outside that zone is still shown in device time. */
  var TZ_CITIES = {
    "Africa/Johannesburg": { name: "Johannesburg", admin1: "Gauteng", country: "South Africa", lat: -26.2041, lon: 28.0473 },
    "Africa/Gaborone": { name: "Gaborone", admin1: "South-East", country: "Botswana", lat: -24.6282, lon: 25.9231 },
    "Africa/Lagos": { name: "Lagos", admin1: "Lagos", country: "Nigeria", lat: 6.5244, lon: 3.3792 },
    "Africa/Nairobi": { name: "Nairobi", admin1: "Nairobi", country: "Kenya", lat: -1.2921, lon: 36.8219 },
    "Africa/Cairo": { name: "Cairo", admin1: "Cairo", country: "Egypt", lat: 30.0444, lon: 31.2357 },
    "Africa/Accra": { name: "Accra", admin1: "Greater Accra", country: "Ghana", lat: 5.6037, lon: -0.187 },
    "Africa/Harare": { name: "Harare", admin1: "Harare", country: "Zimbabwe", lat: -17.8252, lon: 31.0335 },
    "Europe/London": { name: "London", admin1: "England", country: "United Kingdom", lat: 51.5072, lon: -0.1276 },
    "Europe/Dublin": { name: "Dublin", admin1: "Leinster", country: "Ireland", lat: 53.3498, lon: -6.2603 },
    "Europe/Paris": { name: "Paris", admin1: "Ile-de-France", country: "France", lat: 48.8566, lon: 2.3522 },
    "Europe/Berlin": { name: "Berlin", admin1: "Berlin", country: "Germany", lat: 52.52, lon: 13.405 },
    "Europe/Madrid": { name: "Madrid", admin1: "Madrid", country: "Spain", lat: 40.4168, lon: -3.7038 },
    "Europe/Rome": { name: "Rome", admin1: "Lazio", country: "Italy", lat: 41.9028, lon: 12.4964 },
    "Europe/Amsterdam": { name: "Amsterdam", admin1: "North Holland", country: "Netherlands", lat: 52.3676, lon: 4.9041 },
    "Europe/Lisbon": { name: "Lisbon", admin1: "Lisbon", country: "Portugal", lat: 38.7223, lon: -9.1393 },
    "Europe/Zurich": { name: "Zurich", admin1: "Zurich", country: "Switzerland", lat: 47.3769, lon: 8.5417 },
    "America/New_York": { name: "New York", admin1: "New York", country: "United States", lat: 40.7128, lon: -74.006 },
    "America/Chicago": { name: "Chicago", admin1: "Illinois", country: "United States", lat: 41.8781, lon: -87.6298 },
    "America/Denver": { name: "Denver", admin1: "Colorado", country: "United States", lat: 39.7392, lon: -104.9903 },
    "America/Los_Angeles": { name: "Los Angeles", admin1: "California", country: "United States", lat: 34.0522, lon: -118.2437 },
    "America/Phoenix": { name: "Phoenix", admin1: "Arizona", country: "United States", lat: 33.4484, lon: -112.074 },
    "America/Toronto": { name: "Toronto", admin1: "Ontario", country: "Canada", lat: 43.6532, lon: -79.3832 },
    "America/Vancouver": { name: "Vancouver", admin1: "British Columbia", country: "Canada", lat: 49.2827, lon: -123.1207 },
    "America/Mexico_City": { name: "Mexico City", admin1: "Mexico City", country: "Mexico", lat: 19.4326, lon: -99.1332 },
    "America/Sao_Paulo": { name: "Sao Paulo", admin1: "Sao Paulo", country: "Brazil", lat: -23.5505, lon: -46.6333 },
    "America/Argentina/Buenos_Aires": { name: "Buenos Aires", admin1: "Buenos Aires", country: "Argentina", lat: -34.6037, lon: -58.3816 },
    "Asia/Dubai": { name: "Dubai", admin1: "Dubai", country: "United Arab Emirates", lat: 25.2048, lon: 55.2708 },
    "Asia/Kolkata": { name: "Mumbai", admin1: "Maharashtra", country: "India", lat: 19.076, lon: 72.8777 },
    "Asia/Karachi": { name: "Karachi", admin1: "Sindh", country: "Pakistan", lat: 24.8607, lon: 67.0011 },
    "Asia/Dhaka": { name: "Dhaka", admin1: "Dhaka", country: "Bangladesh", lat: 23.8103, lon: 90.4125 },
    "Asia/Bangkok": { name: "Bangkok", admin1: "Bangkok", country: "Thailand", lat: 13.7563, lon: 100.5018 },
    "Asia/Jakarta": { name: "Jakarta", admin1: "Jakarta", country: "Indonesia", lat: -6.2088, lon: 106.8456 },
    "Asia/Singapore": { name: "Singapore", admin1: "", country: "Singapore", lat: 1.3521, lon: 103.8198 },
    "Asia/Hong_Kong": { name: "Hong Kong", admin1: "", country: "Hong Kong", lat: 22.3193, lon: 114.1694 },
    "Asia/Shanghai": { name: "Shanghai", admin1: "Shanghai", country: "China", lat: 31.2304, lon: 121.4737 },
    "Asia/Tokyo": { name: "Tokyo", admin1: "Tokyo", country: "Japan", lat: 35.6762, lon: 139.6503 },
    "Asia/Seoul": { name: "Seoul", admin1: "Seoul", country: "South Korea", lat: 37.5665, lon: 126.978 },
    "Asia/Manila": { name: "Manila", admin1: "Metro Manila", country: "Philippines", lat: 14.5995, lon: 120.9842 },
    "Australia/Sydney": { name: "Sydney", admin1: "New South Wales", country: "Australia", lat: -33.8688, lon: 151.2093 },
    "Australia/Melbourne": { name: "Melbourne", admin1: "Victoria", country: "Australia", lat: -37.8136, lon: 144.9631 },
    "Australia/Brisbane": { name: "Brisbane", admin1: "Queensland", country: "Australia", lat: -27.4698, lon: 153.0251 },
    "Australia/Perth": { name: "Perth", admin1: "Western Australia", country: "Australia", lat: -31.9523, lon: 115.8613 },
    "Pacific/Auckland": { name: "Auckland", admin1: "Auckland", country: "New Zealand", lat: -36.8485, lon: 174.7633 }
  };

  var FALLBACK_LOCATION = { name: "Johannesburg", admin1: "Gauteng", country: "South Africa", lat: -26.2041, lon: 28.0473 };

  /* ------------------------------------------------------------- errors */

  function makeError(code, message, service) {
    var err = new Error(message);
    err.code = code;
    err.service = service || "";
    return err;
  }

  function fetchJson(url, options) {
    options = options || {};
    var service = options.service || "the place service";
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
        if (timedOut) throw makeError("timeout", "The place service took too long to answer. Try again.", service);
        throw makeError("network", "Could not reach the place service. Check your connection and try again.", service);
      })
      .then(function (res) {
        if (timer) clearTimeout(timer);
        if (!res || typeof res !== "object") {
          throw makeError("network", "Could not reach the place service. Check your connection and try again.", service);
        }
        if (!res.ok) {
          if (res.status === 404) {
            throw makeError("not_found", options.notFound || "No matching place was found.", service);
          }
          if (res.status === 429) {
            throw makeError("busy", "The place service is busy right now. Try again in a minute.", service);
          }
          throw makeError("http", "The place service answered with HTTP " + res.status + ".", service);
        }
        return res.text();
      })
      .then(function (text) {
        if (!text || !text.replace(/\s+/g, "")) return null;
        try {
          return JSON.parse(text);
        } catch (e) {
          throw makeError("bad_response", "The place service returned a response this app could not read.", service);
        }
      });
  }

  /* ------------------------------------------------------------ location */

  function trimStr(v) { return String(v == null ? "" : v).replace(/^\s+|\s+$/g, ""); }

  function makeLocation(name, admin1, country, lat, lon, extra) {
    var la = Number(lat), lo = Number(lon);
    if (!isFinite(la) || !isFinite(lo) || la < -90 || la > 90 || lo < -180 || lo > 180) return null;
    var loc = {
      name: trimStr(name) || "Unnamed place",
      admin1: trimStr(admin1),
      country: trimStr(country),
      lat: la,
      lon: lo
    };
    if (extra) {
      for (var k in extra) {
        if (Object.prototype.hasOwnProperty.call(extra, k) && extra[k] !== undefined && extra[k] !== null) loc[k] = extra[k];
      }
    }
    return loc;
  }

  function locationLabel(loc) {
    if (!loc) return "";
    var parts = [loc.name];
    if (loc.admin1 && loc.admin1.toLowerCase() !== String(loc.name).toLowerCase()) parts.push(loc.admin1);
    if (loc.country && loc.country.toLowerCase() !== String(loc.name).toLowerCase()) parts.push(loc.country);
    return parts.join(", ");
  }

  function coordinatesText(loc) {
    var ns = loc.lat >= 0 ? "N" : "S";
    var ew = loc.lon >= 0 ? "E" : "W";
    return Math.abs(loc.lat).toFixed(3) + "\u00b0 " + ns + ", " + Math.abs(loc.lon).toFixed(3) + "\u00b0 " + ew;
  }

  function deviceTimeZone() {
    try {
      var tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (tz) return String(tz);
    } catch (e) { /* ignore */ }
    return "local time";
  }

  function defaultHour12() {
    try {
      var o = new Intl.DateTimeFormat(undefined, { hour: "numeric" }).resolvedOptions();
      if (o.hourCycle) return o.hourCycle === "h11" || o.hourCycle === "h12";
      if (typeof o.hour12 === "boolean") return o.hour12;
    } catch (e) { /* ignore */ }
    return false;
  }

  function defaultValue() {
    var tz = deviceTimeZone();
    var c = TZ_CITIES[tz] || FALLBACK_LOCATION;
    var loc = makeLocation(c.name, c.admin1, c.country, c.lat, c.lon);
    return { location: loc, hour12: defaultHour12() };
  }

  function readPrefs() {
    try {
      var raw = root.localStorage.getItem(PREF_KEY);
      if (!raw) return null;
      var obj = JSON.parse(raw);
      if (!obj || typeof obj !== "object") return null;
      var l = obj.location;
      if (!l || typeof l !== "object") return null;
      var loc = makeLocation(l.name, l.admin1, l.country, l.lat, l.lon);
      if (!loc) return null;
      return { location: loc, hour12: obj.hour12 === true };
    } catch (e) {
      return null;
    }
  }

  function writePrefs(prefs) {
    try {
      root.localStorage.setItem(PREF_KEY, JSON.stringify({
        location: {
          name: prefs.location.name,
          admin1: prefs.location.admin1 || "",
          country: prefs.location.country || "",
          lat: prefs.location.lat,
          lon: prefs.location.lon
        },
        hour12: !!prefs.hour12
      }));
      return true;
    } catch (e) {
      return false;
    }
  }

  function searchCities(query) {
    var q = trimStr(query);
    if (q.length < 2) {
      return Promise.reject(makeError("input", "Type at least two letters of a city name.", "the place search"));
    }
    var url = GEO_BASE + "?name=" + encodeURIComponent(q) + "&count=8&language=en&format=json";
    return fetchJson(url, { service: "the place search", notFound: "No places found for \"" + q + "\"." }).then(function (data) {
      var rows = data && Array.isArray(data.results) ? data.results : [];
      var out = [];
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        if (!r || typeof r !== "object") continue;
        var loc = makeLocation(r.name, r.admin1, r.country, r.latitude, r.longitude, {
          countryCode: r.country_code || "",
          timezone: r.timezone || "",
          population: Number(r.population) || 0
        });
        if (loc) out.push(loc);
      }
      return out;
    });
  }

  function normalizeZip(input) {
    var s = trimStr(input).replace(/\s+/g, "");
    var m = /^(\d{5})(?:-\d{4})?$/.exec(s);
    return m ? m[1] : null;
  }

  function lookupZip(input) {
    var zip = normalizeZip(input);
    if (!zip) {
      return Promise.reject(makeError("input", "Enter a 5-digit US ZIP code (for example 90210).", "the ZIP lookup"));
    }
    return fetchJson(ZIP_BASE + zip, {
      service: "the ZIP lookup",
      notFound: "No US ZIP code found for \"" + zip + "\". Check the digits and try again."
    }).then(function (data) {
      var places = data && Array.isArray(data.places) ? data.places : [];
      var out = [];
      var seen = {};
      for (var i = 0; i < places.length; i++) {
        var p = places[i];
        if (!p || typeof p !== "object") continue;
        var name = trimStr(p["place name"]) || ("ZIP " + zip);
        var state = trimStr(p["state"]);
        var label = name + (state ? ", " + state : "") + ", United States";
        if (seen[label]) continue;
        seen[label] = true;
        var loc = makeLocation(name, state, "United States", p.latitude, p.longitude, { zip: zip });
        if (loc) out.push(loc);
      }
      if (!out.length) {
        throw makeError("not_found", "No US ZIP code found for \"" + zip + "\". Check the digits and try again.", "the ZIP lookup");
      }
      return out;
    });
  }

  /* --------------------------------------------------------- solar maths */

  var RAD = Math.PI / 180;
  function rad(d) { return d * RAD; }
  function deg(r) { return r / RAD; }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function norm360(x) { x = x % 360; return x < 0 ? x + 360 : x; }

  /* NOAA solar position for a UTC instant and observer coordinates. */
  function solarPosition(ms, lat, lon) {
    var jd = ms / 86400000 + 2440587.5;
    var t = (jd - 2451545.0) / 36525.0;

    var l0 = norm360(280.46646 + t * (36000.76983 + t * 0.0003032));
    var m = 357.52911 + t * (35999.05029 - 0.0001537 * t);
    var e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);

    var mrad = rad(m);
    var c = Math.sin(mrad) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
      Math.sin(2 * mrad) * (0.019993 - 0.000101 * t) +
      Math.sin(3 * mrad) * 0.000289;
    var trueLong = l0 + c;
    var omega = 125.04 - 1934.136 * t;
    var appLong = trueLong - 0.00569 - 0.00478 * Math.sin(rad(omega));

    var meanObliq = 23 + (26 + ((21.448 - t * (46.815 + t * (0.00059 - t * 0.001813)))) / 60) / 60;
    var obliq = meanObliq + 0.00256 * Math.cos(rad(omega));
    var decl = Math.asin(Math.sin(rad(obliq)) * Math.sin(rad(appLong)));

    var y = Math.tan(rad(obliq) / 2);
    y = y * y;
    var eqTime = 4 * deg(
      y * Math.sin(2 * rad(l0)) - 2 * e * Math.sin(mrad) +
      4 * e * y * Math.sin(mrad) * Math.cos(2 * rad(l0)) -
      0.5 * y * y * Math.sin(4 * rad(l0)) - 1.25 * e * e * Math.sin(2 * mrad)
    );

    var minutesUTC = ((ms % 86400000) + 86400000) % 86400000 / 60000;
    var tst = (minutesUTC + eqTime + 4 * lon) % 1440;
    if (tst < 0) tst += 1440;
    var ha = tst / 4 - 180; /* degrees, negative before solar noon */

    var latRad = rad(lat);
    var cosZ = Math.sin(latRad) * Math.sin(decl) + Math.cos(latRad) * Math.cos(decl) * Math.cos(rad(ha));
    cosZ = clamp(cosZ, -1, 1);
    var zenith = deg(Math.acos(cosZ));
    var elevation = 90 - zenith;

    var az;
    var denom = Math.cos(latRad) * Math.sin(rad(zenith));
    if (Math.abs(denom) < 1e-12) {
      az = 180;
    } else {
      var cosAz = clamp((Math.sin(latRad) * Math.cos(rad(zenith)) - Math.sin(decl)) / denom, -1, 1);
      az = deg(Math.acos(cosAz));
      if (ha > 0) az = norm360(az + 180);
      else az = norm360(540 - az);
    }

    return {
      elevation: elevation,
      azimuth: az,
      zenith: zenith,
      declination: deg(decl),
      eqTime: eqTime,
      hourAngle: ha
    };
  }

  function localDayBounds(date) {
    var y = date.getFullYear(), m = date.getMonth(), d = date.getDate();
    return {
      startMs: new Date(y, m, d, 0, 0, 0, 0).getTime(),
      endMs: new Date(y, m, d + 1, 0, 0, 0, 0).getTime()
    };
  }

  /* First sunset strictly after a given sunrise, scanning ahead up to 30
   * hours. Needed when the device-local day cuts a place's daylight in two
   * (a place far from the device time zone rises late in the evening and
   * sets after device midnight). */
  function nextSunsetAfter(startMs, lat, lon) {
    var step = 60000;
    var limit = startMs + 30 * 3600000;
    var prevEl = solarPosition(startMs, lat, lon).elevation;
    for (var t = startMs + step; t <= limit; t += step) {
      var el = solarPosition(t, lat, lon).elevation;
      if (prevEl >= SUNRISE_ELEV && el < SUNRISE_ELEV) {
        var f = (SUNRISE_ELEV - prevEl) / (el - prevEl);
        return (t - step) + f * step;
      }
      prevEl = el;
    }
    return null;
  }

  /* Find all local-day sun events from a 1-minute elevation scan. This
   * handles daylight saving days (23 or 25 hours) and polar day/night. */
  function computeDay(date, lat, lon) {
    var bounds = localDayBounds(date);
    var startMs = bounds.startMs;
    var endMs = bounds.endMs;
    var step = 60000;
    var times = [];
    var elevs = [];
    var i;
    for (i = 0; ; i++) {
      var t = startMs + i * step;
      if (t >= endMs) break;
      times.push(t);
      elevs.push(solarPosition(t, lat, lon).elevation);
    }
    times.push(endMs);
    elevs.push(solarPosition(endMs, lat, lon).elevation);
    var n = times.length;

    function crossing(threshold, rising) {
      for (var j = 1; j < n; j++) {
        var a = elevs[j - 1], b = elevs[j];
        if (rising) {
          if (a < threshold && b >= threshold) {
            var f = (threshold - a) / (b - a);
            return times[j - 1] + f * (times[j] - times[j - 1]);
          }
        } else if (a >= threshold && b < threshold) {
          var g = (threshold - a) / (b - a);
          return times[j - 1] + g * (times[j] - times[j - 1]);
        }
      }
      return null;
    }

    var rise = crossing(SUNRISE_ELEV, true);
    var set = crossing(SUNRISE_ELEV, false);
    var civilDawn = crossing(CIVIL, true);
    var civilDusk = crossing(CIVIL, false);
    var nauticalDawn = crossing(NAUTICAL, true);
    var nauticalDusk = crossing(NAUTICAL, false);
    var astroDawn = crossing(ASTRONOMICAL, true);
    var astroDusk = crossing(ASTRONOMICAL, false);

    var gmStart = crossing(GOLDEN_LOW, true);
    var gmEnd = crossing(GOLDEN_HIGH, true);
    var geStart = crossing(GOLDEN_HIGH, false);
    var geEnd = crossing(GOLDEN_LOW, false);

    var blueMorning = (civilDawn !== null && gmStart !== null) ? { start: civilDawn, end: gmStart } : null;
    var blueEvening = (geEnd !== null && civilDusk !== null) ? { start: geEnd, end: civilDusk } : null;

    /* Solar noon: the highest sample, refined with a parabola through its neighbours. */
    var maxIdx = 0, minIdx = 0;
    for (i = 1; i < n; i++) {
      if (elevs[i] > elevs[maxIdx]) maxIdx = i;
      if (elevs[i] < elevs[minIdx]) minIdx = i;
    }
    var noonT = times[maxIdx];
    var noonEl = elevs[maxIdx];
    if (maxIdx > 0 && maxIdx < n - 1) {
      var y0 = elevs[maxIdx - 1], y1 = elevs[maxIdx], y2 = elevs[maxIdx + 1];
      var den = y0 - 2 * y1 + y2;
      if (Math.abs(den) > 1e-12) {
        var off = clamp(0.5 * (y0 - y2) / den, -1, 1);
        var stp = times[maxIdx + 1] - times[maxIdx];
        noonT = times[maxIdx] + off * stp;
        noonEl = y1 - 0.25 * (y0 - y2) * off;
      }
    }

    var maxEl = elevs[maxIdx], minEl = elevs[minIdx];
    var polarDay = rise === null && set === null && minEl > SUNRISE_ELEV;
    var polarNight = rise === null && set === null && maxEl < SUNRISE_ELEV;
    var dayLengthMs = null;
    var sunsetAfterRise = null;
    if (rise !== null) {
      sunsetAfterRise = (set !== null && set > rise) ? set : nextSunsetAfter(rise, lat, lon);
      if (sunsetAfterRise !== null) dayLengthMs = sunsetAfterRise - rise;
    }

    var curve = [];
    for (i = 0; i < n; i += 10) curve.push({ t: times[i], el: elevs[i] });
    if (curve[curve.length - 1].t !== times[n - 1]) curve.push({ t: times[n - 1], el: elevs[n - 1] });

    return {
      startMs: startMs,
      endMs: endMs,
      durationMs: endMs - startMs,
      sunrise: rise,
      sunset: set,
      sunsetAfterRise: sunsetAfterRise,
      solarNoon: noonT,
      solarNoonEl: noonEl,
      civilDawn: civilDawn,
      civilDusk: civilDusk,
      nauticalDawn: nauticalDawn,
      nauticalDusk: nauticalDusk,
      astroDawn: astroDawn,
      astroDusk: astroDusk,
      goldenMorning: (gmStart !== null && gmEnd !== null) ? { start: gmStart, end: gmEnd } : null,
      goldenEvening: (geStart !== null && geEnd !== null) ? { start: geStart, end: geEnd } : null,
      softLight: (gmStart !== null && geEnd !== null && gmEnd === null && geStart === null)
        ? { start: gmStart, end: geEnd } : null,
      goldenMorningStart: gmStart,
      goldenMorningEnd: gmEnd,
      goldenEveningStart: geStart,
      goldenEveningEnd: geEnd,
      blueMorning: blueMorning,
      blueEvening: blueEvening,
      dayLengthMs: dayLengthMs,
      polarDay: polarDay,
      polarNight: polarNight,
      maxEl: maxEl,
      minEl: minEl,
      curve: curve
    };
  }

  /* What the sun is doing at one instant. prevDay is optional; it lets a
   * daylight window that began yesterday and ends after midnight count. */
  function sunNow(ms, lat, lon, today, tomorrow, prevDay) {
    var pos = solarPosition(ms, lat, lon);
    var day = today;

    if (day.polarDay) {
      return {
        position: pos, phase: "Midnight sun", isDay: true,
        headline: "The sun stays above the horizon all day", nextEvent: null
      };
    }
    if (day.polarNight) {
      return {
        position: pos, phase: "Polar night", isDay: false,
        headline: "The sun does not rise today", nextEvent: null
      };
    }

    /* Daylight windows that touch this device-local day. A place far from
     * the device time zone can rise late in the device evening and set
     * after device midnight, so a window may start yesterday or end
     * tomorrow. */
    var windows = [];
    if (prevDay && prevDay.sunrise !== null && prevDay.sunsetAfterRise !== null &&
        prevDay.sunsetAfterRise !== undefined && prevDay.sunsetAfterRise > prevDay.sunrise) {
      windows.push({ start: prevDay.sunrise, end: prevDay.sunsetAfterRise });
    }
    if (day.sunrise !== null) {
      var end = (day.sunsetAfterRise !== null && day.sunsetAfterRise !== undefined) ? day.sunsetAfterRise : null;
      if (end === null && tomorrow && tomorrow.sunrise !== null) {
        end = (tomorrow.sunsetAfterRise !== null && tomorrow.sunsetAfterRise !== undefined) ? tomorrow.sunsetAfterRise : null;
      }
      if (end !== null && end > day.sunrise) windows.push({ start: day.sunrise, end: end });
    }

    var active = null;
    var i;
    for (i = 0; i < windows.length; i++) {
      if (ms >= windows[i].start && ms < windows[i].end) { active = windows[i]; break; }
    }

    var phase;
    if (pos.elevation >= GOLDEN_HIGH) phase = "Daylight";
    else if (pos.elevation >= GOLDEN_LOW) phase = "Golden hour";
    else if (pos.elevation >= CIVIL) phase = "Blue hour";
    else if (pos.elevation >= NAUTICAL) phase = "Nautical twilight";
    else if (pos.elevation >= ASTRONOMICAL) phase = "Astronomical twilight";
    else phase = "Night";

    var headline;
    var nextEvent = null; /* { kind, at } */

    if (active) {
      headline = "Sunset in " + formatCountdown(active.end - ms);
      nextEvent = { kind: "sunset", at: active.end };
    } else {
      var nextRise = null;
      var isTodayRise = false;
      if (day.sunrise !== null && day.sunrise > ms) {
        nextRise = day.sunrise;
        isTodayRise = true;
      } else if (tomorrow && tomorrow.sunrise !== null && tomorrow.sunrise > ms) {
        nextRise = tomorrow.sunrise;
      }
      if (nextRise !== null) {
        if (isTodayRise) headline = "Sunrise in " + formatCountdown(nextRise - ms);
        else headline = "Sunrise tomorrow in " + formatCountdown(nextRise - ms);
        nextEvent = { kind: "sunrise", at: nextRise };
      } else if (tomorrow && tomorrow.polarDay) {
        headline = "The sun stays up from tomorrow";
      } else if (tomorrow && tomorrow.polarNight) {
        headline = "The sun does not rise tomorrow";
      } else {
        headline = "The sun has set for today";
      }
    }

    return {
      position: pos,
      phase: phase,
      isDay: active !== null,
      headline: headline,
      nextEvent: nextEvent
    };
  }

  /* ------------------------------------------------------------- moon */

  function mod(a, n) { return ((a % n) + n) % n; }

  function moonInfo(ms) {
    var dayMs = 86400000;
    var synMs = SYNODIC_DAYS * dayMs;
    var ageMs = mod(ms - NEW_MOON_EPOCH, synMs);
    var ageDays = ageMs / dayMs;
    var phase = ageDays / SYNODIC_DAYS;
    var illumination = (1 - Math.cos(2 * Math.PI * phase)) / 2 * 100;

    var name;
    if (phase < 0.025 || phase >= 0.975) name = "New Moon";
    else if (phase < 0.22) name = "Waxing Crescent";
    else if (phase < 0.28) name = "First Quarter";
    else if (phase < 0.475) name = "Waxing Gibbous";
    else if (phase < 0.525) name = "Full Moon";
    else if (phase < 0.72) name = "Waning Gibbous";
    else if (phase < 0.78) name = "Last Quarter";
    else name = "Waning Crescent";

    var kNew = Math.ceil((ms - NEW_MOON_EPOCH) / synMs);
    var nextNew = NEW_MOON_EPOCH + kNew * synMs;
    if (nextNew <= ms) nextNew += synMs;
    var fullEpoch = NEW_MOON_EPOCH + synMs / 2;
    var kFull = Math.ceil((ms - fullEpoch) / synMs);
    var nextFull = fullEpoch + kFull * synMs;
    if (nextFull <= ms) nextFull += synMs;

    return {
      ageDays: ageDays,
      phase: phase,
      illumination: illumination,
      name: name,
      waxing: phase < 0.5,
      nextNew: nextNew,
      nextFull: nextFull
    };
  }

  /* SVG path for the lit part of the moon, 0 = new, 0.25 first quarter (right
   * half lit), 0.5 full, 0.75 last quarter (left half lit). */
  function moonLitPath(phase, cx, cy, r) {
    phase = mod(phase, 1);
    if (phase < 0.0005 || phase > 0.9995) return "";
    var rx = r * Math.abs(Math.cos(2 * Math.PI * phase));
    if (phase < 0.5) {
      var sweepW = phase < 0.25 ? 0 : 1;
      return "M " + cx + " " + (cy - r) +
        " A " + r + " " + r + " 0 0 1 " + cx + " " + (cy + r) +
        " A " + rx.toFixed(2) + " " + r + " 0 0 " + sweepW + " " + cx + " " + (cy - r) + " Z";
    }
    var sweepV = phase < 0.75 ? 0 : 1;
    return "M " + cx + " " + (cy - r) +
      " A " + r + " " + r + " 0 0 0 " + cx + " " + (cy + r) +
      " A " + rx.toFixed(2) + " " + r + " 0 0 " + sweepV + " " + cx + " " + (cy - r) + " Z";
  }

  /* ---------------------------------------------------------- formatting */

  function pad2(n) { return (n < 10 ? "0" : "") + n; }

  function formatTime(ms, hour12) {
    if (ms === null || ms === undefined || !isFinite(ms)) return "\u2014";
    var d = new Date(ms);
    try {
      if (hour12) {
        return new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", hour12: true }).format(d);
      }
      return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
    } catch (e) {
      return pad2(d.getHours()) + ":" + pad2(d.getMinutes());
    }
  }

  function formatTimeRange(startMs, endMs, hour12) {
    if (startMs === null || startMs === undefined || endMs === null || endMs === undefined) return "\u2014";
    return formatTime(startMs, hour12) + " \u2013 " + formatTime(endMs, hour12);
  }

  /* "9 h 04 m", "45 m", "less than a minute" */
  function formatCountdown(ms) {
    if (!isFinite(ms) || ms <= 0) return "now";
    if (ms < 60000) return "less than a minute";
    var totalMin = Math.floor(ms / 60000);
    var h = Math.floor(totalMin / 60);
    var m = totalMin % 60;
    if (h > 0) return h + " h " + pad2(m) + " m";
    return m + " m";
  }

  function formatDuration(ms) {
    if (ms === null || ms === undefined || !isFinite(ms) || ms < 0) return "\u2014";
    var totalMin = Math.round(ms / 60000);
    var h = Math.floor(totalMin / 60);
    var m = totalMin % 60;
    return h + " h " + pad2(m) + " m";
  }

  var DTF = {};
  function dtf(key, opts) {
    if (!DTF[key]) {
      try { DTF[key] = new Intl.DateTimeFormat("en-GB", opts); } catch (e) { DTF[key] = null; }
    }
    return DTF[key];
  }

  function formatDateFull(ms) {
    var d = new Date(ms);
    var f = dtf("full", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    return f ? f.format(d) : d.toDateString();
  }

  function formatDateShort(ms) {
    var d = new Date(ms);
    var f = dtf("short", { day: "numeric", month: "short", year: "numeric" });
    return f ? f.format(d) : d.toDateString();
  }

  function formatDateTimeShort(ms, hour12) {
    return formatDateShort(ms) + ", " + formatTime(ms, hour12);
  }

  function tzOffsetLabel(ms) {
    var off = -new Date(ms).getTimezoneOffset();
    var sign = off >= 0 ? "+" : "-";
    var a = Math.abs(off);
    return "UTC" + sign + pad2(Math.floor(a / 60)) + ":" + pad2(a % 60);
  }

  var COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  var COMPASS_LONG = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
  function compassPoint(az) {
    var i = Math.round(norm360(az) / 45) % 8;
    return { short: COMPASS[i], long: COMPASS_LONG[i] };
  }

  root.SC = {
    SUNRISE_ELEV: SUNRISE_ELEV,
    GOLDEN_LOW: GOLDEN_LOW,
    GOLDEN_HIGH: GOLDEN_HIGH,
    CIVIL: CIVIL,
    NAUTICAL: NAUTICAL,
    ASTRONOMICAL: ASTRONOMICAL,
    PREF_KEY: PREF_KEY,
    makeError: makeError,
    fetchJson: fetchJson,
    makeLocation: makeLocation,
    locationLabel: locationLabel,
    coordinatesText: coordinatesText,
    deviceTimeZone: deviceTimeZone,
    defaultHour12: defaultHour12,
    defaultValue: defaultValue,
    readPrefs: readPrefs,
    writePrefs: writePrefs,
    searchCities: searchCities,
    normalizeZip: normalizeZip,
    lookupZip: lookupZip,
    solarPosition: solarPosition,
    computeDay: computeDay,
    sunNow: sunNow,
    moonInfo: moonInfo,
    moonLitPath: moonLitPath,
    formatTime: formatTime,
    formatTimeRange: formatTimeRange,
    formatCountdown: formatCountdown,
    formatDuration: formatDuration,
    formatDateFull: formatDateFull,
    formatDateShort: formatDateShort,
    formatDateTimeShort: formatDateTimeShort,
    tzOffsetLabel: tzOffsetLabel,
    compassPoint: compassPoint
  };
})(window);
