/* Drug Lens — data layer.
 *
 * Section vocabulary for the two label formats (prescription and OTC), plus
 * small helpers. No medical logic lives here: the app never interprets the
 * text, it only orders and displays what the manufacturer filed.
 */

window.DL = window.DL || {};

(function (DL) {
  "use strict";

  DL.SECTIONS = [
    { key: "indications_and_usage", title: "What it is approved for" },
    { key: "dosage_and_administration", title: "Dosage and administration" },
    { key: "dosage_forms_and_strengths", title: "Forms and strengths" },
    { key: "warnings_and_cautions", title: "Warnings and cautions" },
    { key: "drug_interactions", title: "Drug interactions" },
    { key: "contraindications", title: "Contraindications" },
    { key: "adverse_reactions", title: "Adverse reactions" },
    { key: "use_in_specific_populations", title: "Pregnancy, children and older adults" },
    { key: "pregnancy", title: "Pregnancy" },
    { key: "nursing_mothers", title: "Nursing" },
    { key: "pediatric_use", title: "Children" },
    { key: "geriatric_use", title: "Older adults" },
    { key: "storage_and_handling", title: "Storage" }
  ];

  DL.OTC_SECTIONS = [
    { key: "active_ingredient", title: "Active ingredient" },
    { key: "purpose", title: "Purpose" },
    { key: "do_not_use", title: "Do not use" },
    { key: "ask_doctor", title: "Ask a doctor before use" },
    { key: "ask_doctor_or_pharmacist", title: "Ask a doctor or pharmacist" },
    { key: "when_using", title: "When using this product" },
    { key: "stop_use", title: "Stop use and ask a doctor" },
    { key: "directions", title: "Directions" },
    { key: "other_information", title: "Other information" },
    { key: "inactive_ingredient", title: "Inactive ingredients" },
    { key: "keep_out_of_reach_of_children", title: "Keep out of reach of children" }
  ];

  DL.LIMITS = { perDay: 1000 };

  DL.escape = function (value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  };

  /* openFDA label sections are arrays of strings; sometimes a single string. */
  DL.text = function (value) {
    if (!value) return "";
    if (Array.isArray(value)) return value.filter(Boolean).join("\n\n");
    return String(value);
  };

  DL.first = function (value) {
    if (!value) return "";
    if (Array.isArray(value)) return String(value[0] || "");
    return String(value);
  };

  DL.list = function (value) {
    if (!value) return [];
    return Array.isArray(value) ? value.filter(Boolean) : [String(value)];
  };

  /* Labels carry effective_time as YYYYMMDD. */
  DL.effective = function (value) {
    var s = String(value || "").replace(/\D/g, "");
    if (s.length !== 8) return null;
    var d = new Date(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8));
    return isNaN(d.getTime()) ? null : d;
  };

  DL.formatDate = function (date) {
    if (!date) return "";
    try {
      return date.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
    } catch (e) {
      return date.toISOString().slice(0, 10);
    }
  };

  DL.relative = function (date) {
    if (!date) return "";
    var mins = Math.round((Date.now() - date.getTime()) / 60000);
    if (mins < 1) return "just now";
    if (mins < 60) return mins + " min ago";
    var hours = Math.round(mins / 60);
    if (hours < 24) return hours + (hours === 1 ? " hour ago" : " hours ago");
    var days = Math.round(hours / 24);
    if (days < 30) return days + (days === 1 ? " day ago" : " days ago");
    return DL.formatDate(date);
  };

  /* "atorvastatin calcium" -> "atorvastatin", so salt forms still match. */
  DL.genericBase = function (name) {
    return String(name || "")
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, " ")
      .split(/\s+/)
      .filter(Boolean)[0] || "";
  };

  /* "HUMAN PRESCRIPTION DRUG" -> "Rx", "HUMAN OTC DRUG" -> "OTC". */
  DL.shortType = function (value) {
    var t = String(value || "").toUpperCase();
    if (t.indexOf("OTC") !== -1) return "OTC";
    if (t.indexOf("PRESCRIPTION") !== -1) return "Rx";
    return "";
  };

  DL.titleCase = function (value) {
    var s = String(value || "").trim();
    if (!s || s !== s.toUpperCase()) return s;
    return s.toLowerCase().replace(/(^|[\s\-/])([a-z])/g, function (m, sep, ch) {
      return sep + ch.toUpperCase();
    });
  };
})(window.DL);
