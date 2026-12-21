/* LabelLens — analysis engine.
 *
 * Takes an ingredient list (from a product record or pasted text) and produces:
 *   - an ingredient-by-ingredient breakdown with additive matches
 *   - an additive / ingredient flag list
 *   - a market-aware GMO assessment
 *   - a nutrition table in EU or US presentation
 *   - a transparent score with every deduction listed
 *
 * Everything here is a heuristic. The score is NOT a nutritional standard and
 * is not medical advice; Nutri-Score is the validated reference where present.
 */
(function () {
  var LL = (window.LL = window.LL || {});

  /* ------------------------------------------------------------------ *
   * Text normalisation
   * ------------------------------------------------------------------ */

  var normCache = new Map();

  function norm(s) {
    if (!s) return "";
    var key = String(s);
    var hit = normCache.get(key);
    if (hit !== undefined) return hit;
    var out = key
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/&/g, " and ")
      .replace(/[^a-z0-9]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (normCache.size > 4000) normCache.clear();
    normCache.set(key, out);
    return out;
  }

  function pad(s) {
    return " " + s + " ";
  }

  /* Matches a phrase on token boundaries, tolerating a plural "s". */
  function phraseRe(phrase) {
    var esc = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+");
    return new RegExp("(^|\\s)" + esc + "(s)?(\\s|$)", "i");
  }

  /* ------------------------------------------------------------------ *
   * Index of the knowledge base
   * ------------------------------------------------------------------ */

  var INDEX = null;

  function tierRank(t) {
    return t === "avoid" ? 3 : t === "caution" ? 2 : t === "low" ? 1 : 0;
  }

  function penaltyFor(item) {
    if (typeof item.p === "number") return item.p;
    return item.t === "avoid" ? 10 : item.t === "caution" ? 4 : 0;
  }

  function buildIndex() {
    if (INDEX) return INDEX;
    var byE = new Map();
    var aliases = [];

    (LL.ADDITIVES || []).forEach(function (a) {
      var rec = {
        id: a.e,
        kind: "additive",
        e: a.e,
        name: a.names[0],
        fn: a.fn,
        t: a.t,
        note: a.note,
        eu: a.eu,
        us: a.us,
        p: penaltyFor(a),
        aliases: a.names
      };
      byE.set(norm(a.e), rec);
      [a.e].concat(a.names).forEach(function (alias) {
        var n = norm(alias);
        if (n.length < 3) return;
        aliases.push({ n: n, re: phraseRe(n), rec: rec });
      });
    });

    (LL.EXTRA_FLAGS || []).forEach(function (f) {
      var rec = {
        id: f.key,
        kind: "ingredient",
        name: f.names[0],
        fn: f.fn,
        t: f.t,
        note: f.note,
        eu: f.eu,
        us: f.us,
        p: penaltyFor(f),
        aliases: f.names
      };
      f.names.forEach(function (alias) {
        var n = norm(alias);
        if (n.length < 3) return;
        aliases.push({ n: n, re: phraseRe(n), rec: rec });
      });
    });

    /* Longest alias first so "sodium metabisulphite" wins over "sulphite". */
    aliases.sort(function (a, b) {
      return b.n.length - a.n.length;
    });

    INDEX = { byE: byE, aliases: aliases };
    return INDEX;
  }

  /* Resolve an E number, tolerating sub-numbers OFF writes as suffixes:
   * "e500ii" falls back to E500, "e150a" resolves exactly. */
  function lookupE(index, code) {
    var c = String(code || "").toLowerCase().replace(/^[a-z]{2}:/, "");
    if (index.byE.has(c)) return index.byE.get(c);
    var m = c.match(/^(e\d{3,4})/);
    if (m && index.byE.has(m[1])) return index.byE.get(m[1]);
    return null;
  }

  /* ------------------------------------------------------------------ *
   * Ingredient list handling
   * ------------------------------------------------------------------ */

  function titleCase(s) {
    return s.replace(/\b[a-z]/g, function (c) {
      return c.toUpperCase();
    });
  }

  function prettyId(id) {
    return titleCase(String(id || "").replace(/^[a-z]{2}:/, "").replace(/-/g, " "));
  }

  /* Split a raw ingredient statement on top-level separators only, so that
   * "emulsifiers (soya lecithin, E476)" stays one item. */
  function splitIngredients(text) {
    if (!text) return [];
    var s = String(text)
      .replace(/^\s*ingredients?\s*[:\-]\s*/i, "")
      .replace(/\s+/g, " ")
      .trim();
    var out = [];
    var buf = "";
    var depth = 0;
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (ch === "(" || ch === "[") depth++;
      if (ch === ")" || ch === "]") depth = Math.max(0, depth - 1);
      if (depth === 0 && (ch === "," || ch === ";" || ch === "\u2022" || ch === "\u00b7")) {
        push(buf);
        buf = "";
        continue;
      }
      /* A full stop ends the statement but not e.g. "E.g." */
      buf += ch;
    }
    push(buf);
    return out.slice(0, 80);

    function push(v) {
      var t = v.replace(/\s+/g, " ").replace(/^[\s.\-:/]+|[\s.\-:/]+$/g, "").trim();
      if (t.length > 1 && !/^ingredients?$/i.test(t)) out.push(t);
    }
  }

  function itemList(analysisInput) {
    if (analysisInput.items && analysisInput.items.length) {
      var seen = new Set();
      var list = [];
      analysisInput.items.forEach(function (it) {
        var text = (it.text || "").trim() || prettyId(it.id);
        if (!text) return;
        var key = norm(text);
        if (!key || seen.has(key)) return;
        seen.add(key);
        list.push({ text: text, id: it.id || "" });
      });
      if (list.length) return list.slice(0, 80);
    }
    return splitIngredients(analysisInput.text).map(function (t) {
      return { text: t, id: "" };
    });
  }

  function eFromId(id) {
    var m = String(id || "").match(/^[a-z]{2}:(e\d{3,4}[a-z]{0,2})$/i);
    return m ? m[1].toUpperCase() : "";
  }

  function matchItem(item, index) {
    var found = new Map();

    var fromId = eFromId(item.id);
    var recFromId = fromId ? lookupE(index, fromId) : null;
    if (recFromId) found.set(recFromId.id, recFromId);

    var hay = pad(norm(item.text + " " + prettyId(item.id)));
    for (var i = 0; i < index.aliases.length; i++) {
      var a = index.aliases[i];
      if (found.has(a.rec.id)) continue;
      if (a.re.test(hay)) found.set(a.rec.id, a.rec);
    }
    return Array.from(found.values());
  }

  /* ------------------------------------------------------------------ *
   * GMO assessment
   * ------------------------------------------------------------------ */

  function gmoAssessment(items, fullText, labels, market) {
    var G = LL.GMO;
    var text = pad(norm(fullText));
    var claimed = G.certified.some(function (t) {
      return text.indexOf(pad(norm(t))) !== -1;
    });

    if (labels && labels.length) {
      var gmoLabel = labels.some(function (t) {
        return /gmo|gentechnik|ogm/.test(String(t));
      });
      if (gmoLabel) claimed = true;
    }

    /* Strip voluntary non-GMO wording before looking for a real disclosure,
     * otherwise "non-gmo" reads as "gmo". */
    var stripped = text
      .replace(/non gmo(s)?/g, " ")
      .replace(/no gmos/g, " ")
      .replace(/gmo free/g, " ")
      .replace(/gmo(s)?/g, " gmo ");
    var declared = G.disclosure.some(function (t) {
      return stripped.indexOf(pad(norm(t))) !== -1;
    });

    var byText = new Map();
    items.forEach(function (item) {
      var hay = pad(norm(item.text));
      G.derivatives.forEach(function (d) {
        var hit = d.terms.some(function (term) {
          return hay.indexOf(pad(norm(term))) !== -1;
        });
        if (!hit) return;
        var cur = byText.get(item.text);
        /* One entry per ingredient; a GM-capable crop beats an ambiguous one. */
        if (!cur || (cur.strength !== "high" && d.strength === "high")) {
          byText.set(item.text, { text: item.text, crop: d.crop, strength: d.strength });
        }
      });
    });
    var triggers = Array.from(byText.values());
    /* Keep the visible trigger list consistent with the market logic: plain
     * "sugar" is deliberately not an EU signal, so it must not be shown as
     * one either. */
    if (market === "eu") {
      triggers = triggers.filter(function (t) {
        return !(t.crop === "sugar" && t.strength === "ambiguous");
      });
    }

    var high = triggers.filter(function (t) {
      return t.strength === "high";
    });
    var ambiguous = triggers.filter(function (t) {
      /* EU sugar beet is not grown from GM seed and GM sugar is not
       * authorised for import, so plain "sugar" carries no EU signal. */
      if (market === "eu" && t.crop === "sugar") return false;
      return t.strength === "ambiguous";
    });

    var level;
    if (declared) level = "declared";
    else if (claimed) level = "certified";
    else if (high.length) level = market === "eu" ? "eu-low" : "likely";
    /* In the EU a GM ingredient must be declared wherever it is "produced
     * from" a GM crop, so no statement is itself evidence — unlike the US,
     * where refined derivatives escape disclosure. */
    else if (ambiguous.length) level = market === "eu" ? "eu-low" : "possible";
    else level = "none";

    var notes = G.notes[market === "eu" ? "eu" : "us"];
    var headline = {
      declared: "Label discloses bioengineered ingredients",
      certified: "Non-GMO claim on the label",
      likely: "Probably made from GM crops",
      possible: "Could come from GM crops",
      "eu-low": "No GM statement \u2014 likely non-GM",
      none: "No GM-risk crops found"
    }[level];

    var detail = {
      declared: notes.declared,
      certified: notes.certified,
      likely: notes.likely,
      possible: notes.possible,
      "eu-low": notes.likely,
      none: notes.none
    }[level];

    return {
      level: level,
      headline: headline,
      detail: detail,
      rule: notes.rule,
      triggers: triggers,
      severity: level === "declared" ? "avoid" : level === "likely" || level === "possible" ? "caution" : "low"
    };
  }

  /* ------------------------------------------------------------------ *
   * Nutrition
   * ------------------------------------------------------------------ */

  var EU_RI = {
    energyKcal: 2000, fat: 70, satfat: 20, carbs: 260, sugar: 90, protein: 50, salt: 6
  };
  var US_DV = {
    energyKcal: 2000, fat: 78, satfat: 20, carbs: 275, sugar: 275, addedSugar: 50,
    protein: 50, fibre: 28, sodiumMg: 2300
  };

  function num(v) {
    if (v === null || v === undefined || v === "") return null;
    var n = typeof v === "number" ? v : parseFloat(String(v).replace(",", "."));
    return isFinite(n) ? n : null;
  }

  function readNutriments(n) {
    if (!n) return null;
    var g = function (k) {
      return num(n[k + "_100g"]);
    };
    var out = {
      energyKcal: g("energy-kcal"),
      energyKj: g("energy-kj") || (g("energy") ? g("energy") : null),
      fat: g("fat"),
      satfat: g("saturated-fat"),
      carbs: g("carbohydrates"),
      sugar: g("sugars"),
      addedSugar: g("added-sugars"),
      fibre: g("fiber"),
      protein: g("proteins"),
      salt: g("salt"),
      sodium: g("sodium"),
      cholesterol: g("cholesterol")
    };
    if (out.energyKcal === null && out.energyKj !== null) {
      /* OFF stores plain "energy" in kJ. */
      out.energyKcal = Math.round(out.energyKj / 4.184);
    }
    if (out.salt === null && out.sodium !== null) out.salt = out.sodium * 2.5;
    if (out.sodium === null && out.salt !== null) out.sodium = out.salt / 2.5;
    return out;
  }

  function fmt(v, unit, dp) {
    if (v === null || v === undefined) return "\u2014";
    var d = dp === undefined ? (v >= 10 ? 0 : 1) : dp;
    return v.toFixed(d).replace(/\.0+$/, "") + (unit ? " " + unit : "");
  }

  function nutritionView(nutr, market) {
    if (!nutr) return { rows: [], has: {}, per100: null };
    var has = {
      sugar: nutr.sugar !== null,
      satfat: nutr.satfat !== null,
      salt: nutr.salt !== null,
      any: [nutr.sugar, nutr.satfat, nutr.salt, nutr.energyKcal].some(function (v) {
        return v !== null;
      })
    };
    var rows = [];
    if (market === "eu") {
      rows = [
        ["Energy", fmt(nutr.energyKcal, "kcal"), nutr.energyKcal, EU_RI.energyKcal],
        ["Fat", fmt(nutr.fat, "g"), nutr.fat, EU_RI.fat],
        ["of which saturates", fmt(nutr.satfat, "g"), nutr.satfat, EU_RI.satfat],
        ["Carbohydrate", fmt(nutr.carbs, "g"), nutr.carbs, EU_RI.carbs],
        ["of which sugars", fmt(nutr.sugar, "g"), nutr.sugar, EU_RI.sugar],
        ["Fibre", fmt(nutr.fibre, "g"), nutr.fibre, null],
        ["Protein", fmt(nutr.protein, "g"), nutr.protein, EU_RI.protein],
        ["Salt", fmt(nutr.salt, "g"), nutr.salt, EU_RI.salt]
      ];
    } else {
      rows = [
        ["Calories", fmt(nutr.energyKcal, "kcal"), nutr.energyKcal, US_DV.energyKcal],
        ["Total fat", fmt(nutr.fat, "g"), nutr.fat, US_DV.fat],
        ["Saturated fat", fmt(nutr.satfat, "g"), nutr.satfat, US_DV.satfat],
        ["Carbohydrate", fmt(nutr.carbs, "g"), nutr.carbs, US_DV.carbs],
        ["Total sugars", fmt(nutr.sugar, "g"), nutr.sugar, null],
        ["Added sugars", fmt(nutr.addedSugar, "g"), nutr.addedSugar, US_DV.addedSugar],
        ["Fibre", fmt(nutr.fibre, "g"), nutr.fibre, US_DV.fibre],
        ["Protein", fmt(nutr.protein, "g"), nutr.protein, US_DV.protein],
        ["Sodium", nutr.sodium === null ? "\u2014" : Math.round(nutr.sodium * 1000) + " mg", nutr.sodium, US_DV.sodiumMg / 1000]
      ];
    }
    return {
      rows: rows.map(function (r) {
        return {
          label: r[0],
          value: r[1],
          pct: r[3] && r[2] !== null ? Math.round((r[2] / r[3]) * 100) : null
        };
      }),
      has: has,
      per100: nutr
    };
  }

  /* ------------------------------------------------------------------ *
   * Scoring
   * ------------------------------------------------------------------ */

  var SCORING = {
    weights: { processing: 30, additives: 30, nutrition: 30, flags: 10 },
    nova: { 1: 30, 2: 24, 3: 15, 4: 5 },
    novaLabel: {
      1: "Unprocessed or minimally processed",
      2: "Processed culinary ingredient",
      3: "Processed",
      4: "Ultra-processed"
    },
    cautionPenalty: 4,
    avoidPenalty: 10,
    nutrition: {
      sugar: { free: 5, full: 30, label: "Sugars per 100 g" },
      satfat: { free: 1.5, full: 12, label: "Saturated fat per 100 g" },
      salt: { free: 0.3, full: 2.5, label: "Salt per 100 g" }
    },
    flags: { gmoLikely: 5, gmoPossible: 2, palm: 2, artificial: 2 },
    bands: [
      { min: 85, grade: "A", label: "Excellent" },
      { min: 70, grade: "B", label: "Good" },
      { min: 55, grade: "C", label: "Moderate" },
      { min: 40, grade: "D", label: "Poor" },
      { min: 0, grade: "E", label: "Very poor" }
    ]
  };

  function bandFor(total) {
    for (var i = 0; i < SCORING.bands.length; i++) {
      if (total >= SCORING.bands[i].min) return SCORING.bands[i];
    }
    return SCORING.bands[SCORING.bands.length - 1];
  }

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function scoreAnalysis(ctx) {
    var pillars = [];
    var W = SCORING.weights;

    /* Processing */
    if (ctx.nova && SCORING.nova[ctx.nova] !== undefined) {
      pillars.push({
        key: "processing",
        label: "Processing",
        points: SCORING.nova[ctx.nova],
        max: W.processing,
        details: ["NOVA group " + ctx.nova + " \u2014 " + SCORING.novaLabel[ctx.nova]]
      });
    }

    /* Additives and flagged ingredients */
    if (ctx.hasIngredients) {
      var details = [];
      var penalty = 0;
      ctx.notables.forEach(function (n) {
        if (n.p > 0) {
          penalty += n.p;
          details.push("\u2212" + n.p + " " + (n.e ? n.e + " " : "") + n.name);
        }
      });
      if (!details.length) {
        var benign = ctx.notables.length;
        details.push(benign ? benign + (benign === 1 ? " additive, no penalty" : " additives, no penalty") : "No additives or flagged ingredients found");
      }
      pillars.push({
        key: "additives",
        label: "Additives",
        points: clamp(W.additives - penalty, 0, W.additives),
        max: W.additives,
        details: details
      });
    }

    /* Nutrition */
    if (ctx.nutrition.has.any && (ctx.nutrition.has.sugar || ctx.nutrition.has.satfat || ctx.nutrition.has.salt)) {
      var checks = [];
      var sum = 0;
      var n = ctx.nutrition.per100;
      [["sugar", n.sugar, "Sugars"], ["satfat", n.satfat, "Saturated fat"], ["salt", n.salt, "Salt"]].forEach(function (c) {
        var cfg = SCORING.nutrition[c[0]];
        if (c[1] === null || c[1] === undefined) return;
        var p = clamp(((c[1] - cfg.free) / (cfg.full - cfg.free)) * 10, 0, 10);
        sum += p;
        checks.push({ label: c[2] + " " + fmt(c[1], "g"), penalty: p, value: c[1] });
      });
      var avg = checks.length ? sum / checks.length : 0;
      var points = W.nutrition * (1 - avg / 10);
      pillars.push({
        key: "nutrition",
        label: "Nutrition",
        points: points,
        max: W.nutrition,
        details: checks.map(function (c) {
          return c.label + (c.penalty > 0.2 ? " \u2212" + c.penalty.toFixed(1) : " \u2014 within range");
        })
      });
    }

    /* Flags */
    if (ctx.hasIngredients) {
      var fp = 0;
      var fd = [];
      if (ctx.gmo.level === "likely") {
        fp += SCORING.flags.gmoLikely;
        fd.push("\u2212" + SCORING.flags.gmoLikely + " likely GM-sourced ingredients");
      } else if (ctx.gmo.level === "declared") {
        fp += SCORING.flags.gmoLikely;
        fd.push("\u2212" + SCORING.flags.gmoLikely + " bioengineered content disclosed");
      } else if (ctx.gmo.level === "possible") {
        fp += SCORING.flags.gmoPossible;
        fd.push("\u2212" + SCORING.flags.gmoPossible + " possible GM-sourced ingredients");
      }
      if (ctx.palm) {
        fp += SCORING.flags.palm;
        fd.push("\u2212" + SCORING.flags.palm + " palm oil");
      }
      if (ctx.artificialFlavour) {
        fp += SCORING.flags.artificial;
        fd.push("\u2212" + SCORING.flags.artificial + " artificial flavour");
      }
      if (!fd.length) fd.push("Nothing flagged");
      pillars.push({
        key: "flags",
        label: "Flags",
        points: clamp(W.flags - fp, 0, W.flags),
        max: W.flags,
        details: fd
      });
    }

    var points = 0;
    var max = 0;
    pillars.forEach(function (p) {
      points += p.points;
      max += p.max;
    });

    var total = max ? (points / max) * 100 : null;
    var coverage = max / 100;
    /* Below half the weight there is no honest basis for a health grade:
     * an ingredient-only read must not produce a number that looks like one. */
    var graded = total !== null && coverage >= 0.5;
    var band = graded ? bandFor(total) : null;

    return {
      total: graded ? Math.round(total * 10) / 10 : null,
      grade: band ? band.grade : null,
      band: band ? band.label : null,
      pillars: pillars,
      coverage: coverage,
      provisional: coverage < 0.7,
      graded: graded
    };
  }

  /* ------------------------------------------------------------------ *
   * Main entry point
   * ------------------------------------------------------------------ */

  function analyze(input) {
    var market = input.market === "eu" ? "eu" : "us";
    var index = buildIndex();
    var items = itemList(input);

    var notableMap = new Map();
    var rows = [];

    items.forEach(function (item) {
      var matches = matchItem(item, index);
      var tier = "none";
      matches.forEach(function (m) {
        if (tierRank(m.t) > tierRank(tier)) tier = m.t;
        if (!notableMap.has(m.id)) {
          notableMap.set(m.id, {
            id: m.id,
            kind: m.kind,
            e: m.e || "",
            name: m.name,
            fn: m.fn,
            t: m.t,
            note: m.note,
            eu: m.eu,
            us: m.us,
            p: m.p
          });
        }
      });
      rows.push({ text: item.text, tier: tier, matches: matches.map(function (m) {
        return { e: m.e || "", name: m.name, fn: m.fn, t: m.t, note: m.note, eu: m.eu, us: m.us };
      }) });
    });

    /* Additive tags that the ingredient text did not reveal. */
    (input.additivesTags || []).forEach(function (tag) {
      var code = String(tag).replace(/^[a-z]{2}:/i, "");
      var rec = lookupE(index, tag);
      if (rec) {
        if (!notableMap.has(rec.id)) {
          notableMap.set(rec.id, {
            id: rec.id, kind: "additive", e: rec.e, name: rec.name, fn: rec.fn,
            t: rec.t, note: rec.note, eu: rec.eu, us: rec.us, p: rec.p
          });
        }
      } else if (/^e\d/i.test(code)) {
        var key = "unknown:" + code.toUpperCase();
        if (!notableMap.has(key)) {
          notableMap.set(key, {
            id: key, kind: "additive", e: code.toUpperCase(), name: "Not in our reference",
            fn: "", t: "unknown", note: "Open Food Facts lists this additive, but we do not have a note for it yet.",
            eu: "", us: "", p: 0, unknown: true
          });
        }
      }
    });

    /* Ingredient-level keyword flags over the whole statement. */
    var fullText = [input.text || "", items.map(function (i) { return i.text; }).join(", ")].join(" ");
    var hayFull = pad(norm(fullText));
    (LL.EXTRA_FLAGS || []).forEach(function (f) {
      var hit = f.names.some(function (alias) {
        return hayFull.indexOf(pad(norm(alias))) !== -1;
      });
      if (hit && !notableMap.has(f.key)) {
        notableMap.set(f.key, {
          id: f.key, kind: "ingredient", e: "", name: f.names[0], fn: f.fn,
          t: f.t, note: f.note, eu: f.eu, us: f.us, p: penaltyFor(f)
        });
      }
    });

    var notables = Array.from(notableMap.values()).sort(function (a, b) {
      return tierRank(b.t) - tierRank(a.t) || (a.e || a.name).localeCompare(b.e || b.name);
    });

    var counts = { avoid: 0, caution: 0, low: 0, unknown: 0 };
    notables.forEach(function (n) {
      if (counts[n.t] !== undefined) counts[n.t]++;
      else counts.unknown++;
    });

    var gmo = gmoAssessment(items, fullText, input.labelsTags, market);
    var nutr = readNutriments(input.nutriments);
    var nutrition = nutritionView(nutr, market);

    /* "palm" must be a word: "vitamin A palmitate" is not palm oil. */
    var palm = /\spalm\s/.test(hayFull) || (input.analysisTags || []).some(function (t) {
      return /palm-oil(?!-free)/.test(String(t));
    });
    var artificialFlavour = /artificial flavou?r/.test(hayFull);

    var hasIngredients = items.length > 0;

    var score = scoreAnalysis({
      nova: input.nova,
      notables: notables,
      nutrition: nutrition,
      gmo: gmo,
      palm: palm,
      artificialFlavour: artificialFlavour,
      hasIngredients: hasIngredients
    });

    return {
      market: market,
      rows: rows,
      notables: notables,
      counts: counts,
      gmo: gmo,
      nutrition: nutrition,
      nova: input.nova || null,
      palm: palm,
      artificialFlavour: artificialFlavour,
      score: score,
      hasIngredients: hasIngredients,
      hasText: Boolean(fullText.trim())
    };
  }

  /* ------------------------------------------------------------------ *
   * Adapters
   * ------------------------------------------------------------------ */

  function analyzeProduct(product, market) {
    var p = product || {};
    return analyze({
      market: market,
      text: p.ingredients_text || "",
      items: (p.ingredients || []).map(function (i) {
        return { text: i.text || "", id: i.id || "" };
      }),
      additivesTags: p.additives_tags || [],
      labelsTags: p.labels_tags || [],
      analysisTags: p.ingredients_analysis_tags || [],
      nova: num(p.nova_group) || null,
      nutriments: p.nutriments || null
    });
  }

  LL.engine = {
    analyze: analyze,
    analyzeProduct: analyzeProduct,
    splitIngredients: splitIngredients,
    norm: norm,
    fmt: fmt,
    SCORING: SCORING,
    EU_RI: EU_RI,
    US_DV: US_DV,
    tierRank: tierRank
  };
})();
