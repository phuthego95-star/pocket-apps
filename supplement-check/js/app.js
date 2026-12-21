/* Supplement Check — application shell.
 *
 * Hash routing (#/, #/result, #/kb, #/about), one local analysis engine, and
 * localStorage for the last result and the draft text. No network calls
 * anywhere in this app.
 */

(function () {
  "use strict";

  var SC = window.SC;
  var STORE_LAST = "sc.last.v1";
  var STORE_DRAFT = "sc.draft.v1";

  var state = {
    last: loadJSON(STORE_LAST, null)
  };

  var toastTimer = null;

  /* --------------------------------------------------------------- helpers */

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function loadJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function saveJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      return false;
    }
  }

  function toast(message) {
    var el = $("#toast");
    if (!el) return;
    el.textContent = message;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, 3800);
  }

  function show(id) {
    $$("main > section").forEach(function (s) { s.hidden = s.id !== id; });
  }

  function scrollTop() {
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  function fmtInt(n) {
    return Math.round(Number(n) || 0).toLocaleString("en-US");
  }

  function fmtWhen(ts) {
    if (!ts) return "";
    try {
      return new Date(ts).toLocaleString("en-US", {
        month: "short", day: "numeric", hour: "numeric", minute: "2-digit"
      });
    } catch (e) {
      return "";
    }
  }

  /* -------------------------------------------------------------- examples */

  var EXAMPLES = {
    pre: [
      "Supplement Facts",
      "Serving Size: 1 Scoop (14 g)",
      "Servings Per Container: 30",
      "",
      "Vitamin C (as ascorbic acid) 500 mg 556%",
      "Niacin (as niacinamide) 50 mg 313%",
      "Vitamin B6 (as pyridoxine HCl) 50 mg 2,941%",
      "Vitamin B12 (as methylcobalamin) 500 mcg 20,833%",
      "Sodium 300 mg 13%",
      "Proprietary Blend 6,500 mg",
      "Beta-Alanine, Citrulline Malate, Caffeine Anhydrous (250 mg), L-Tyrosine, Theacrine, Higenamine HCl, Huperzine Serrate",
      "",
      "Other Ingredients: Citric Acid, Natural and Artificial Flavors, Silicon Dioxide, Sucralose, FD&C Red No. 40"
    ].join("\n"),

    greens: [
      "Supplement Facts",
      "Serving Size: 1 Scoop (10 g)",
      "Servings Per Container: 30",
      "",
      "Vitamin A (as retinyl palmitate) 3,500 mcg 389%",
      "Vitamin D (as cholecalciferol) 100 mcg (4,000 IU) 500%",
      "Vitamin E (as d-alpha-tocopherol) 120 mg 800%",
      "Vitamin K (as phylloquinone) 120 mcg 100%",
      "Folate (as folic acid) 400 mcg DFE 100%",
      "Vitamin B12 (as methylcobalamin) 100 mcg 4,167%",
      "Iron (as ferrous bisglycinate) 18 mg 100%",
      "Zinc (as zinc citrate) 15 mg 136%",
      "Selenium (as selenomethionine) 200 mcg 364%",
      "Ashwagandha Root Extract (KSM-66) 600 mg",
      "Green Tea Leaf Extract 250 mg",
      "Probiotic Blend 10 Billion CFU",
      "Lactobacillus acidophilus, Bifidobacterium lactis, Bacillus coagulans",
      "",
      "Other Ingredients: Organic Spirulina, Organic Barley Grass, Natural Flavors, Stevia Leaf Extract"
    ].join("\n")
  };

  /* ----------------------------------------------------------- home actions */

  function saveDraft() {
    var text = String($("#label-input").value || "");
    var serving = String($("#serving-input").value || "");
    if (!text && !serving) {
      try { localStorage.removeItem(STORE_DRAFT); } catch (e) { /* ignore */ }
      return;
    }
    saveJSON(STORE_DRAFT, { text: text, serving: serving });
  }

  function restoreDraft() {
    var draft = loadJSON(STORE_DRAFT, null);
    if (!draft || typeof draft.text !== "string") return;
    if (!$("#label-input").value) $("#label-input").value = draft.text;
    if (!$("#serving-input").value && draft.serving) $("#serving-input").value = draft.serving;
  }

  function runAnalysis() {
    var err = $("#label-error");
    var input = $("#label-input");
    var text = String(input.value || "");

    if (!text.trim()) {
      err.textContent = "Paste a Supplement Facts panel or an ingredient list first, or try one of the examples.";
      err.hidden = false;
      input.focus();
      return;
    }

    var result = null;
    try {
      result = SC.analyse(text, { serving: String($("#serving-input").value || "") });
    } catch (ex) {
      err.textContent = "Could not read that text (" + (ex && ex.message ? ex.message : "unexpected error") + ").";
      err.hidden = false;
      return;
    }
    if (!result) {
      err.textContent = "Could not read that text. Paste the Supplement Facts panel or ingredient list.";
      err.hidden = false;
      return;
    }

    err.hidden = true;
    state.last = result;
    if (!saveJSON(STORE_LAST, result)) {
      toast("Browser storage is full or blocked \u2014 this result will last only until you close the tab.");
    }
    saveDraft();

    if (location.hash === "#/result") {
      renderResult();
      scrollTop();
    } else {
      location.hash = "#/result";
    }
  }

  function loadExample(key) {
    var text = EXAMPLES[key];
    if (!text) return;
    $("#label-input").value = text;
    $("#serving-input").value = "";
    $("#label-error").hidden = true;
    runAnalysis();
  }

  function clearForm() {
    $("#label-input").value = "";
    $("#serving-input").value = "";
    $("#label-error").hidden = true;
    try { localStorage.removeItem(STORE_DRAFT); } catch (e) { /* ignore */ }
    $("#label-input").focus();
    toast("Cleared.");
  }

  /* ------------------------------------------------------------ result view */

  var LEVELS = {
    danger: { badge: "solid", label: "Stop" },
    high: { badge: "ii", label: "High concern" },
    moderate: { badge: "iii", label: "Worth noting" },
    info: { badge: "iii", label: "Note" }
  };

  var GROUP_BADGE = {
    adulterant: { cls: "solid", label: "Adulterant / withdrawn" },
    stimulant: { cls: "ii", label: "Stimulant" },
    nutrient: { cls: "iii", label: "Nutrient" },
    botanical: { cls: "iii", label: "Botanical" },
    other: { cls: "iii", label: "Other" }
  };

  var CONCERN_BADGE = {
    high: { cls: "ii", label: "High concern" },
    moderate: { cls: "iii", label: "Moderate concern" },
    low: { cls: "iii", label: "Low concern" }
  };

  function openResult() {
    show("view-result");
    scrollTop();
    if (!state.last || !state.last.ingredients) {
      $("#result-root").innerHTML =
        '<div class="crumb"><a href="#/">Home</a> <span aria-hidden="true">/</span> Label reading</div>' +
        '<div class="state"><h2>No label read yet</h2>' +
        "<p>Paste a Supplement Facts panel on the home screen, or open one of the two examples, and the reading will appear here. " +
        "The last reading is kept in this browser, so it survives a reload but is not uploaded anywhere.</p>" +
        '<a class="btn btn-small" href="#/">Read a label</a></div>';
      return;
    }
    renderResult();
  }

  function renderResult() {
    var r = state.last;
    var root = $("#result-root");
    if (!r) return;

    var c = r.counts || {};
    var tone = c.danger ? "danger" : c.high ? "high" : c.moderate ? "moderate" : "info";
    var ings = r.ingredients || [];
    var unmatched = ings.filter(function (x) { return !x.entryName; }).length;
    var matched = ings.length - unmatched;

    /* ---- verdict ------------------------------------------------------- */
    var counts = "";
    if (c.danger) counts += '<span class="badge solid">' + c.danger + (c.danger === 1 ? " stop" : " stops") + "</span>";
    if (c.high) counts += '<span class="badge ii">' + c.high + " high concern" + (c.high === 1 ? "" : "s") + "</span>";
    if (c.moderate) counts += '<span class="badge iii">' + c.moderate + " worth noting</span>";
    if (!counts) counts = '<span class="badge iii">No findings</span>';

    var html =
      '<div class="crumb"><a href="#/">Home</a> <span aria-hidden="true">/</span> Label reading</div>' +
      '<div class="verdict v-' + tone + '">' +
        '<p class="eyebrow">Label reading' + (r.serving ? " \u00b7 " + esc(r.serving) : "") + "</p>" +
        "<h1>" + esc(r.verdict.title) + "</h1>" +
        '<p class="v-sub">' + esc(r.verdict.sub) + "</p>" +
        '<div class="v-counts">' + counts + "</div>" +
      "</div>" +
      '<p class="label-meta">' +
        "<span><b>Serving size</b> " + (r.serving ? esc(r.serving) : "not stated") + "</span>" +
        "<span><b>Ingredients read</b> " + fmtInt(ings.length) + "</span>" +
        "<span><b>In the knowledge base</b> " + fmtInt(matched) + " of " + fmtInt(ings.length) + "</span>" +
        "<span><b>Read</b> " + esc(fmtWhen(r.checkedAt)) + "</span>" +
      "</p>";

    /* ---- findings ------------------------------------------------------ */
    var findings = r.findings || [];
    html +=
      '<div class="section-head"><h2>What the label shows</h2><span class="count">' +
        fmtInt(findings.length) + (findings.length === 1 ? " finding" : " findings") + "</span></div>";

    if (findings.length) {
      html += '<div class="findings">';
      findings.forEach(function (f) {
        var lv = LEVELS[f.level] || LEVELS.info;
        html +=
          '<article class="finding lvl-' + esc(f.level) + '">' +
            '<h3><span class="badge ' + lv.badge + '">' + esc(lv.label) + "</span>" + esc(f.title) + "</h3>" +
            "<p>" + esc(f.text) + "</p>" +
          "</article>";
      });
      html += "</div>";
    }

    /* ---- other ingredients --------------------------------------------- */
    if (r.other) {
      html += '<p class="other-line"><b>Other ingredients (not scored):</b> ' + esc(r.other) + "</p>";
    }

    /* ---- ingredient table ---------------------------------------------- */
    html +=
      '<div class="section-head"><h2>Ingredients read</h2><span class="count">' + fmtInt(ings.length) + " listed</span></div>";

    if (!ings.length) {
      html +=
        '<div class="state"><h2>No ingredients were found</h2>' +
        "<p>The text did not contain any line the parser could read as an ingredient with an amount or a blend. " +
        "Paste the Supplement Facts panel itself, or start from an example.</p></div>";
    } else {
      html +=
        '<div class="ing-list">' +
          '<div class="ing-headrow"><span>Ingredient</span><span>Amount per serving</span><span>What this app knows</span></div>';
      ings.forEach(function (it) {
        html += ingredientRow(it);
      });
      html += "</div>";
      if (unmatched) {
        html +=
          '<p class="small muted" style="margin:-16px 0 22px">' +
          fmtInt(unmatched) + (unmatched === 1 ? " ingredient is" : " ingredients are") +
          " not in this app\u2019s small knowledge base. That means they were <b>not checked</b> \u2014 not that they are harmless.</p>";
      }
    }

    /* ---- footnote + actions -------------------------------------------- */
    html +=
      '<p class="callout warn"><strong>Educational label reader, not medical advice.</strong> ' +
      "Findings compare the pasted text with general adult reference values; they do not account for your health, " +
      "medicines, pregnancy or age. A blend hides its doses even when nothing else is flagged, and a label can be wrong. " +
      "Nothing here says a supplement is safe. Ask a pharmacist or doctor before adding one.</p>" +
      '<div class="btn-row no-print">' +
        '<button class="btn" type="button" data-go-home>Read another label</button>' +
        '<button class="btn btn-ghost" type="button" data-print>Print this reading</button>' +
      "</div>" +
      '<p class="small muted" style="margin-top:14px">Nothing was uploaded. This reading is stored only in this browser ' +
      "(localStorage) and is replaced the next time you read a label.</p>";

    root.innerHTML = html;
  }

  function ingredientRow(it) {
    var out = '<div class="ing-row' + (it.entryName ? "" : " unmatched") + '">';

    /* name column */
    out += '<div class="ing-name"><b>' + esc(it.name) + "</b>";
    if (it.form) out += '<span class="sub">as ' + esc(it.form) + "</span>";
    if (it.inBlend) out += '<span class="blend-tag">in ' + esc(it.blendName || "blend") + "</span>";
    if (it.entryName && norm(it.entryName) !== norm(it.name)) {
      out += '<span class="sub">matched as ' + esc(it.entryName) + "</span>";
    }
    out += "</div>";

    /* amount column */
    out += '<div class="ing-amt">';
    if (it.amount !== null && it.amount !== undefined) {
      out += esc(SC.fmt.amount(it.amount, it.unit));
    } else if (it.inBlend) {
      out += '<span class="hidden-amt">Dose hidden in blend</span>';
    } else {
      out += '<span class="hidden-amt">No amount stated</span>';
    }
    if (it.dv !== null && it.dv !== undefined) {
      out += '<span class="dv">' + esc(SC.fmt.number(it.dv)) + "% DV stated</span>";
    }
    out += "</div>";

    /* knowledge column */
    out += '<div class="ing-note">';
    if (it.entryName) {
      var gb = GROUP_BADGE[it.group] || GROUP_BADGE.other;
      var cb = CONCERN_BADGE[it.concern] || CONCERN_BADGE.low;
      out +=
        '<div class="tag-row">' +
          '<span class="badge ' + gb.cls + '">' + esc(gb.label) + "</span>" +
          '<span class="badge ' + cb.cls + '">' + esc(cb.label) + "</span>" +
        "</div>" +
        '<span class="note">' + esc(it.note || "") + "</span>" +
        '<span class="ev"><b>Evidence:</b> ' + esc(it.evidence || "not stated") + "</span>";
    } else {
      out +=
        '<span class="unmatched-text">Not in the knowledge base \u2014 this app has no note on it, ' +
        "so nothing here has been checked. That is not a clean result.</span>";
    }
    out += "</div></div>";
    return out;
  }

  function norm(s) {
    return String(s == null ? "" : s).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  }

  /* ------------------------------------------------------------ knowledge */

  var GROUP_ORDER = ["stimulant", "adulterant", "nutrient", "botanical", "other"];

  function openKb(params) {
    show("view-kb");
    scrollTop();
    var q = params && params.get ? (params.get("q") || "") : "";
    $("#kb-q").value = q;
    renderKb(q);
  }

  function renderKb(q) {
    var query = String(q || "").trim();
    var results = SC.searchKB(query);
    var total = SC.KB.length;
    var countEl = $("#kb-count");
    if (countEl) {
      countEl.textContent = query
        ? "Showing " + results.length + " of " + fmtInt(total) + " entries for \u201c" + query + "\u201d."
        : "Showing all " + fmtInt(total) + " entries.";
    }

    var root = $("#kb-root");
    if (!results.length) {
      root.innerHTML =
        '<div class="state"><h2>No entry matches that</h2>' +
        "<p>Nothing in this small knowledge base is named or described by \u201c" + esc(query) + "\u201d. " +
        "Try a shorter ingredient name, a synonym, or browse everything. An ingredient missing from the list is " +
        "not checked, not cleared.</p>" +
        '<button class="btn btn-small" type="button" data-kb-clear>Show all entries</button></div>';
      return;
    }

    var html = "";
    GROUP_ORDER.forEach(function (g) {
      var group = results.filter(function (e) { return e.group === g; });
      if (!group.length) return;
      html +=
        '<section class="kb-group"><h2>' + esc(SC.GROUPS[g] || g) +
        ' <span style="font-weight:400;letter-spacing:0;text-transform:none">\u00b7 ' + group.length + "</span></h2>" +
        '<div class="kb-items">';
      group.forEach(function (e) { html += kbCard(e); });
      html += "</div></section>";
    });
    root.innerHTML = html;
  }

  function kbCard(e) {
    var gb = GROUP_BADGE[e.group] || GROUP_BADGE.other;
    var cb = CONCERN_BADGE[e.concern] || CONCERN_BADGE.low;

    var refs = [];
    if (e.dv) refs.push("Daily Value " + SC.fmt.amount(e.dv.amount, e.dv.unit));
    if (e.ul) refs.push("Upper limit " + SC.fmt.amount(e.ul.amount, e.ul.unit) + " for " + e.ul.who);
    if (e.iu) refs.push("IU conversion: 1 IU = " + e.iu.factor + " " + e.iu.unit);

    var nameNorm = norm(e.name);
    var aliases = (e.aliases || []).map(norm).filter(function (a, i, arr) {
      return a && a !== nameNorm && nameNorm.indexOf(a) === -1 && arr.indexOf(a) === i;
    });
    var aliasTxt = aliases.slice(0, 6).join(", ") + (aliases.length > 6 ? " and " + (aliases.length - 6) + " more" : "");

    return (
      '<article class="kb-item">' +
        "<h3>" + esc(e.name) + "</h3>" +
        '<div class="kb-meta">' +
          '<span class="badge ' + cb.cls + '">' + esc(cb.label) + "</span>" +
          '<span class="badge ' + gb.cls + '">' + esc(gb.label) + "</span>" +
        "</div>" +
        "<p>" + esc(e.note) + "</p>" +
        (refs.length ? '<p class="kb-small"><b>Reference:</b> ' + esc(refs.join(" \u00b7 ")) + "</p>" : "") +
        '<p class="kb-small"><b>Evidence:</b> ' + esc(e.evidence) + "</p>" +
        (aliasTxt ? '<p class="kb-small"><b>Also listed as:</b> ' + esc(aliasTxt) + "</p>" : "") +
      "</article>"
    );
  }

  /* --------------------------------------------------------------- routing */

  function route() {
    var raw = location.hash.replace(/^#\/?/, "");
    var split = raw.split("?");
    var path = split[0] || "";
    var params = new URLSearchParams(split[1] || "");
    var parts = path.split("/").filter(Boolean);

    if (!parts.length) {
      show("view-home");
      return;
    }
    switch (parts[0]) {
      case "result":
        openResult();
        return;
      case "kb":
        openKb(params);
        return;
      case "about":
        show("view-about");
        scrollTop();
        return;
      default:
        location.hash = "#/";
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
    $("#analyse-form").addEventListener("submit", function (e) {
      e.preventDefault();
      runAnalysis();
    });

    $("#example-pre").addEventListener("click", function () { loadExample("pre"); });
    $("#example-greens").addEventListener("click", function () { loadExample("greens"); });
    $("#clear-btn").addEventListener("click", clearForm);

    var draftTimer = null;
    $("#label-input").addEventListener("input", function () {
      clearTimeout(draftTimer);
      draftTimer = setTimeout(saveDraft, 400);
    });

    $("#kb-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var q = String($("#kb-q").value || "").trim();
      var target = q ? "#/kb?q=" + encodeURIComponent(q) : "#/kb";
      if (location.hash === target) renderKb(q);
      else location.hash = target;
    });

    document.addEventListener("click", function (e) {
      var el = e.target.closest("[data-go-home],[data-print],[data-kb-clear]");
      if (!el) return;
      if (el.hasAttribute("data-go-home")) {
        e.preventDefault();
        location.hash = "#/";
        scrollTop();
        var input = $("#label-input");
        if (input) input.focus();
      } else if (el.hasAttribute("data-print")) {
        e.preventDefault();
        window.print();
      } else if (el.hasAttribute("data-kb-clear")) {
        e.preventDefault();
        $("#kb-q").value = "";
        if (location.hash === "#/kb") renderKb("");
        else location.hash = "#/kb";
      }
    });

    window.addEventListener("hashchange", route);
  }

  function boot() {
    bind();
    restoreDraft();
    route();
    registerWorker();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
