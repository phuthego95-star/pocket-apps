/* Air Brief — air, heat and UV in one outdoor verdict.
 *
 * No network here. Everything is arithmetic over the values the API layer
 * fetched, plus the EPA AQI category names and standard heat-index/UV
 * guidance. The rules are deliberately small and readable; the README lists
 * every threshold.
 */

window.AB = window.AB || {};

(function (AB) {
  "use strict";

  /* ------------------------------------------------------------- categories */

  var AQI_BANDS = [
    { max: 50, label: "Good", tone: "good" },
    { max: 100, label: "Moderate", tone: "moderate" },
    { max: 150, label: "Unhealthy for sensitive groups", short: "Sensitive groups", tone: "usg" },
    { max: 200, label: "Unhealthy", tone: "unhealthy" },
    { max: 300, label: "Very unhealthy", tone: "very" },
    { max: Infinity, label: "Hazardous", tone: "hazard" }
  ];

  AB.AQI_BANDS = AQI_BANDS;

  AB.aqiCategory = function (aqi) {
    var v = numberOrNull(aqi);
    if (v === null) return { label: "No data", short: "No data", tone: "none" };
    for (var i = 0; i < AQI_BANDS.length; i++) {
      if (v <= AQI_BANDS[i].max) return AQI_BANDS[i];
    }
    return AQI_BANDS[AQI_BANDS.length - 1];
  };

  AB.uvCategory = function (uv) {
    var v = numberOrNull(uv);
    if (v === null) return { label: "No data", tone: "none" };
    if (v < 3) return { label: "Low", tone: "good" };
    if (v < 6) return { label: "Moderate", tone: "moderate" };
    if (v < 8) return { label: "High", tone: "usg" };
    if (v < 11) return { label: "Very high", tone: "unhealthy" };
    return { label: "Extreme", tone: "very" };
  };

  /* ------------------------------------------------------------ heat index */

  /* NWS Rothfusz regression with the two standard adjustments. Heat index is
   * only defined in the shade; the app says so on the about page. */
  AB.heatIndex = function (tempF, humidity) {
    var T = numberOrNull(tempF);
    var R = numberOrNull(humidity);
    if (T === null || R === null) return null;
    if (T < 80) return T;

    var hi =
      -42.379 +
      2.04901523 * T +
      10.14333127 * R -
      0.22475541 * T * R -
      0.00683783 * T * T -
      0.05481717 * R * R +
      0.00122874 * T * T * R +
      0.00085282 * T * R * R -
      0.00000199 * T * T * R * R;

    if (R < 13 && T >= 80 && T <= 112) {
      hi -= ((13 - R) / 4) * Math.sqrt((17 - Math.abs(T - 95)) / 17);
    }
    if (R > 85 && T >= 80 && T <= 87) {
      hi += ((R - 85) / 10) * ((87 - T) / 5);
    }
    return hi;
  };

  /* ------------------------------------------------------ PM2.5 sub-index */

  /* EPA 2024 PM2.5 breakpoints (µg/m³, 24-hour), used only to judge whether
   * fine particles are the main driver of the overall AQI. */
  var PM25_BREAKS = [
    [0.0, 9.0, 0, 50],
    [9.1, 35.4, 51, 100],
    [35.5, 55.4, 101, 150],
    [55.5, 125.4, 151, 200],
    [125.5, 225.4, 201, 300],
    [225.5, 325.4, 301, 500]
  ];

  AB.pm25SubIndex = function (pm25) {
    var c = numberOrNull(pm25);
    if (c === null || c < 0) return null;
    for (var i = 0; i < PM25_BREAKS.length; i++) {
      var b = PM25_BREAKS[i];
      if (c <= b[1]) {
        var aqi = ((b[3] - b[2]) / (b[1] - b[0])) * (c - b[0]) + b[2];
        return Math.round(aqi);
      }
    }
    return 500;
  };

  /* --------------------------------------------------------------- verdict */

  function rule(id, level, tone, title, sentence, reason) {
    return { id: id, level: level, tone: tone, title: title, sentence: sentence, reason: reason };
  }

  AB.verdict = function (input) {
    input = input || {};
    var aqi = numberOrNull(input.aqi);
    var heat = numberOrNull(input.heatIndex);
    var uv = numberOrNull(input.uv);
    var cat = AB.aqiCategory(aqi);
    var uvCat = AB.uvCategory(uv);
    var rules = [];

    if (aqi !== null) {
      if (aqi > 200) {
        rules.push(rule("aqi-very", 3, "bad", "Stay inside",
          "The air is hazardous. Keep outdoor time to a minimum and move exercise indoors.",
          "US AQI " + Math.round(aqi) + " \u2014 " + cat.label));
      } else if (aqi >= 151) {
        rules.push(rule("aqi-unhealthy", 3, "bad", "Move it indoors",
          "The air is unhealthy for everyone. Skip the outdoor workout, or keep it very short and easy.",
          "US AQI " + Math.round(aqi) + " \u2014 " + cat.label));
      } else if (aqi >= 101) {
        rules.push(rule("aqi-usg", 2, "caution", "Shorten it",
          "The air is unhealthy for sensitive groups. Keep hard efforts short, and consider moving them indoors.",
          "US AQI " + Math.round(aqi) + " \u2014 " + cat.label));
      }
    }

    if (heat !== null && heat >= 103) {
      rules.push(rule("heat-danger", 3, "bad", "Move it indoors",
        "The heat index is in the danger range. Exercise indoors, or wait for a cooler hour.",
        "Heat index " + Math.round(heat) + "\u00b0F \u2014 danger range"));
    }

    if (uv !== null && uv >= 8) {
      rules.push(rule("uv-very-high", 2, "caution", "Cover up or wait",
        "UV is very high. Untanned skin can burn in about 15\u201325 minutes \u2014 go earlier or later, and cover up.",
        "UV index " + round1(uv) + " \u2014 " + uvCat.label.toLowerCase()));
    }

    if (aqi !== null && aqi >= 51 && aqi <= 100) {
      rules.push(rule("aqi-moderate", 2, "caution", "Fine with care",
        "The air is moderate. Most people are fine; sensitive groups should watch for symptoms on hard efforts.",
        "US AQI " + Math.round(aqi) + " \u2014 " + cat.label));
    }

    if (heat !== null && heat >= 90 && heat < 103) {
      rules.push(rule("heat-hot", 2, "caution", "Fine with care",
        "The air is okay, but it is hot. Go early, carry water, and cut the effort short if you feel it.",
        "Heat index " + Math.round(heat) + "\u00b0F \u2014 hot"));
    }

    if (!rules.length) {
      if (aqi === null && heat === null && uv === null) {
        return {
          tone: "caution",
          title: "Not enough data",
          sentence: "The air, heat and UV values were all missing from this forecast, so there is no verdict to give.",
          reasons: [],
          ruleIds: [],
          category: cat
        };
      }
      var reasons = [];
      if (aqi !== null) reasons.push("US AQI " + Math.round(aqi) + " \u2014 " + cat.label);
      if (heat !== null) reasons.push("Heat index " + Math.round(heat) + "\u00b0F \u2014 below 90\u00b0F");
      if (uv !== null) reasons.push("UV index " + round1(uv) + " \u2014 " + uvCat.label.toLowerCase());
      return {
        tone: "good",
        title: "Good to go",
        sentence: "Air is good and heat and UV are low. A normal outdoor session is fine.",
        reasons: reasons,
        ruleIds: ["good"],
        category: cat
      };
    }

    var best = rules[0];
    for (var i = 1; i < rules.length; i++) {
      if (rules[i].level > best.level) best = rules[i];
    }

    return {
      tone: best.tone,
      title: best.title,
      sentence: best.sentence,
      reasons: rules.map(function (r) { return r.reason; }),
      ruleIds: rules.map(function (r) { return r.id; }),
      category: cat
    };
  };

  /* --------------------------------------------------------------- display */

  AB.formatTime = function (iso) {
    var m = /T(\d{2}):(\d{2})/.exec(String(iso || ""));
    if (!m) return "";
    var h = parseInt(m[1], 10);
    var min = m[2];
    var ampm = h < 12 ? "AM" : "PM";
    var h12 = h % 12 || 12;
    return h12 + ":" + min + " " + ampm;
  };

  AB.hourLabel = function (iso) {
    var m = /T(\d{2}):/.exec(String(iso || ""));
    if (!m) return "";
    var h = parseInt(m[1], 10);
    var ampm = h < 12 ? "AM" : "PM";
    return (h % 12 || 12) + " " + ampm;
  };

  AB.dayLabel = function (dateStr) {
    if (!dateStr) return "";
    var d = new Date(String(dateStr) + "T12:00:00");
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  };

  AB.round1 = round1;

  function round1(n) {
    return Math.round(Number(n) * 10) / 10;
  }

  function numberOrNull(v) {
    if (v === null || v === undefined || v === "") return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  }
})(window.AB);
