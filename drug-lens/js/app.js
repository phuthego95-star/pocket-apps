/* Drug Lens — application shell. */

(function () {
  "use strict";

  var DL = window.DL;
  var STORE_MEDS = "dl.meds.v1";
  var CLAMP_AT = 700;

  var state = {
    meds: load(STORE_MEDS, [])
  };

  var toastTimer = null;

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(v) { return DL.escape(v); }

  function load(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      var val = raw ? JSON.parse(raw) : fallback;
      return Array.isArray(val) ? val : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function saveMeds() {
    try {
      localStorage.setItem(STORE_MEDS, JSON.stringify(state.meds));
    } catch (e) {
      toast("Could not save \u2014 browser storage is full or blocked.");
    }
  }

  function toast(message) {
    var el = $("#toast");
    if (!el) return;
    el.textContent = message;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, 3600);
  }

  function show(id) {
    $$("main > section").forEach(function (s) { s.hidden = s.id !== id; });
  }

  function scrollTop() {
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  function renderBudget() {
    var el = $("#budget-num");
    if (!el) return;
    var left = DL.api.remaining();
    el.textContent = left.toLocaleString("en-US");
    $("#budget").classList.toggle("low", left < 200);
  }

  function renderMedsCount() {
    var badge = $("#meds-count");
    if (!badge) return;
    badge.textContent = state.meds.length;
    badge.hidden = !state.meds.length;
  }

  /* ------------------------------------------------------------------ meds */

  function hasMed(id) {
    return state.meds.some(function (m) { return m.id === id; });
  }

  function addMed(rec) {
    var s = summaryOf(rec);
    if (hasMed(s.id)) {
      toast("That label is already in My meds.");
      return;
    }
    state.meds.unshift({
      id: s.id,
      brand: s.brand,
      generic: s.generic,
      manufacturer: s.manufacturer,
      interactions: DL.text(rec.drug_interactions).slice(0, 8000),
      addedAt: Date.now()
    });
    saveMeds();
    renderMedsCount();
    renderMeds();
    toast("Added to My meds.");
  }

  function removeMed(id) {
    state.meds = state.meds.filter(function (m) { return m.id !== id; });
    saveMeds();
    renderMedsCount();
    renderMeds();
  }

  function summaryOf(rec) {
    var o = rec.openfda || {};
    return {
      id: rec.id || "",
      brand: DL.titleCase(DL.first(o.brand_name)) || DL.titleCase(DL.first(o.generic_name)) || "Untitled label",
      generic: DL.titleCase(DL.first(o.generic_name)),
      manufacturer: DL.titleCase(DL.first(o.manufacturer_name))
    };
  }

  /* Literal string matching, on word boundaries, against saved interaction text.
   * This is not an interaction checker and the interface says so. */
  function mentions() {
    var out = [];
    for (var i = 0; i < state.meds.length; i++) {
      for (var j = i + 1; j < state.meds.length; j++) {
        var a = state.meds[i];
        var b = state.meds[j];
        var aBase = DL.genericBase(a.generic || a.brand);
        var bBase = DL.genericBase(b.generic || b.brand);
        if (!aBase || !bBase) continue;

        var aNamesB = containsWord(a.interactions, bBase);
        var bNamesA = containsWord(b.interactions, aBase);
        if (aNamesB || bNamesA) {
          out.push({
            from: aNamesB ? a.brand : b.brand,
            to: aNamesB ? b.brand : a.brand,
            other: aNamesB ? b.generic || b.brand : a.generic || a.brand
          });
        }
      }
    }
    return out;
  }

  function containsWord(text, word) {
    if (!text || !word || word.length < 4) return false;
    var pattern = new RegExp("\\b" + word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b", "i");
    return pattern.test(text);
  }

  function renderMeds() {
    var hosts = [$("#meds-root"), $("#meds-page")].filter(Boolean);
    if (!hosts.length) return;

    var list = "";
    if (!state.meds.length) {
      list =
        '<div class="state" style="padding:24px 12px"><h2 style="font-size:17px">No medications saved</h2>' +
        "<p>Open a label and choose <strong>Add to my meds</strong>. Everything stays on this device.</p></div>";
    } else {
      list = '<div class="med-list">';
      state.meds.forEach(function (m) {
        list +=
          '<div class="med-item">' +
            "<div><div class=\"mi-name\">" + esc(m.brand) + "</div>" +
            '<div class="mi-sub">' + esc([m.generic, m.manufacturer].filter(Boolean).join(" \u00b7 ")) + "</div></div>" +
            '<button type="button" data-remove-med="' + esc(m.id) + '" aria-label="Remove ' + esc(m.brand) + '">Remove</button>' +
          "</div>";
      });
      list += "</div>";
    }

    var found = mentions();
    var mentionsHtml = "";
    if (found.length) {
      mentionsHtml = '<div style="margin-top:16px">';
      found.forEach(function (f) {
        mentionsHtml +=
          '<div class="mention"><b>' + esc(f.from) + "</b> and <b>" + esc(f.to) + "</b> \u2014 " +
          "the label for " + esc(f.from) + " names <b>" + esc(f.other) + "</b> in its interaction text. " +
          "Read that section on both labels.</div>";
      });
      mentionsHtml +=
        '<p class="small muted">A name match is a prompt to read, not a verdict. Interactions can exist ' +
        "without being named, and a mention can be irrelevant to your dose.</p></div>";
    } else if (state.meds.length > 1) {
      mentionsHtml =
        '<p class="small muted" style="margin-top:14px">No saved label names another drug on this list. ' +
        "That is not a clean bill of health \u2014 interaction text is not exhaustive.</p>";
    }

    hosts.forEach(function (host) {
      host.innerHTML = list + mentionsHtml;
    });
  }

  /* ---------------------------------------------------------------- search */

  function route() {
    var raw = location.hash.replace(/^#\/?/, "");
    var split = raw.split("?");
    var parts = split[0].split("/").filter(Boolean);
    var params = new URLSearchParams(split[1] || "");

    if (!parts.length) {
      show("view-home");
      renderMeds();
      renderBudget();
      return;
    }

    switch (parts[0]) {
      case "s": openSearch(params.get("q") || ""); return;
      case "d": openLabel(decodeURIComponent(parts.slice(1).join("/"))); return;
      case "meds":
        show("view-meds");
        renderMeds();
        scrollTop();
        return;
      case "about":
        show("view-about");
        scrollTop();
        return;
      default:
        location.hash = "#/";
    }
  }

  function openSearch(q) {
    show("view-search");
    scrollTop();
    var root = $("#search-root");
    var term = String(q || "").trim();

    if (!term) {
      root.innerHTML = '<div class="state"><h2>Search a drug</h2><p>Try a brand name or a generic name.</p></div>';
      return;
    }

    $("#q").value = term;
    root.innerHTML =
      '<h1 class="page-title">\u201c' + esc(term) + "\u201d</h1>" +
      '<div class="state"><div class="spinner"></div><p>Searching FDA labels\u2026</p></div>';

    DL.api
      .search(term)
      .then(function (results) {
        renderBudget();
        if (!results.length) {
          root.innerHTML =
            '<h1 class="page-title">\u201c' + esc(term) + "\u201d</h1>" +
            '<div class="state"><h2>No labels found</h2><p>openFDA has no label matching that name. ' +
            "Try the generic name (atorvastatin rather than Lipitor), or check the spelling.</p></div>";
          return;
        }
        var html =
          '<h1 class="page-title">\u201c' + esc(term) + "\u201d</h1>" +
          '<p class="small muted">' + results.length + (results.length === 1 ? " label" : " labels") +
          " \u00b7 pick the one that matches your bottle</p>";
        results.forEach(function (r) {
          var kind = DL.shortType(r.type);
          html +=
            '<a class="result-row" href="#/d/' + encodeURIComponent(r.id) + '">' +
              '<div class="rr-name">' + esc(r.brand) +
                (kind ? ' <span class="kind">' + kind + "</span>" : "") +
              "</div>" +
              '<div class="rr-sub">' + esc([r.generic, r.manufacturer, r.route].filter(Boolean).join(" \u00b7 ")) + "</div>" +
            "</a>";
        });
        root.innerHTML = html;
      })
      .catch(function (err) {
        root.innerHTML =
          '<h1 class="page-title">\u201c' + esc(term) + "\u201d</h1>" +
          '<div class="state"><h2>Search failed</h2><p>' + esc(err.message) + "</p>" +
          '<button class="btn btn-small" type="button" data-retry="' + esc(term) + '">Try again</button></div>';
      });
  }

  /* ----------------------------------------------------------------- label */

  function openLabel(id) {
    show("view-label");
    scrollTop();
    var root = $("#label-root");

    root.innerHTML = '<div class="state"><div class="spinner"></div><p>Loading label\u2026</p></div>';

    DL.api
      .label(id)
      .then(function (rec) {
        renderBudget();
        root.innerHTML = labelView(rec);
      })
      .catch(function (err) {
        root.innerHTML =
          '<div class="crumb"><a href="#/">Home</a> <span aria-hidden="true">/</span> Label</div>' +
          '<div class="state"><h2>Could not load that label</h2><p>' + esc(err.message) + "</p>" +
          '<a class="btn btn-small" href="#/">Back home</a></div>';
      });
  }

  function labelView(rec) {
    var s = summaryOf(rec);
    var eff = DL.effective(rec.effective_time);
    var o = rec.openfda || {};

    var head =
      '<div class="crumb"><a href="#/">Home</a> <span aria-hidden="true">/</span> Label</div>' +
      '<div class="drug-head">' +
        "<div>" +
          '<h1 class="detail-title">' + esc(s.brand) + "</h1>" +
          (s.generic ? '<p class="generic">' + esc(s.generic) + "</p>" : "") +
          '<div class="drug-meta">' +
            (s.manufacturer ? "<span>Manufacturer <b>" + esc(s.manufacturer) + "</b></span>" : "") +
            (DL.list(o.route).length ? "<span>Route <b>" + esc(DL.list(o.route).join(", ")) + "</b></span>" : "") +
            (DL.first(o.product_type) ? "<span><b>" + esc(DL.first(o.product_type).toUpperCase()) + "</b></span>" : "") +
            (eff ? "<span>Label dated <b>" + esc(DL.formatDate(eff)) + "</b></span>" : "") +
          "</div>" +
        "</div>" +
        (hasMed(s.id)
          ? '<span class="badge iii">In My meds</span>'
          : '<button class="btn btn-small" type="button" id="add-med">Add to my meds</button>') +
      "</div>";

    var note =
      '<p class="callout"><strong>This is the manufacturer\u2019s FDA-approved label text, verbatim.</strong> ' +
      "It is written for clinicians and is not advice for your situation. Ask a pharmacist about anything " +
      "that applies to you.</p>";

    var boxed = "";
    var boxedText = DL.text(rec.boxed_warning);
    if (boxedText) {
      boxed =
        '<div class="boxed"><h2>Boxed warning \u2014 the FDA\u2019s most serious</h2>' +
        '<div class="label-text">' + esc(boxedText) + "</div></div>";
    }

    var body = "";
    DL.SECTIONS.forEach(function (sec) {
      var text = DL.text(rec[sec.key]);
      if (!text) return;
      body += section(sec.title, text);
    });

    var otc = "";
    DL.OTC_SECTIONS.forEach(function (sec) {
      var text = DL.text(rec[sec.key]);
      if (!text) return;
      otc += section(sec.title, text);
    });

    var extras = otc
      ? '<h2 class="page-title" style="font-size:21px;margin:28px 0 10px">Over-the-counter sections</h2>' + otc
      : "";

    return head + note + boxed + body + extras +
      '<p class="small muted">Source: openFDA drug label index. Sections the manufacturer did not file are absent.</p>';
  }

  function section(title, text) {
    var long = text.length > CLAMP_AT;
    return (
      '<section class="section">' +
        "<h2>" + esc(title) + "</h2>" +
        '<div class="' + (long ? "clamp" : "") + '">' +
          '<div class="label-text">' + esc(text) + "</div>" +
        "</div>" +
        (long ? '<button class="more" type="button">Show the full section</button>' : "") +
      "</section>"
    );
  }

  /* ---------------------------------------------------------- interactions */

  function bind() {
    $("#search-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var term = String($("#q").value || "").trim();
      if (!term) {
        toast("Type a drug name.");
        return;
      }
      location.hash = "#/s?q=" + encodeURIComponent(term);
    });

    document.addEventListener("click", function (e) {
      var more = e.target.closest(".more");
      if (more) {
        var sec = more.closest(".section");
        var open = sec.classList.toggle("section-open");
        more.textContent = open ? "Show less" : "Show the full section";
        return;
      }

      var remove = e.target.closest("[data-remove-med]");
      if (remove) {
        removeMed(remove.dataset.removeMed);
        toast("Removed.");
        return;
      }

      var add = e.target.closest("#add-med");
      if (add) {
        var id = decodeURIComponent(location.hash.replace(/^#\/d\//, ""));
        DL.api.label(id).then(function (rec) {
          addMed(rec);
          var view = $("#label-root");
          if (view) view.innerHTML = labelView(rec);
        }).catch(function () {
          toast("Could not add that label.");
        });
        return;
      }

      var retry = e.target.closest("[data-retry]");
      if (retry) {
        e.preventDefault();
        openSearch(retry.dataset.retry);
      }
    });

    window.addEventListener("hashchange", route);
  }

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

  function boot() {
    bind();
    renderMedsCount();
    renderMeds();
    renderBudget();
    route();
    registerWorker();

    if (!navigator.onLine) toast("You are offline \u2014 saved labels still open.");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
