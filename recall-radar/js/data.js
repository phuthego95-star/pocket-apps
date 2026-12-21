/* Recall Radar — data layer.
 *
 * Small, explicit tables: what an FDA class means, which openFDA endpoints
 * exist, and the vocabulary used to explain a recall to someone who is not a
 * regulator. Everything here is static copy or a pure helper.
 */

window.RR = window.RR || {};

(function (RR) {
  "use strict";

  /* The FDA's own definitions, shortened but not softened. */
  RR.CLASSES = {
    "Class I": {
      key: "i",
      blurb: "Reasonable probability that using the product will cause serious harm or death.",
      detail:
        "The worst category. Undeclared peanuts in a product sold nationwide, a drug with the wrong active ingredient, a device that fails during surgery."
    },
    "Class II": {
      key: "ii",
      blurb: "May cause temporary or medically reversible harm; serious harm is unlikely.",
      detail:
        "Most food recalls land here: metal fragments, a mislabelled ingredient, Listeria found in a sample, a short fill. Not trivial, but usually survivable."
    },
    "Class III": {
      key: "iii",
      blurb: "Unlikely to cause harm — usually a labelling or paperwork defect.",
      detail:
        "Wrong font size on a warning, a missing lot code, a product packed in the wrong box. The product often works; the label is what is broken."
    }
  };

  RR.classKey = function (classification) {
    var c = String(classification || "").toLowerCase();
    if (c.indexOf("class i") === 0 && c.indexOf("class ii") !== 0 && c.indexOf("class iii") !== 0) return "i";
    if (c.indexOf("class iii") === 0) return "iii";
    if (c.indexOf("class ii") === 0) return "ii";
    return "";
  };

  RR.classLabel = function (key) {
    if (key === "i") return "Class I";
    if (key === "ii") return "Class II";
    if (key === "iii") return "Class III";
    return "Unclassified";
  };

  /* openFDA datasets, in the order results are merged. */
  RR.TYPES = [
    { id: "food", label: "Food", path: "food/enforcement.json", noun: "food" },
    { id: "drug", label: "Drugs", path: "drug/enforcement.json", noun: "drug" },
    { id: "device", label: "Devices", path: "device/enforcement.json", noun: "device" }
  ];

  RR.typeById = function (id) {
    for (var i = 0; i < RR.TYPES.length; i++) if (RR.TYPES[i].id === id) return RR.TYPES[i];
    return null;
  };

  /* openFDA's unauthenticated quota, per IP. Shown in the header so the app
   * never silently stops working. */
  RR.LIMITS = { perDay: 1000, perMinute: 240 };

  RR.VIN_RE = /^[A-HJ-NPR-Z0-9]{17}$/;

  /* NHTSA shouts: "HONDA", "MARYSVILLE". Fix only strings that are entirely
   * uppercase, so "CR-V" and "MDX" survive untitled. */
  RR.titleCase = function (value) {
    var s = String(value == null ? "" : value).trim();
    if (!s || s !== s.toUpperCase()) return s;
    return s
      .toLowerCase()
      .replace(/(^|[\s\-/])([a-z])/g, function (m, sep, ch) { return sep + ch.toUpperCase(); });
  };

  RR.escape = function (value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  };

  /* openFDA dates are YYYYMMDD strings. */
  RR.parseFdaDate = function (value) {
    var s = String(value || "").replace(/\D/g, "");
    if (s.length !== 8) return null;
    var d = new Date(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8));
    return isNaN(d.getTime()) ? null : d;
  };

  /* NHTSA sends dd/mm/yyyy. */
  RR.parseNhtsaDate = function (value) {
    var m = String(value || "").match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (!m) return null;
    return new Date(+m[3], +m[2] - 1, +m[1]);
  };

  RR.formatDate = function (date) {
    if (!date) return "";
    try {
      return date.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
    } catch (e) {
      return date.toISOString().slice(0, 10);
    }
  };

  RR.relative = function (date) {
    if (!date) return "";
    var mins = Math.round((Date.now() - date.getTime()) / 60000);
    if (mins < 1) return "just now";
    if (mins < 60) return mins + " min ago";
    var hours = Math.round(mins / 60);
    if (hours < 24) return hours + (hours === 1 ? " hour ago" : " hours ago");
    var days = Math.round(hours / 24);
    if (days < 30) return days + (days === 1 ? " day ago" : " days ago");
    return RR.formatDate(date);
  };

  /* Recall numbers look like H-0239-2027 (food), D-0123-2026 (drug),
   * Z-0001-2026 (device). Useful for searching straight from a label. */
  RR.looksLikeRecallNumber = function (q) {
    return /^[A-Z]-\d{4}-\d{4}$/i.test(String(q || "").trim());
  };

  RR.brandId = function (name) {
    return "b:" + String(name || "").toLowerCase().replace(/\s+/g, " ").trim();
  };

  RR.vehicleId = function (v) {
    return v.vin ? v.vin.toUpperCase() : "m:" + [v.make, v.model, v.year].join("|").toLowerCase();
  };
})(window.RR);
