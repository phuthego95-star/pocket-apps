/* Supplement Check — label parser and findings engine.
 *
 * Entirely local: no network, no API. It reads pasted Supplement Facts text,
 * works out what the label says (and what it refuses to say), matches
 * ingredients against the hand-written knowledge base in kb.js, and returns
 * findings. It never produces a numeric grade, and it never says a product is
 * safe.
 */

window.SC = window.SC || {};

(function (SC) {
  "use strict";

  var KB = SC.KB || [];

  /* ------------------------------------------------------------ formatting */

  function fmtNumber(n) {
    if (n === null || n === undefined || isNaN(n)) return "";
    var rounded = Math.round(n * 10) / 10;
    return rounded.toLocaleString("en-US", { maximumFractionDigits: 1 });
  }

  function fmtAmount(amount, unit) {
    if (amount === null || amount === undefined) return "";
    var u = String(unit || "");
    if (u.toLowerCase() === "cfu") u = "CFU";
    if (u.toLowerCase() === "billion") return fmtNumber(amount) + " billion CFU";
    return fmtNumber(amount) + (u ? " " + u : "");
  }

  function fmtPct(n) {
    if (n === null || n === undefined || isNaN(n)) return "";
    return Math.round(n).toLocaleString("en-US") + "%";
  }

  SC.fmt = { number: fmtNumber, amount: fmtAmount, pct: fmtPct };

  /* --------------------------------------------------------- normalisation */

  function norm(s) {
    return String(s == null ? "" : s)
      .toLowerCase()
      .replace(/[\u00ae\u2122\u00a9]/g, " ")
      .replace(/[^a-z0-9]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function escapeRe(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  /* Every alias and canonical name, longest first, so "calcium pantothenate"
   * is tried before "calcium". Matching is on whole words only. */
  var ALIASES = [];
  (function buildIndex() {
    var seen = {};
    KB.forEach(function (entry) {
      [entry.name].concat(entry.aliases || []).forEach(function (alias) {
        var n = norm(alias);
        if (!n || seen[n]) return;
        seen[n] = true;
        ALIASES.push({ n: n, entry: entry });
      });
    });
    ALIASES.sort(function (a, b) { return b.n.length - a.n.length; });
    ALIASES.forEach(function (a) {
      a.re = new RegExp("(?:^| )" + escapeRe(a.n) + "(?:s|es)?(?= |$)");
    });
  })();

  function matchKB(rawName) {
    var s = norm(rawName);
    if (!s) return null;
    for (var i = 0; i < ALIASES.length; i++) {
      if (ALIASES[i].re.test(s)) return ALIASES[i].entry;
    }
    return null;
  }

  function entryByName(name) {
    for (var i = 0; i < KB.length; i++) if (KB[i].name === name) return KB[i];
    return null;
  }

  SC.matchKB = matchKB;
  SC.entryByName = entryByName;

  SC.searchKB = function (query) {
    var q = norm(query);
    if (!q) return KB.slice();
    return KB.filter(function (e) {
      var hay = norm([e.name, (e.aliases || []).join(" "), e.note, SC.GROUPS[e.group] || ""].join(" "));
      return q.split(" ").every(function (w) { return hay.indexOf(w) !== -1; });
    });
  };

  /* --------------------------------------------------------------- parsing */

  var UNITS = "mcg|\u00b5g|\u03bcg|ug|mg|kg|g|iu|ml|cfu|billion";
  var AMOUNT_SRC = "(\\d[\\d,]*(?:\\.\\d+)?)\\s*(" + UNITS + ")(?:\\s*(?:cfu|cfus))?\\b";
  var DV_RE = /(\d[\d,]*(?:\.\d+)?)\s*%/;

  function amountRe() { return new RegExp(AMOUNT_SRC, "i"); }
  function amountReGlobal() { return new RegExp(AMOUNT_SRC, "gi"); }

  function num(s) { return parseFloat(String(s).replace(/,/g, "")); }

  function normUnit(u) {
    u = String(u || "").toLowerCase();
    if (u === "mcg" || u === "\u00b5g" || u === "\u03bcg" || u === "ug") return "mcg";
    if (u === "iu") return "IU";
    if (u === "cfu") return "cfu";
    if (u === "billion") return "billion";
    if (u === "g") return "g";
    if (u === "kg") return "kg";
    if (u === "ml") return "ml";
    if (u === "mg") return "mg";
    return u;
  }

  function toMcg(amount, unit) {
    switch (String(unit || "").toLowerCase()) {
      case "mcg": case "ug": case "\u00b5g": case "\u03bcg": return amount;
      case "mg": return amount * 1000;
      case "g": return amount * 1e6;
      case "kg": return amount * 1e9;
      default: return null;
    }
  }

  var NOISE_LINE_RE = /^(supplement facts|amount per serving|%?\s*daily value|daily value|serving size|serving sizes?|servings per container|calories|calories from fat|total fat|saturated fat|trans fat|polyunsaturated fat|monounsaturated fat|cholesterol|total carbohydrate|total carbohydrates|total sugars|added sugars|includes .*added sugars|sugar alcohol|net carbs|protein|dietary fiber|fiber|store in|directions|suggested use|suggested usage|warnings?|caution|keep out of reach|distributed by|manufactured|questions|contains)\b/i;

  function isNoiseLine(line) {
    var t = String(line || "").replace(/^[\s*\u2020\u2021\u25aa\u25e6-]+/, "").trim();
    if (!t) return true;
    if (NOISE_LINE_RE.test(t)) return true;
    if (/^[*\u2020\u2021]/.test(t) && /daily value/i.test(t)) return true;
    return false;
  }

  function stripParens(s) { return String(s || "").replace(/\([^()]*\)/g, " "); }

  /* "500 mg 50%" -> fragments. Parentheticals become `form` (e.g. "as
   * cholecalciferol") unless they hold the amount, as in "Caffeine (250 mg)". */
  function parseFragment(frag) {
    var raw = String(frag || "").trim();
    var parens = [];
    var work = raw.replace(/\(([^()]*)\)/g, function (m, inner) { parens.push(inner); return " "; });

    var dv = null;
    var dvM = DV_RE.exec(work);
    if (dvM) {
      dv = num(dvM[1]);
      work = work.replace(dvM[0], " ");
    }

    var amount = null, unit = null;
    var amtM = amountRe().exec(work);
    if (amtM) {
      amount = num(amtM[1]);
      unit = normUnit(amtM[2]);
      work = work.slice(0, amtM.index) + " " + work.slice(amtM.index + amtM[0].length);
    } else {
      for (var i = 0; i < parens.length; i++) {
        var pm = amountRe().exec(parens[i]);
        if (pm) {
          amount = num(pm[1]);
          unit = normUnit(pm[2]);
          parens.splice(i, 1);
          break;
        }
      }
    }

    var name = work
      .replace(/[:\-\u2013\u2014,;]+$/g, "")
      .replace(/^[:\-\u2013\u2014,;\s]+/g, "")
      .replace(/\s+\b(?:DFE|NE|RAE)\b\s*$/i, "")
      .replace(/\s+/g, " ")
      .trim();

    var form = parens
      .map(function (p) { return p.replace(/^\s*as\s+/i, "").replace(/^[\s,;]+|[\s,;]+$/g, ""); })
      .filter(function (p) {
        return p && !/^%?\s*(dv|daily value)\s*$/i.test(p) && !/^[\d,.\s]+\s*[a-z\u00b5\u03bc]*\.?$/i.test(p) && p.length <= 80;
      })
      .join(" ");

    return { raw: raw, name: name, form: form, amount: amount, unit: unit, dv: dv };
  }

  function isBlendLine(line) {
    if (/proprietary/i.test(line)) return true;
    if (/\b(blend|matrix|stack|cocktail)\b/i.test(line)) return true;
    if (/\bcomplex\b/i.test(line) && (amountRe().test(stripParens(line)) || /\([^()]*,[^()]*\)/.test(line))) return true;
    return false;
  }

  /* Read a blend line (and, if needed, the following list lines). Sub-ingredients
   * may carry their own amount, but usually do not. */
  function readBlend(lines, start) {
    var raw = lines[start].trim();
    var parens = [];
    var work = raw.replace(/\(([^()]*)\)/g, function (m, inner) { parens.push(inner); return " "; });

    var total = null;
    var amtM = amountRe().exec(work);
    if (amtM) {
      total = { amount: num(amtM[1]), unit: normUnit(amtM[2]) };
      work = work.slice(0, amtM.index) + " " + work.slice(amtM.index + amtM[0].length);
    }

    var subChunks = [];
    parens.forEach(function (p) {
      var t = p.trim();
      if (!total) {
        var pm = amountRe().exec(t);
        if (pm && t.replace(pm[0], "").replace(/[,\s]/g, "") === "") {
          total = { amount: num(pm[1]), unit: normUnit(pm[2]) };
          return;
        }
      }
      if (t) subChunks.push(t);
    });

    var name = work.replace(/[:\-\u2013\u2014,;]+$/g, "").replace(/\s+/g, " ").trim();
    if (name.indexOf(":") !== -1) {
      var idx = name.indexOf(":");
      subChunks.push(name.slice(idx + 1).trim());
      name = name.slice(0, idx).trim();
    }
    if (!name) name = "Blend";

    var next = start + 1;
    var inlineSubs = subChunks.join(", ").replace(/^[\s,;:\-\u2013\u2014]+/, "").trim();
    if (!inlineSubs) {
      var collected = [];
      while (next < lines.length && collected.length < 60) {
        var ln = String(lines[next] || "").trim();
        if (!ln) break;
        if (isNoiseLine(ln)) break;
        if (isBlendLine(ln)) break;
        if (amountRe().test(stripParens(ln))) break;
        collected.push(ln);
        next++;
      }
      inlineSubs = collected.join(", ");
    }

    var subTexts = inlineSubs.split(/[,;\n]+/).map(function (s) { return s.trim(); }).filter(Boolean);
    var subs = [];
    subTexts.forEach(function (t) {
      var pf = parseFragment(t);
      if (!pf.name || !/[a-z]/i.test(pf.name)) return;
      if (NOISE_LINE_RE.test(pf.name)) return;
      if (pf.name.length > 90) return;
      subs.push(pf);
    });

    return {
      blend: {
        name: name,
        totalAmount: total ? total.amount : null,
        totalUnit: total ? total.unit : null,
        subs: subs,
        raw: raw
      },
      next: next
    };
  }

  /* Split a single line that holds several comma-separated ingredients, but
   * only when every piece has its own amount or %DV (so "1,000 mg" is safe).
   * A comma only separates pieces when whitespace follows it, which keeps
   * thousands separators like "2,941%" in one piece. */
  function splitMulti(line) {
    if (!/,\s/.test(line)) return [line];
    var segs = line.split(/,\s+/);
    if (segs.length < 2) return [line];
    var ok = segs.every(function (p) {
      var s = stripParens(p);
      return amountRe().test(s) || DV_RE.test(s);
    });
    return ok ? segs : [line];
  }

  function extractServing(text) {
    var m = /(?:serving\s*size|servings?\s*size)\s*[:\-\u2013]?\s*([^\n;]+)/i.exec(text);
    if (!m) return "";
    return m[1].replace(/\s+/g, " ").trim().slice(0, 80);
  }

  function splitOther(text) {
    var m = /(?:^|\n)[ \t]*other\s+ingredients?\s*[:\-\u2013]?\s*/i.exec(text);
    if (!m) return { actives: text, other: "" };
    var before = text.slice(0, m.index);
    var after = text.slice(m.index + m[0].length);
    var lines = after.split("\n");
    var otherLines = [], restLines = [], stopped = false;
    var STOP = /^(directions|suggested use|suggested usage|warnings?|caution|keep out of reach|distributed by|manufactured (?:for|by)|questions|store in|refrigerate|contains\s*:)/i;
    for (var i = 0; i < lines.length; i++) {
      var tr = lines[i].trim();
      if (!stopped && tr && STOP.test(tr)) stopped = true;
      if (stopped) restLines.push(lines[i]);
      else otherLines.push(lines[i]);
    }
    return {
      actives: before + "\n" + restLines.join("\n"),
      other: otherLines.join(" ").replace(/\s+/g, " ").trim()
    };
  }

  function cleanText(raw) {
    return String(raw == null ? "" : raw)
      .replace(/\r\n?/g, "\n")
      .replace(/[\u2022\u25cf\u25aa\u25e6\u2023\u00b7\u2219\u25cb]/g, "\n")
      .replace(/\u00a0/g, " ")
      .replace(/\t/g, "  ");
  }

  function makeItem(pf, blend) {
    return {
      raw: pf.raw,
      name: pf.name,
      form: pf.form,
      amount: pf.amount,
      unit: pf.unit,
      dv: pf.dv,
      inBlend: !!blend,
      blendName: blend ? blend.name : "",
      entry: matchKB(pf.name + " " + pf.form)
    };
  }

  /* ------------------------------------------------------------- analysis */

  function analyse(rawText, opts) {
    opts = opts || {};
    var text = cleanText(rawText);
    if (!text.trim()) return null;

    var serving = extractServing(text) || String(opts.serving || "").trim().slice(0, 80);
    var split = splitOther(text);
    var other = split.other;

    var lines = split.actives.split("\n");
    var items = [];
    var blends = [];
    var i = 0;
    while (i < lines.length) {
      var line = lines[i].trim();
      if (!line) { i++; continue; }
      if (isNoiseLine(line)) { i++; continue; }

      if (isBlendLine(line)) {
        var res = readBlend(lines, i);
        if (res && res.blend.subs.length >= 0) {
          blends.push(res.blend);
          res.blend.subs.forEach(function (s) { items.push(makeItem(s, res.blend)); });
          i = res.next;
          continue;
        }
      }

      var parts = splitMulti(line.replace(/[;|]+/g, " ; "));
      parts.forEach(function (pp) {
        pp.split(/\s*;\s*/).forEach(function (piece) {
          var pf = parseFragment(piece);
          if (!pf.name || !/[a-z]/i.test(pf.name)) return;
          if (pf.name.length > 90) return;
          // A top-level ingredient must state an amount or a %DV; otherwise it is
          // a header or a stray line, not a Supplement Facts row.
          if (pf.amount === null && pf.dv === null) return;
          if (NOISE_LINE_RE.test(pf.name)) return;
          items.push(makeItem(pf, null));
        });
      });
      i++;
    }

    var findings = [];
    function add(level, title, text, tag) {
      findings.push({ level: level, title: title, text: text, tag: tag || "general" });
    }

    /* ---- proprietary blends: always the first thing to explain */
    blends.forEach(function (b) {
      var subs = b.subs;
      var n = subs.length;
      var totalTxt = b.totalAmount !== null ? fmtAmount(b.totalAmount, b.totalUnit) : null;
      var textParts = [];
      if (totalTxt) {
        textParts.push(
          totalTxt + " of " + b.name + " is shared by " +
          (n ? n + (n === 1 ? " ingredient" : " ingredients") + " (" + subs.map(function (s) { return s.name; }).join(", ") + ")" : "an unlisted number of ingredients") + "."
        );
      } else {
        textParts.push(
          b.name + " states no total amount" +
          (n ? ", just a list of " + n + " ingredients (" + subs.map(function (s) { return s.name; }).join(", ") + ")" : " and no ingredient amounts") + "."
        );
      }
      var disclosed = subs.filter(function (s) { return s.amount !== null; });
      if (disclosed.length) {
        textParts.push(
          disclosed.length + " of " + n + " states its own amount (" +
          disclosed.map(function (s) { return s.name + " " + fmtAmount(s.amount, s.unit); }).join(", ") +
          "); the rest could be any dose."
        );
      } else if (n) {
        textParts.push("None of them states its own amount.");
      }
      textParts.push("Without individual doses you cannot tell whether an effective dose is present or whether any dose is near a safety limit — the blend hides both.");
      add("high", "Proprietary blend: " + b.name, textParts.join(" "), "blend");
    });

    /* ---- match entries */
    var byEntry = {};
    var matched = [];
    items.forEach(function (it) {
      if (!it.entry) return;
      if (!byEntry[it.entry.name]) {
        byEntry[it.entry.name] = { entry: it.entry, items: [] };
        matched.push(byEntry[it.entry.name]);
      }
      byEntry[it.entry.name].items.push(it);
    });

    /* Measure one parsed amount as { amount, unit } in mass units (no IU). */
    function measure(it, entry) {
      if (it.amount === null) return null;
      if (it.unit === "IU") {
        if (entry && entry.iu) {
          return { amount: it.amount * entry.iu.factor, unit: entry.iu.unit, fromIU: true };
        }
        return { amount: it.amount, unit: "IU", fromIU: true };
      }
      if (it.unit === "g") return { amount: it.amount * 1000, unit: "mg" };
      if (it.unit === "kg") return { amount: it.amount * 1e6, unit: "mg" };
      if (it.unit === "mcg" || it.unit === "mg") return { amount: it.amount, unit: it.unit };
      return { amount: it.amount, unit: it.unit };
    }

    var pctDvCount = items.filter(function (it) { return it.dv !== null; }).length;

    function ulNote(e, got, lim) {
      if (!e.ul) return "No upper limit is established for this nutrient.";
      var limTxt = fmtAmount(e.ul.amount, e.ul.unit) + " for " + e.ul.who;
      if (got === null || lim === null) return "The adult upper limit is " + limTxt + ".";
      if (got === lim) return "That is exactly at the upper limit of " + limTxt + ".";
      if (got > lim) return "That is above the upper limit of " + limTxt + ".";
      return "It is still under the upper limit of " + limTxt + ".";
    }

    matched.forEach(function (m) {
      var e = m.entry;
      var known = m.items.filter(function (x) { return x.amount !== null; });
      var labelDv = null;
      m.items.forEach(function (x) { if (x.dv !== null) labelDv = x.dv; });
      var added = false;
      function fire(level, title, text, tag) {
        added = true;
        add(level, title, text, tag || e.group);
      }

      /* caffeine gets its own arithmetic and the 400 mg reference */
      if (e.name === "Caffeine") {
        var cKnown = known.filter(function (x) { return x.unit !== "cfu" && x.unit !== "billion" && x.unit !== "ml"; });
        if (!cKnown.length) {
          fire("moderate", "Caffeine is named, but its dose is hidden",
            "Caffeine appears inside a blend without an amount. " + e.note);
          return;
        }
        var cm = measure(cKnown[0], e);
        var cMg = cm ? toMcg(cm.amount, cm.unit) : null;
        cMg = cMg === null ? null : cMg / 1000;
        if (cMg === null) {
          fire("moderate", "Caffeine: " + fmtAmount(cKnown[0].amount, cKnown[0].unit),
            e.note + " FDA has said 400 mg a day is not generally associated with dangerous effects in healthy adults.");
          return;
        }
        var over = cMg > 400;
        fire(over ? "high" : "moderate",
          "Caffeine: " + fmtAmount(cMg, "mg") + (over ? " — above the 400 mg reference" : " per serving"),
          cKnown[0].raw !== cKnown[0].name
            ? "This serving lists " + fmtAmount(cKnown[0].amount, cKnown[0].unit) + " of caffeine. " + e.note + " FDA has said 400 mg a day is not generally associated with dangerous effects in healthy adults; " + (over ? "this single serving is above that figure, and it is a general statement, not a personal limit." : "this serving uses " + fmtPct(cMg / 400 * 100) + " of that figure, and it counts toward a day's total from all sources.")
            : e.note + " FDA has said 400 mg a day is not generally associated with dangerous effects in healthy adults; " + (over ? "this single serving is above that figure, and it is a general statement, not a personal limit." : "this serving uses " + fmtPct(cMg / 400 * 100) + " of that figure, and it counts toward a day's total from all sources.")
        );
        return;
      }

      var it = known[0] || null;
      var m1 = it ? measure(it, e) : null;

      /* ---- nutrients: UL first, then >200% DV */
      if (e.group === "nutrient") {
        var ulHit = false;
        var got = m1 ? toMcg(m1.amount, m1.unit) : null;
        var lim = e.ul ? toMcg(e.ul.amount, e.ul.unit) : null;
        if (got !== null && lim !== null && got > lim) {
          ulHit = true;
          fire("high", e.name + ": " + fmtAmount(it.amount, it.unit) + " \u2014 above the upper limit",
            "One serving provides " + fmtAmount(it.amount, it.unit) + ", which is " + fmtPct(got / lim * 100) +
            " of the tolerable upper intake level for " + e.ul.who + " (" + fmtAmount(e.ul.amount, e.ul.unit) + "). " +
            (m1.fromIU ? "The label states IU; the comparison uses the standard conversion. " : "") + e.note
          );
        }

        var pct = null;
        if (m1 && e.dv) {
          var a = toMcg(m1.amount, m1.unit);
          var d = toMcg(e.dv.amount, e.dv.unit);
          if (a !== null && d !== null) pct = a / d * 100;
        }
        if (pct === null && labelDv !== null) pct = labelDv;

        if (!ulHit && pct !== null && pct > 200) {
          fire("moderate", e.name + ": " + fmtPct(pct) + " of the Daily Value",
            "One serving supplies " + fmtPct(pct) + " of the FDA Daily Value for " + e.name + " (" + fmtAmount(e.dv.amount, e.dv.unit) + ")" +
            (m1 && m1.fromIU ? ", converted from " + fmtAmount(it.amount, it.unit) : "") + "." +
            (m1 && !m1.fromIU && it.unit !== e.dv.unit ? " (" + fmtAmount(it.amount, it.unit) + " per serving.)" : "") + " " +
            ulNote(e, got, lim) + " " + e.note
          );
        }

        if (!added && e.concern === "moderate") {
          fire("moderate", "Worth knowing: " + e.name,
            e.note + (e.ul && it && m1 ? " " + ulNote(e, got, lim) : "") +
            " Evidence: " + e.evidence + "."
          );
        }
        return;
      }

      /* ---- adulterants: highest severity */
      if (e.group === "adulterant") {
        fire("danger", "Withdrawn or adulterant ingredient: " + e.name,
          e.note + " Evidence: " + e.evidence + ". If a product you take lists this, stop and speak to a pharmacist or doctor, and report it to FDA through MedWatch."
        );
        return;
      }

      /* ---- stimulants */
      if (e.group === "stimulant") {
        var d = it ? " — " + fmtAmount(it.amount, it.unit) : " — amount hidden";
        fire(e.concern === "high" ? "high" : "moderate", "Stimulant: " + e.name + d,
          e.note + " Evidence: " + e.evidence + "."
        );
        return;
      }

      /* ---- botanicals and everything else */
      if (e.concern === "high") {
        fire("high", "High-concern ingredient: " + e.name,
          e.note + " Evidence: " + e.evidence + "." +
          (it ? " Listed at " + fmtAmount(it.amount, it.unit) + " per serving." : "")
        );
      } else if (e.concern === "moderate") {
        fire("moderate", "Worth knowing: " + e.name + (it ? " — " + fmtAmount(it.amount, it.unit) : ""),
          e.note + " Evidence: " + e.evidence + "."
        );
      }
    });

    /* ---- label completeness (informational only) */
    var CERT_RE = /third[\s-]*party[\s-]*(tested|certified|verified)|nsf[\s-]*certified(\s*for\s*sport)?|nsf[\s-]*sport|informed[\s-]*(choice|sport)|usp[\s-]*verified|labdoor|consumerlab/i;
    if (!CERT_RE.test(text)) {
      add("info", "No third-party certification statement in what you pasted",
        "Nothing here says NSF Certified for Sport, Informed Choice/Sport or USP Verified. That does not mean the product is untested — only that the pasted text does not claim a certification. Independent testing is the main outside check on supplements; look for a seal on the package itself.",
        "structure");
    }
    if (!serving) {
      add("info", "No serving size found",
        "Nothing in what you pasted states a serving size, so amounts cannot be put in the context of how much you would actually take.",
        "structure");
    }
    if (items.length && pctDvCount === 0) {
      add("info", "No % Daily Value column found",
        "No % DV figures appeared. That is normal for blends but means the label gives no Daily Value reference for any ingredient.",
        "structure");
    }
    if (!other) {
      add("info", "No \u201cOther ingredients\u201d line found",
        "Most US supplement labels end with an \u201cOther Ingredients\u201d section. It may simply not have been pasted, or the product may be imported.",
        "structure");
    }
    if (!items.length) {
      add("moderate", "No ingredients could be read from that text",
        "The parser looks for lines with an amount (for example \u201cVitamin C 500 mg\u201d) or a blend declaration. Paste the Supplement Facts panel or ingredient list, or try an example label.",
        "parse");
    }

    /* ---- verdict */
    var order = { danger: 0, high: 1, moderate: 2, low: 3, info: 4 };
    findings.sort(function (a, b) { return order[a.level] - order[b.level]; });

    var counts = { danger: 0, high: 0, moderate: 0, info: 0, things: 0 };
    findings.forEach(function (f) { if (counts[f.level] !== undefined) counts[f.level]++; });
    counts.things = counts.danger + counts.high + counts.moderate;

    var verdictTitle;
    if (counts.things > 0) {
      verdictTitle = counts.things + (counts.things === 1 ? " thing" : " things") + " the label is hiding";
    } else {
      verdictTitle = "Nothing alarming in what you pasted \u2014 which is not a clean bill of health";
    }

    var verdictSub;
    if (counts.danger > 0) {
      verdictSub = "A withdrawn or adulterant ingredient is listed. Read the first finding before taking another serving.";
    } else if (findings.some(function (f) { return f.level === "high" && f.tag !== "blend"; })) {
      verdictSub = "At least one finding is high concern: a dose above a general adult limit, or an ingredient worth reading carefully. The findings below say which.";
    } else if (blends.length) {
      verdictSub = "The proprietary blend is the biggest gap: you cannot know how much of anything in it you are getting.";
    } else if (counts.things > 0) {
      verdictSub = "Label-reading findings only \u2014 not a diagnosis, a safety score or a purity test.";
    } else {
      verdictSub = "That means only that nothing in the pasted text matched a concern in this small knowledge base. Unmatched ingredients, hidden doses and products that are not what they claim are still possible.";
    }

    return {
      v: 1,
      checkedAt: Date.now(),
      rawText: String(rawText),
      serving: serving,
      other: other,
      blends: blends.map(function (b) {
        return { name: b.name, totalAmount: b.totalAmount, totalUnit: b.totalUnit, subNames: b.subs.map(function (s) { return s.name; }) };
      }),
      ingredients: items.map(function (it) {
        var e = it.entry;
        return {
          name: it.name,
          form: it.form,
          amount: it.amount,
          unit: it.unit,
          dv: it.dv,
          inBlend: it.inBlend,
          blendName: it.blendName,
          entryName: e ? e.name : null,
          group: e ? e.group : null,
          concern: e ? e.concern : null,
          note: e ? e.note : null,
          evidence: e ? e.evidence : null
        };
      }),
      findings: findings,
      counts: counts,
      verdict: { title: verdictTitle, sub: verdictSub }
    };
  }

  SC.analyse = analyse;
  SC.cleanText = cleanText;
  SC.parseFragment = parseFragment;
})(window.SC);
