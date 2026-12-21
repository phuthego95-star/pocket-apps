/* LabelLens — application layer.
 * No framework: a small render-on-demand app with hash routing.
 * All product text is escaped before it reaches the DOM.
 */
(function () {
  var LL = window.LL;
  var engine = LL.engine;

  var state = {
    market: localStorage.getItem("ll.market") === "eu" ? "eu" : "us",
    mode: "search",
    query: "",
    pages: 0,
    total: 0,
    product: null,
    manualText: "",
    manualName: ""
  };

  var BAND_COLOR = { A: "#2c6742", B: "#3d6b2f", C: "#8a5300", D: "#a2560c", E: "#a02118" };
  var CIRC = 2 * Math.PI * 51;

  var $ = function (sel, root) {
    return (root || document).querySelector(sel);
  };
  var $$ = function (sel, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(sel));
  };

  /* ------------------------------------------------------------------ *
   * Utilities
   * ------------------------------------------------------------------ */

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function plural(n, word, pluralWord) {
    return n + " " + (n === 1 ? word : pluralWord || word + "s");
  }

  function prettyTag(tag) {
    var s = String(tag || "").replace(/^[a-z]{2}:/i, "").replace(/-/g, " ");
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function safeImage(url) {
    if (!url) return "";
    try {
      var u = new URL(url, location.href);
      if (u.protocol !== "https:" && u.protocol !== "http:") return "";
      if (!/(^|\.)openfoodfacts\.(org|net)$/.test(u.hostname)) return "";
      return u.href;
    } catch (e) {
      return "";
    }
  }

  function thumb(url, name, cls) {
    var safe = safeImage(url);
    var c = cls || "thumb";
    if (safe) {
      return '<img class="' + c + '" src="' + esc(safe) + '" alt="" loading="lazy" decoding="async">';
    }
    var letter = (name || "?").trim().charAt(0).toUpperCase() || "?";
    return '<div class="' + c + ' thumb-empty" aria-hidden="true">' + esc(letter) + "</div>";
  }

  var toastTimer = null;
  function toast(msg) {
    var el = $("#toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.remove("show");
    }, 3200);
  }

  function setBusy(btn, busy, label) {
    if (!btn) return;
    if (busy) {
      btn.dataset.label = btn.textContent;
      btn.textContent = label || "Checking\u2026";
      btn.disabled = true;
    } else {
      btn.textContent = btn.dataset.label || btn.textContent;
      btn.disabled = false;
    }
  }

  /* ------------------------------------------------------------------ *
   * Market switch
   * ------------------------------------------------------------------ */

  function applyMarket() {
    $$("[data-market]").forEach(function (b) {
      b.setAttribute("aria-pressed", String(b.dataset.market === state.market));
    });
  }

  function setMarket(m) {
    if (m !== "us" && m !== "eu") return;
    state.market = m;
    try {
      localStorage.setItem("ll.market", m);
    } catch (e) {}
    applyMarket();
    if (location.hash.indexOf("#/p/") === 0 && state.product) {
      renderProduct(state.product, { fromCache: true });
    } else if (location.hash.indexOf("#/label") === 0 && state.manualText) {
      renderManual(state.manualText, state.manualName);
    }
    renderRecent();
    toast(m === "eu" ? "Showing EU labelling rules" : "Showing US labelling rules");
  }

  /* ------------------------------------------------------------------ *
   * Home: modes, search, results
   * ------------------------------------------------------------------ */

  function setMode(mode) {
    state.mode = mode;
    $$(".mode-tabs button").forEach(function (b) {
      b.setAttribute("aria-selected", String(b.dataset.mode === mode));
    });
    [["search", "panel-search"], ["barcode", "panel-barcode"], ["paste", "panel-paste"]].forEach(function (p) {
      var el = document.getElementById(p[1]);
      if (el) el.hidden = p[0] !== mode;
    });
    if (mode === "paste") {
      setTimeout(function () {
        $("#label-text").focus();
      }, 30);
    } else if (mode === "barcode") {
      setTimeout(function () {
        $("#barcode").focus();
      }, 30);
    }
  }

  function groupCount(n) {
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }

  function additiveCountFromSearch(p) {
    var seen = new Set();
    (p.ingredients || []).forEach(function (i) {
      var m = String(i.id || "").match(/^en:(e\d{3,4}[a-z]{0,2})$/i);
      if (m) seen.add(m[1].toLowerCase());
    });
    return seen.size;
  }

  function cleanBrand(b, name) {
    var s = String(b || "").split(",")[0].trim().replace(/^[a-z]{2}:/i, "");
    if (!s) return "";
    if (name && s.toLowerCase() === String(name).toLowerCase()) return "";
    /* OFF brands are stored inconsistently ("fage-total", "byrne dairy inc."). */
    s = s.replace(/(^|[\s-])([a-z])/g, function (m, lead, ch) {
      return lead + ch.toUpperCase();
    });
    return s;
  }

  function resultCard(p) {
    var name = p.name || "Unnamed product";
    var brand = cleanBrand(p.brands, name);
    var add = additiveCountFromSearch(p);
    var pills = "";
    if (p.nova) {
      pills += '<span class="pill ' + (p.nova === 4 ? "caution" : p.nova === 3 ? "neutral" : "low") + '">NOVA ' + p.nova + "</span>";
    }
    if (p.nutriscore && p.nutriscore !== "unknown" && p.nutriscore !== "not-applicable") {
      pills += '<span class="pill neutral">Nutri-Score ' + esc(p.nutriscore.toUpperCase()) + "</span>";
    }
    if (add) {
      pills += '<span class="pill caution">' + add + (add === 1 ? " additive" : " additives") + "</span>";
    }

    return (
      '<a class="result-card" href="#/p/' + encodeURIComponent(p.code) + '">' +
      thumb(p.image, name) +
      '<div class="result-body">' +
      '<div class="result-name">' + esc(name) + "</div>" +
      '<div class="result-brand">' + esc(brand || p.quantity || "") + "</div>" +
      '<div class="result-tags">' + pills + "</div>" +
      "</div></a>"
    );
  }

  function renderResults(data, append) {
    var box = $("#results");
    var section = $("#results-section");
    section.hidden = false;

    var more = $("#more-wrap");
    if (more) more.remove();
    var sk = $("#more-sk");
    if (sk) sk.remove();

    if (append) {
      var grid = box.querySelector(".results");
      if (grid) grid.insertAdjacentHTML("beforeend", data.products.map(resultCard).join(""));
    } else {
      box.innerHTML = data.products.length
        ? '<div class="results">' + data.products.map(resultCard).join("") + "</div>"
        : '<div class="state"><strong>Nothing found</strong>Open Food Facts has no match for \u201c' + esc(state.query) +
          '\u201d. Try a brand name, or <button type="button" class="link-quiet" data-goto-paste style="background:none;border:0;cursor:pointer;font:inherit;text-decoration:underline">paste the label instead</button>.</div>';
    }

    if (data.products.length && data.count > box.querySelectorAll(".result-card").length && data.page * 24 < 200) {
      box.insertAdjacentHTML(
        "beforeend",
        '<div id="more-wrap" style="margin-top:16px"><button class="btn btn-ghost btn-small" id="more-btn">Show more results</button></div>'
      );
    }

    state.pages = data.page;
    state.total = data.count;
    var shown = box.querySelectorAll(".result-card").length;
    $("#results-title").textContent = "Results for \u201c" + state.query + "\u201d";
    $("#results-meta").textContent = data.count
      ? groupCount(data.count) + " products \u00b7 showing " + shown
      : "";
    box.setAttribute("aria-busy", "false");
    if (!append) section.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function searchError(err) {
    var box = $("#results");
    $("#results-section").hidden = false;
    $("#results-title").textContent = "Search";
    $("#results-meta").textContent = "";
    box.setAttribute("aria-busy", "false");

    var msg = {
      offline: ["Can't reach Open Food Facts", "The lookup service did not respond. Check your internet connection, then try again."],
      rate: ["Too many searches", "Open Food Facts limits how often searches can run. Wait about a minute, then try again."],
      server: ["The database is busy", "Open Food Facts returned a server error. This is usually temporary."],
      timeout: ["That took too long", "The lookup timed out. Try again, or paste the label to analyse it locally."]
    }[err && err.kind] || ["Something went wrong", "The lookup failed unexpectedly."];

    box.innerHTML =
      '<div class="state"><strong>' + esc(msg[0]) + "</strong>" + esc(msg[1]) +
      '<div style="margin-top:14px"><button class="btn btn-ghost btn-small" data-retry="search">Try again</button> ' +
      '<button class="btn btn-ghost btn-small" data-goto-paste>Paste a label</button></div></div>';
    $("#results-section").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function runSearch(q, page) {
    q = String(q || "").trim();
    if (q.length < 2) {
      toast("Type at least two characters");
      $("#q").focus();
      return;
    }
    state.query = q;
    state.mode = "search";
    setMode("search");
    /* A paste leaves the URL at #/label. Searching is a home-view action, so
     * put the URL back on the home route; otherwise a reload would reopen the
     * pasted label instead of the search the user is looking at. */
    if (location.hash && location.hash !== "#/" && location.hash.indexOf("#/p/") !== 0) {
      try { history.replaceState(null, "", "#/"); } catch (e) { location.hash = "#/"; }
    }

    var btn = $("#search-btn");
    var box = $("#results");
    $("#results-section").hidden = false;
    $("#results-title").textContent = "Results for \u201c" + q + "\u201d";
    $("#results-meta").textContent = "";
    box.setAttribute("aria-busy", "true");
    if (page > 1) {
      box.insertAdjacentHTML("beforeend", '<div class="skeletons" id="more-sk" style="margin-top:14px"><div class="sk"></div></div>');
    } else {
      box.innerHTML = '<div class="skeletons"><div class="sk"></div><div class="sk"></div><div class="sk"></div><div class="sk"></div><div class="sk"></div><div class="sk"></div></div>';
      $("#results-section").scrollIntoView({ behavior: "smooth", block: "start" });
    }
    setBusy(btn, true);

    LL.api.search(q, page || 1).then(
      function (data) {
        setBusy(btn, false);
        renderResults(data, page > 1);
      },
      function (err) {
        setBusy(btn, false);
        searchError(err);
      }
    );
  }

  /* ------------------------------------------------------------------ *
   * Product loading
   * ------------------------------------------------------------------ */

  function loadProduct(code) {
    var root = $("#product-root");
    root.innerHTML = '<div class="skeletons"><div class="sk" style="height:212px"></div></div>';
    $("#crumb").textContent = "Loading\u2026";
    window.scrollTo({ top: 0, behavior: "smooth" });

    LL.api.getProduct(code).then(
      function (res) {
        if (!res || res.status !== 1) {
          renderNotFound(code);
          return;
        }
        state.product = res.product;
        renderProduct(res.product);
        rememberProduct(res.product);
      },
      function (err) {
        renderProductError(code, err);
      }
    );
  }

  function productErrorCopy(kind) {
    return {
      offline: ["Can't reach Open Food Facts", "The product database did not respond. Check your connection and try again."],
      server: ["The database is busy", "Open Food Facts returned a server error. This is usually temporary."],
      timeout: ["That took too long", "The request timed out. Try again in a moment."],
      rate: ["Too many requests", "Open Food Facts is rate-limiting this device. Wait a minute before retrying."]
    }[kind] || ["Could not load this product", "The request failed unexpectedly."];
  }

  function renderProductError(code, err) {
    var c = productErrorCopy(err && err.kind);
    $("#product-root").innerHTML =
      '<div class="state"><strong>' + esc(c[0]) + "</strong>" + esc(c[1]) +
      '<div style="margin-top:14px"><button class="btn btn-ghost btn-small" data-retry="product" data-code="' + esc(code) + '">Try again</button> ' +
      '<a class="btn btn-ghost btn-small" href="#/">Back to search</a></div></div>';
    $("#crumb").textContent = "Unavailable";
  }

  function renderNotFound(code) {
    $("#crumb").textContent = "Not found";
    $("#product-root").innerHTML =
      '<div class="state"><strong>Not in the database yet</strong>' +
      "Open Food Facts has no product for barcode <code>" + esc(code) + "</code>. " +
      "You can still check the label: paste the ingredients and LabelLens will break them down." +
      '<div style="margin-top:14px"><button class="btn" data-goto-paste>Paste the label</button> ' +
      '<a class="btn btn-ghost" href="#/">Search by name</a></div></div>';
  }

  /* ------------------------------------------------------------------ *
   * Recent products
   * ------------------------------------------------------------------ */

  function readRecent() {
    try {
      return JSON.parse(localStorage.getItem("ll.recent") || "[]");
    } catch (e) {
      return [];
    }
  }

  function rememberProduct(p) {
    var a = engine.analyzeProduct(p, state.market);
    var entry = {
      code: String(p.code),
      name: p.product_name || "",
      brands: p.brands || "",
      image: p.image_front_small_url || "",
      grade: a.score.grade,
      total: a.score.total,
      market: state.market,
      ts: Date.now()
    };
    var list = readRecent().filter(function (x) {
      return x.code !== entry.code;
    });
    list.unshift(entry);
    try {
      localStorage.setItem("ll.recent", JSON.stringify(list.slice(0, 6)));
    } catch (e) {}
    renderRecent();
  }

  function renderRecent() {
    var list = readRecent();
    var section = $("#recent-section");
    if (!list.length) {
      section.hidden = true;
      return;
    }
    section.hidden = false;
    $("#recent").innerHTML = list
      .map(function (p) {
        return (
          '<a class="result-card" href="#/p/' + encodeURIComponent(p.code) + '">' +
          thumb(p.image, p.name) +
          '<div class="result-body"><div class="result-name">' + esc(p.name || "Product") + "</div>" +
          '<div class="result-brand">' + esc(cleanBrand(p.brands, p.name)) + "</div>" +
          '<div class="result-tags">' +
          (p.market !== state.market
            ? ""
            : p.grade
              ? '<span class="pill ' + (p.grade === "A" || p.grade === "B" ? "low" : p.grade === "C" ? "caution" : "avoid") + '">Score ' + Math.round(p.total) + " \u00b7 " + esc(p.grade) + "</span>"
              : '<span class="pill neutral">Checked</span>') +
          "</div></div></a>"
        );
      })
      .join("");
  }

  /* ------------------------------------------------------------------ *
   * Rendering: product
   * ------------------------------------------------------------------ */

  var NOVA_PILL = { 1: "low", 2: "low", 3: "neutral", 4: "caution" };

  function dietInfo(tags) {
    var t = (tags || []).join(" ");
    var out = [];
    if (/en:vegan(?!-status)/.test(t)) out.push(["Vegan", "low"]);
    else if (/en:non-vegan/.test(t)) out.push(["Not vegan", "neutral"]);
    if (/en:vegetarian(?!-status)/.test(t) || /en:maybe-vegetarian/.test(t)) out.push(["Vegetarian", "low"]);
    else if (/en:non-vegetarian/.test(t)) out.push(["Not vegetarian", "neutral"]);
    if (/en:palm-oil-free/.test(t)) out.push(["No palm oil", "low"]);
    else if (/en:palm-oil\b/.test(t)) out.push(["Palm oil", "caution"]);
    return out;
  }

  function scoreBlock(a) {
    if (!a.score.grade) {
      if (!a.hasIngredients) {
        return (
          '<div class="score profile">' +
          '<div class="profile-empty">\u2014</div>' +
          '<div class="score-band" style="color:var(--muted)">No label data</div>' +
          "</div>"
        );
      }
      return (
        '<div class="score profile">' +
        '<div class="profile-counts">' +
        '<span class="profile-num ' + (a.counts.avoid ? "avoid" : "low") + '">' + a.counts.avoid + "</span>" +
        '<span class="profile-lbl">to avoid</span>' +
        '<span class="profile-num ' + (a.counts.caution ? "caution" : "low") + '">' + a.counts.caution + "</span>" +
        '<span class="profile-lbl">worth a look</span>' +
        "</div>" +
        '<div class="score-band" style="color:var(--muted)">Additive profile only</div>' +
        "</div>"
      );
    }
    var pct = Math.max(0, Math.min(1, a.score.total / 100));
    var color = BAND_COLOR[a.score.grade] || "#2c6742";
    var label =
      "LabelLens score " + Math.round(a.score.total) + " out of 100. " +
      a.score.band + ", grade " + a.score.grade + "." +
      (a.score.provisional ? " Based on limited data." : "");

    return (
      '<div class="score' + (a.score.provisional ? " provisional" : "") + '" style="--ring:' + color + '">' +
      '<div class="ring" role="img" aria-label="' + esc(label) + '">' +
      '<svg viewBox="0 0 118 118" aria-hidden="true">' +
      '<circle class="track" cx="59" cy="59" r="51"></circle>' +
      '<circle class="value" cx="59" cy="59" r="51" style="stroke-dasharray:' + (pct * CIRC).toFixed(1) + " " + CIRC.toFixed(1) + '"></circle>' +
      "</svg>" +
      '<div class="label"><span class="num">' + Math.round(a.score.total) + '</span><span class="of">/ 100</span></div>' +
      "</div>" +
      '<div class="score-band"><span class="grade">' + esc(a.score.grade) + "</span>" + esc(a.score.band) + "</div>" +
      (a.score.provisional ? '<span class="pill caution">Limited data</span>' : "") +
      "</div>"
    );
  }

  function joinList(arr) {
    if (arr.length <= 1) return arr[0] || "";
    if (arr.length === 2) return arr[0] + " and " + arr[1];
    return arr.slice(0, -1).join(", ") + ", and " + arr[arr.length - 1];
  }

  /* One label for the GMO state, shared by the verdict pills: "no statement"
   * and "no flag" are very different messages in the EU and the US. */
  function gmoPill(g) {
    var alarming = g.level === "likely" || g.level === "declared" || g.level === "possible";
    var label =
      g.level === "likely" || g.level === "declared" ? "GMO risk" :
      g.level === "possible" ? "Possible GMO" :
      g.level === "certified" ? "Non-GMO claim" :
      g.level === "eu-low" ? "No GM statement" : "No GMO crops";
    return '<span class="pill ' + (alarming ? "caution" : "low") + '">' + label + "</span>";
  }

  function verdict(a) {
    var isTraits = [];
    var hasTraits = [];
    if (a.nova === 4) isTraits.push("ultra-processed");
    else if (a.nova === 3) isTraits.push("processed");
    if (a.counts.avoid) hasTraits.push("contains " + plural(a.counts.avoid, "ingredient") + " we would avoid");
    if (a.counts.caution) hasTraits.push("has " + plural(a.counts.caution, "additive") + " worth checking");
    if (a.gmo.level === "likely" || a.gmo.level === "declared") hasTraits.push("probably contains GM-sourced ingredients");

    var head;
    if (!a.score.grade) {
      head = a.hasIngredients
        ? "Not enough data for a health score, but the ingredient list is readable"
        : "There is no ingredient list on file for this product yet";
    } else if (a.score.total >= 85) {
      head = "A clean label for a packaged food";
    } else if (a.score.total >= 70) {
      head = "Broadly fine, with a couple of things to note";
    } else if (a.score.total >= 55) {
      head = "Middling: a processed product with real trade-offs";
    } else if (a.score.total >= 40) {
      head = "A weak label";
    } else {
      head = "Hard to defend nutritionally";
    }

    var tail = ".";
    if (isTraits.length) tail = ". It is " + joinList(isTraits) + ".";
    if (hasTraits.length) tail += (isTraits.length ? " It also " : " It ") + joinList(hasTraits) + ".";
    return esc(head) + esc(tail);
  }

  function ingredientRow(row) {
    var tier = row.tier === "none" ? "" : row.tier;
    var chips = row.matches
      .map(function (m) {
        var chipLabel = m.e ? m.e + " " + (m.fn || m.name) : m.name;
        return '<button type="button" class="tag ' + m.t + '" data-note>' + esc(chipLabel) + "</button>";
      })
      .join("");

    var notes = row.matches.length
      ? '<details class="note"><summary>What this is</summary>' +
        row.matches
          .map(function (m) {
            return (
              "<p><strong>" + esc((m.e ? m.e + " \u00b7 " : "") + m.name) + "</strong> \u2014 " + esc(m.note) +
              "</p>" +
              (m.eu || m.us
                ? '<div class="market-note"><span><b>EU</b> ' + esc(m.eu) + "</span><span><b>US</b> " + esc(m.us) + "</span></div>"
                : "")
            );
          })
          .join("") +
        "</details>"
      : "";

    return (
      '<li class="ing" data-tier="' + tier + '" data-flagged="' + (row.matches.length ? "1" : "0") + '">' +
      '<span class="dot ' + tier + '" aria-hidden="true"></span>' +
      "<div>" +
      '<div class="ing-text">' + esc(row.text) + "</div>" +
      (chips ? '<div class="ing-chips">' + chips + "</div>" : "") +
      notes +
      "</div></li>"
    );
  }

  function ingredientsPanel(a) {
    if (!a.rows.length) {
      return (
        '<div class="panel"><div class="panel-head"><h2>What\u2019s in it</h2></div>' +
        '<p class="empty-list">Open Food Facts has no ingredient list for this product. ' +
        "You can paste the text from the pack to get a full breakdown.</p>" +
        '<button class="btn btn-ghost btn-small" data-goto-paste>Paste the label</button></div>'
      );
    }

    var flagged = a.rows.filter(function (r) {
      return r.tier === "avoid" || r.tier === "caution";
    }).length;

    return (
      '<div class="panel">' +
      '<div class="panel-head"><h2>What\u2019s in it</h2>' +
      '<span class="meta">' + plural(a.rows.length, "ingredient") + " \u00b7 " +
      plural(a.notables.filter(function (n) { return n.kind === "additive"; }).length, "additive") + "</span></div>" +
      '<div class="ing-filter" role="group" aria-label="Filter ingredients">' +
      '<button type="button" data-filter="all" aria-pressed="true">All</button>' +
      '<button type="button" data-filter="flagged" aria-pressed="false">Worth knowing' + (flagged ? " (" + flagged + ")" : "") + "</button>" +
      '<button type="button" data-filter="additives" aria-pressed="false">Additives</button>' +
      "</div>" +
      '<ul class="ing-list" id="ing-list">' + a.rows.map(ingredientRow).join("") + "</ul>" +
      "</div>"
    );
  }

  function notablesPanel(a) {
    var additives = a.notables.filter(function (n) {
      return n.kind === "additive";
    });
    var flags = a.notables.filter(function (n) {
      return n.kind === "ingredient";
    });

    if (!additives.length && !flags.length) {
      return (
        '<div class="panel"><div class="panel-head"><h2>Additives</h2></div>' +
        '<p class="empty-list">No additives from our reference appear on this label.</p></div>'
      );
    }

    function item(n) {
      var status =
        n.eu || n.us
          ? '<div class="market-note"><span><b>EU</b> ' + esc(n.eu) + "</span><span><b>US</b> " + esc(n.us) + "</span></div>"
          : "";
      return (
        "<li><div>" +
        '<div class="tag ' + n.t + '" style="margin-bottom:4px">' + esc((n.e ? n.e + " \u00b7 " : "") + n.name) +
        (n.fn ? '<span class="fn">' + esc(n.fn) + "</span>" : "") + "</div>" +
        '<div style="font-size:13px;line-height:1.5;color:var(--ink-2)">' + esc(n.note) + "</div>" +
        status +
        "</div></li>"
      );
    }

    var body = "";
    if (additives.length) {
      body +=
        '<h3 style="font-size:13px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin:0 0 8px">Additives</h3>' +
        '<ul class="ing-list" style="margin-bottom:16px">' + additives.map(item).join("") + "</ul>";
    }
    if (flags.length) {
      body +=
        '<h3 style="font-size:13px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin:0 0 8px">Ingredient flags</h3>' +
        '<ul class="ing-list">' + flags.map(item).join("") + "</ul>";
    }

    return '<div class="panel"><div class="panel-head"><h2>Additives &amp; flags</h2>' +
      '<span class="meta">' + a.counts.avoid + " avoid \u00b7 " + a.counts.caution + " caution \u00b7 " + a.counts.low + " low risk" +
      (a.counts.unknown ? " \u00b7 " + a.counts.unknown + " unclassified" : "") + "</span></div>" +
      body + "</div>";
  }

  function nutritionPanel(a) {
    var n = a.nutrition;
    if (!n.rows.length) {
      return (
        '<div class="panel"><div class="panel-head"><h2>Nutrition</h2></div>' +
        '<p class="empty-list">No nutrient values are recorded for this product.</p></div>'
      );
    }
    var rows = n.rows
      .map(function (r) {
        var sub = /^of which|^Added sugars/.test(r.label) ? ' class="sub"' : "";
        var width = r.pct === null ? 0 : Math.min(100, r.pct);
        var cls = r.pct >= 50 ? "vhi" : r.pct >= 25 ? "hi" : "";
        return (
          "<tr" + sub + "><td>" + esc(r.label) + "</td>" +
          '<td class="num">' + esc(r.value) + "</td>" +
          '<td class="bar-cell"><div class="bar"><i class="' + cls + '" style="width:' + width + '%"></i></div></td>' +
          '<td class="num pct">' + (r.pct === null ? "" : r.pct + "%") + "</td></tr>"
        );
      })
      .join("");

    return (
      '<div class="panel"><div class="panel-head"><h2>Nutrition</h2>' +
      '<span class="meta">per 100 g \u00b7 % of ' + (a.market === "eu" ? "reference intake" : "daily value") + "</span></div>" +
      '<table class="nutri"><thead><tr><th>' + (a.market === "eu" ? "Typical values" : "Nutrient") + '</th><th class="num">100 g</th><th class="bar-cell"></th><th class="num">%</th></tr></thead>' +
      "<tbody>" + rows + "</tbody></table>" +
      '<p class="lede-note" style="margin:12px 0 0">' +
      (a.market === "eu"
        ? "Reference intake for an average adult (8 400 kJ / 2 000 kcal)."
        : "US daily values for a 2 000 kcal diet.") +
      " Bars show the share of a full day's allowance in 100 g.</p></div>"
    );
  }

  function gmoPanel(a) {
    var g = a.gmo;
    var badgeCls = g.level === "declared" ? "avoid" : g.level === "likely" || g.level === "possible" ? "caution" : "";
    var triggers = g.triggers.length
      ? (g.level === "eu-low"
          ? '<p class="trigger-intro">Crop-derived ingredients, any of which would need a GM statement if they were GM:</p>'
          : "") +
        '<ul class="gmo-triggers">' +
        g.triggers
          .map(function (t) {
            return '<li><span>' + esc(t.text) + '</span><span class="crop">' + esc(t.crop) +
              (t.strength === "ambiguous" ? " \u00b7 possible" : "") + "</span></li>";
          })
          .join("") +
        "</ul>"
      : "";

    return (
      '<div class="panel gmo">' +
      '<div class="panel-head"><h2>GMO check</h2><span class="meta">' + (a.market === "eu" ? "EU rules" : "US rules") + "</span></div>" +
      '<div class="gmo-head"><span class="gmo-badge ' + badgeCls + '">' +
      (g.level === "none" || g.level === "eu-low" || g.level === "certified" ? "\u2713 " : "\u26a0 ") +
      esc(g.headline) + "</span></div>" +
      "<p>" + esc(g.detail) + "</p>" +
      triggers +
      '<div class="rule"><b>What the ' + (a.market === "eu" ? "EU" : "US") + " rule requires</b>" + esc(g.rule) + "</div>" +
      "</div>"
    );
  }

  function breakdownPanel(a) {
    var s = a.score;
    if (!s.pillars.length) {
      return (
        '<div class="panel"><div class="panel-head"><h2>Score breakdown</h2></div>' +
        '<p class="empty-list">Not enough data to score this product. Open Food Facts often lacks US ingredient lists; pasting the label fixes that.</p></div>'
      );
    }
    var rows = s.pillars
      .map(function (p) {
        var pct = p.max ? (p.points / p.max) * 100 : 0;
        return (
          '<li class="bd-row"><div class="bd-top"><b>' + esc(p.label) + "</b>" +
          "<span>" + Math.round(p.points) + " / " + p.max + "</span></div>" +
          '<div class="bd-track"><i style="width:' + pct.toFixed(1) + '%"></i></div>' +
          '<ul class="bd-details">' + p.details.map(function (d) {
            return "<li>" + esc(d) + "</li>";
          }).join("") + "</ul></li>"
        );
      })
      .join("");

    return (
      '<div class="panel"><div class="panel-head"><h2>Score breakdown</h2>' +
      '<span class="meta">' + (s.graded
        ? Math.round(s.coverage * 100) + "% of the score is backed by data"
        : "No grade \u2014 " + Math.round(s.coverage * 100) + "% of the data needed") + "</span></div>" +
      '<ul class="breakdown">' + rows + "</ul>" +
      (!s.graded
        ? '<div class="banner warn" style="margin-top:16px"><div><strong>Not enough data for a grade</strong>' +
          "The ingredient analysis above is complete, but a health score needs processing and nutrition too.</div></div>"
        : s.provisional
          ? '<div class="banner warn" style="margin-top:16px"><div><strong>Provisional</strong>Some data is missing, so the score rests on the sections above only.</div></div>'
          : "") +
      "</div>"
    );
  }

  function marketPanel(a) {
    var diffs = a.notables.filter(function (n) {
      return n.eu && n.us && n.eu !== n.us;
    });
    if (!diffs.length) return "";
    return (
      '<div class="panel"><div class="panel-head"><h2>EU vs US differences</h2></div>' +
      '<p class="lede-note">These ingredients are treated differently on each side of the Atlantic.</p>' +
      '<ul class="ing-list">' +
      diffs
        .map(function (n) {
          return (
            "<li><div>" +
            '<div class="tag ' + n.t + '" style="margin-bottom:5px">' + esc((n.e ? n.e + " \u00b7 " : "") + n.name) + "</div>" +
            '<div class="market-note" style="border:0;padding:0;margin:0">' +
            "<span><b>EU</b> " + esc(n.eu) + "</span><span><b>US</b> " + esc(n.us) + "</span></div>" +
            "</div></li>"
          );
        })
        .join("") +
      "</ul></div>"
    );
  }

  function factsPanel(p) {
    var allergens = (p.allergens_tags || []).map(prettyTag);
    var traces = (p.traces_tags || []).map(prettyTag);
    var cats = (p.categories_tags || []).slice(0, 4).map(prettyTag);
    var countries = (p.countries_tags || []).map(prettyTag);
    var diet = dietInfo(p.ingredients_analysis_tags);
    var labels = (p.labels_tags || []).filter(function (t) {
      return !/triman|recycl|green-dot|nutriscore|nova-group|fsc|roundtable|palm-oil|max-havelaar|carbon/.test(String(t));
    }).map(prettyTag).slice(0, 6);

    var rows = [];
    if (diet.length) {
      rows.push(
        "<div><h3>Diet</h3><div class=\"result-tags\">" +
        diet.map(function (d) {
          return '<span class="pill ' + d[1] + '">' + esc(d[0]) + "</span>";
        }).join("") + "</div></div>"
      );
    }
    if (allergens.length || traces.length) {
      rows.push(
        "<div><h3>Allergens</h3><div class=\"result-tags\">" +
        (allergens.length
          ? allergens.map(function (x) { return '<span class="pill avoid">' + esc(x) + "</span>"; }).join("")
          : '<span class="pill low">None declared</span>') +
        traces.map(function (x) { return '<span class="pill caution">may contain ' + esc(x) + "</span>"; }).join("") +
        "</div></div>"
      );
    }
    if (labels.length) {
      rows.push(
        "<div><h3>Claims</h3><div class=\"result-tags\">" +
        labels.map(function (x) { return '<span class="pill neutral">' + esc(x) + "</span>"; }).join("") +
        "</div></div>"
      );
    }
    if (cats.length) {
      rows.push("<div><h3>Category</h3><p class=\"lede-note\" style=\"margin:0\">" + esc(cats.join(" \u203a ")) + "</p></div>");
    }
    if (countries.length) {
      rows.push("<div><h3>Sold in</h3><p class=\"lede-note\" style=\"margin:0\">" + esc(countries.slice(0, 6).join(", ")) + "</p></div>");
    }
    if (!rows.length) return "";

    return (
      '<div class="panel"><div class="panel-head"><h2>Pack facts</h2></div>' +
      '<div style="display:grid;gap:14px">' +
      rows.join("").replace(/<h3>/g, '<h3 style="font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);margin:0 0 6px;font-family:var(--sans);font-weight:700">') +
      "</div></div>"
    );
  }

  function completenessNote(p, a) {
    var gaps = [];
    if (!a.hasIngredients) gaps.push("ingredient list");
    if (!p.nova_group) gaps.push("processing level (NOVA)");
    if (!a.nutrition.rows.length) gaps.push("nutrition values");
    if (!gaps.length) return "";
    return (
      '<div class="banner info" style="margin-top:16px"><div><strong>Missing from the database</strong>' +
      esc(gaps.join(", ")) + ". Open Food Facts is crowd-sourced; US products are often incomplete. " +
      "Paste the label to fill the gap.</div></div>"
    );
  }

  function renderProduct(p, opts) {
    opts = opts || {};
    var a = engine.analyzeProduct(p, state.market);
    var name = p.product_name || "Unnamed product";
    var nc = p.nutriscore_grade;
    var hasNutri = nc && nc !== "unknown" && nc !== "not-applicable";

    $("#crumb").textContent = name;
    document.title = name + " \u2014 LabelLens";

    var pills = "";
    if (p.nova_group) pills += '<span class="pill ' + (NOVA_PILL[p.nova_group] || "neutral") + '">NOVA ' + esc(p.nova_group) + "</span>";
    if (hasNutri) pills += '<span class="pill neutral">Nutri-Score ' + esc(String(nc).toUpperCase()) + "</span>";
    if (a.gmo.level === "declared") pills += '<span class="pill avoid">Bioengineered</span>';
    if (a.palm) pills += '<span class="pill caution">Palm oil</span>';

    var html =
      '<div class="product-head">' +
      thumb(p.image_front_small_url || p.image_front_url, name, "product-image") +
      '<div class="product-title">' +
      "<h1>" + esc(name) + "</h1>" +
      '<div class="product-sub">' +
      (p.brands ? "<span>" + esc(p.brands) + "</span>" : "") +
      (p.quantity ? "<span>" + esc(p.quantity) + "</span>" : "") +
      (p.serving_size ? "<span>Per serving: " + esc(p.serving_size) + "</span>" : "") +
      "</div>" +
      '<div class="product-flags">' + (pills || '<span class="pill neutral">Limited label data</span>') + "</div>" +
      "</div>" +
      scoreBlock(a) +
      "</div>" +
      (opts.manual
        ? '<div class="banner info" style="margin-top:16px"><div><strong>Analysed from pasted text</strong>' +
          "Only the ingredient list was checked, so processing level and nutrition are not scored. " +
          "The additive and GMO analysis below is complete.</div></div>"
        : "") +
      '<div class="product-grid">' +
      "<div>" +
      '<div class="panel"><div class="panel-head"><h2>The verdict</h2><span class="meta">' +
      (state.market === "eu" ? "EU" : "US") + " rules</span></div>" +
      '<p class="verdict">' + verdict(a, p) + "</p>" +
      '<div class="result-tags">' +
      '<span class="pill ' + (a.counts.avoid ? "avoid" : "low") + '">' + a.counts.avoid + " to avoid</span>" +
      '<span class="pill ' + (a.counts.caution ? "caution" : "low") + '">' + a.counts.caution + " worth a look</span>" +
      gmoPill(a.gmo) +
      "</div>" +
      (opts.manual ? "" : completenessNote(p, a)) +
      "</div>" +
      ingredientsPanel(a) +
      notablesPanel(a) +
      factsPanel(p) +
      "</div>" +
      "<div>" +
      nutritionPanel(a) +
      gmoPanel(a) +
      marketPanel(a) +
      breakdownPanel(a) +
      "</div>" +
      "</div>" +
      '<div class="disclaimer">' +
      "<p><strong>Source.</strong> Product data from Open Food Facts. LabelLens analysis, scores and GMO inference are our own heuristics, not regulatory findings.</p>" +
      "<p>Not medical or dietary advice. If you have an allergy or a medical condition, check the pack and consult a professional.</p>" +
      "</div>";

    $("#product-root").innerHTML = html;
    window.scrollTo({ top: 0, behavior: opts.fromCache ? "auto" : "smooth" });

    $$("[data-filter]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var f = btn.dataset.filter;
        $$("[data-filter]").forEach(function (b) {
          b.setAttribute("aria-pressed", String(b === btn));
        });
        $$("#ing-list .ing").forEach(function (li) {
          var show =
            f === "all" ||
            (f === "flagged" && (li.dataset.tier === "avoid" || li.dataset.tier === "caution")) ||
            (f === "additives" && li.dataset.flagged === "1");
          li.hidden = !show;
        });
      });
    });
  }

  /* ------------------------------------------------------------------ *
   * Manual label mode
   * ------------------------------------------------------------------ */

  function analyzeManual(text, name) {
    text = String(text || "").trim();
    if (text.length < 8) {
      toast("Paste the ingredient list first");
      $("#label-text").focus();
      return;
    }
    if (text.length > 6000) text = text.slice(0, 6000);
    state.manualText = text;
    state.manualName = name || "";
    try {
      sessionStorage.setItem("ll.label", text);
      sessionStorage.setItem("ll.labelName", name || "");
    } catch (e) {}
    if (location.hash === "#/label") {
      showView("product");
      renderManual(text, name);
    } else {
      location.hash = "#/label";
    }
  }

  function renderManual(text, name) {
    var pseudo = {
      code: "manual",
      product_name: name ? name : "Pasted ingredient list",
      brands: "Checked on this device",
      ingredients_text: text,
      ingredients: [],
      nutriments: null,
      nova_group: null,
      labels_tags: [],
      ingredients_analysis_tags: [],
      categories_tags: [],
      allergens_tags: [],
      traces_tags: [],
      countries_tags: []
    };
    $("#crumb").textContent = "Pasted label";
    document.title = "Pasted label \u2014 LabelLens";
    renderProduct(pseudo, { manual: true });
  }

  /* ------------------------------------------------------------------ *
   * Routing
   * ------------------------------------------------------------------ */

  function showView(which) {
    $("#view-home").hidden = which !== "home";
    $("#view-product").hidden = which !== "product";
  }

  function route() {
    var h = location.hash || "#/";
    var m = h.match(/^#\/p\/([^/?#]+)/);
    if (m) {
      showView("product");
      loadProduct(decodeURIComponent(m[1]));
      return;
    }
    if (h.indexOf("#/label") === 0) {
      showView("product");
      var saved = "";
      try {
        saved = sessionStorage.getItem("ll.label") || "";
      } catch (e) {}
      if (saved) renderManual(saved, sessionStorage.getItem("ll.labelName") || "");
      else {
        showView("home");
        setMode("paste");
      }
      return;
    }
    showView("home");
    document.title = "LabelLens \u2014 see what's really in your food";
    if (h === "#how") {
      setTimeout(function () {
        var el = $("#how");
        if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 40);
    } else if (h !== "#/" && h !== "") {
      /* Unknown route: show home and make the URL match, without adding a
       * history entry or firing hashchange. */
      try { history.replaceState(null, "", "#/"); } catch (e) { location.hash = "#/"; }
    }
  }

  /* ------------------------------------------------------------------ *
   * Barcode scanner
   * ------------------------------------------------------------------ */

  var scan = { stream: null, detector: null, timer: null };

  function stopScan() {
    if (scan.timer) clearInterval(scan.timer);
    scan.timer = null;
    if (scan.stream) {
      scan.stream.getTracks().forEach(function (t) {
        t.stop();
      });
      scan.stream = null;
    }
    var modal = $("#scan-modal");
    modal.hidden = true;
  }

  function startScan() {
    var modal = $("#scan-modal");
    modal.hidden = false;
    var video = $("#scan-video");

    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "environment" }, audio: false })
      .then(function (stream) {
        scan.stream = stream;
        video.srcObject = stream;
        return video.play();
      })
      .then(function () {
        var BD = window.BarcodeDetector;
        var formats = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128"];
        var supported = BD.getSupportedFormats ? BD.getSupportedFormats() : Promise.resolve(formats);
        return supported.then(function (list) {
          var usable = formats.filter(function (f) {
            return (list || formats).indexOf(f) !== -1;
          });
          scan.detector = new BD({ formats: usable.length ? usable : formats });
          scan.timer = setInterval(function () {
            if (!scan.detector || !video.videoWidth) return;
            scan.detector
              .detect(video)
              .then(function (codes) {
                if (codes && codes.length) {
                  var raw = codes[0].rawValue;
                  stopScan();
                  if (raw) {
                    toast("Barcode " + raw + " found");
                    location.hash = "#/p/" + encodeURIComponent(raw);
                  }
                }
              })
              .catch(function () {});
          }, 350);
        });
      })
      .catch(function () {
        stopScan();
        toast("Camera unavailable. Type the barcode instead.");
      });
  }

  /* ------------------------------------------------------------------ *
   * Scoring explainer
   * ------------------------------------------------------------------ */

  function renderScoringTable() {
    var S = engine.SCORING;
    var rows = [
      {
        k: "Processing",
        w: S.weights.processing,
        t: "How far the food is from its original form, using the NOVA classification."
      },
      {
        k: "Additives",
        w: S.weights.additives,
        t: "Each additive or flagged ingredient that the label reveals."
      },
      {
        k: "Nutrition",
        w: S.weights.nutrition,
        t: "Sugars, saturated fat and salt per 100 g, against adult reference intakes."
      },
      {
        k: "Flags",
        w: S.weights.flags,
        t: "GMO risk, palm oil and artificial flavour."
      }
    ];

    var cards = rows
      .map(function (r, i) {
        var detail = "";
        if (i === 0) detail = "NOVA 1 \u2192 30 pts \u00b7 2 \u2192 24 \u00b7 3 \u2192 15 \u00b7 4 \u2192 5";
        if (i === 1) detail = "\u2212" + S.avoidPenalty + " per ingredient to avoid \u00b7 \u2212" + S.cautionPenalty + " per caution (some softer)";
        if (i === 2) detail = "Sugars free under 5 g \u00b7 sat fat under 1.5 g \u00b7 salt under 0.3 g per 100 g";
        if (i === 3) detail = "\u22125 likely GM \u00b7 \u22122 possible GM \u00b7 \u22122 palm oil \u00b7 \u22122 artificial flavour";
        return (
          '<div class="bd-row">' +
          '<div class="bd-top"><b>' + esc(r.k) + " \u00b7 " + r.w + " points</b><span></span></div>" +
          '<div class="bd-track"><i style="width:' + r.w + '%"></i></div>' +
          '<p style="margin:4px 0 0;font-size:13px;color:var(--muted)">' + esc(r.t) + "</p>" +
          '<p style="margin:2px 0 0;font-size:12.5px;color:var(--ink-2)">' + esc(detail) + "</p>" +
          "</div>"
        );
      })
      .join("");

    var bands = S.bands
      .map(function (b) {
        return '<span class="pill" style="background:' + BAND_COLOR[b.grade] + '1a;color:' + BAND_COLOR[b.grade] + '">' +
          b.grade + " \u00b7 " + esc(b.label) + (b.min ? " \u2265" + b.min : "") + "</span>";
      })
      .join(" ");

    $("#scoring-table").innerHTML =
      '<div style="display:grid;gap:14px">' + cards + "</div>" +
      '<p style="margin:18px 0 6px;font-size:13px;color:var(--muted)">Grade bands</p><div class="result-tags">' + bands + "</div>" +
      '<p style="margin:14px 0 0;font-size:13px;color:var(--muted)">If a section has no data it is dropped and the rest is rescaled. Under 70% coverage the score is marked provisional; below 50% no grade is shown at all.</p>';
  }

  /* ------------------------------------------------------------------ *
   * Events
   * ------------------------------------------------------------------ */

  function bind() {
    $$("[data-market]").forEach(function (b) {
      b.addEventListener("click", function () {
        setMarket(b.dataset.market);
      });
    });

    $$(".mode-tabs button").forEach(function (b) {
      b.addEventListener("click", function () {
        setMode(b.dataset.mode);
      });
    });

    $("#form-search").addEventListener("submit", function (e) {
      e.preventDefault();
      runSearch($("#q").value, 1);
    });

    $("#form-barcode").addEventListener("submit", function (e) {
      e.preventDefault();
      var v = $("#barcode").value;
      if (!LL.api.barcodeCandidates(v).length) {
        toast("Enter the digits printed under the barcode");
        return;
      }
      location.hash = "#/p/" + encodeURIComponent(LL.api.barcodeCandidates(v)[0]);
    });

    $("#analyse-btn").addEventListener("click", function () {
      analyzeManual($("#label-text").value, "");
    });

    $("#label-text").addEventListener("keydown", function (e) {
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") analyzeManual($("#label-text").value, "");
    });

    $("#examples").addEventListener("click", function (e) {
      var chip = e.target.closest("[data-example]");
      if (!chip) return;
      $("#q").value = chip.dataset.example;
      runSearch(chip.dataset.example, 1);
    });

    document.addEventListener("click", function (e) {
      var t = e.target;

      var paste = t.closest("[data-goto-paste]");
      if (paste) {
        location.hash = "#/";
        setMode("paste");
        if (state.manualText) $("#label-text").value = state.manualText;
        setTimeout(function () {
          $("#label-text").focus();
          $("#label-text").scrollIntoView({ behavior: "smooth", block: "center" });
        }, 60);
        return;
      }

      var retry = t.closest("[data-retry]");
      if (retry) {
        if (retry.dataset.retry === "search") runSearch(state.query, 1);
        else if (retry.dataset.retry === "product") loadProduct(retry.dataset.code);
        return;
      }

      if (t.id === "more-btn") {
        var next = (state.pages || 1) + 1;
        setBusy(t, true, "Loading\u2026");
        LL.api.search(state.query, next).then(
          function (d) {
            renderResults(d, true);
          },
          function (err) {
            setBusy(t, false);
            toast(err && err.kind === "rate" ? "Rate limited \u2014 wait a minute" : "Could not load more results");
          }
        );
        return;
      }

      var noteBtn = t.closest("[data-note]");
      if (noteBtn) {
        var det = noteBtn.closest(".ing").querySelector("details.note");
        if (det) {
          det.open = !det.open;
          if (det.open) det.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
        return;
      }

      if (t.id === "clear-recent") {
        try {
          localStorage.removeItem("ll.recent");
        } catch (err) {}
        renderRecent();
        return;
      }
    });

    $("#scan-btn").addEventListener("click", startScan);
    $("#scan-cancel").addEventListener("click", stopScan);
    $("#scan-modal").addEventListener("click", function (e) {
      if (e.target.id === "scan-modal") stopScan();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") stopScan();
    });

    window.addEventListener("hashchange", route);
  }

  /* ------------------------------------------------------------------ *
   * Boot
   * ------------------------------------------------------------------ */

  /* ------------------------------------------------------------------ *
   * Installability
   * ------------------------------------------------------------------ */

  function isStandalone() {
    return (
      window.matchMedia("(display-mode: standalone)").matches ||
      window.navigator.standalone === true
    );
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

  function installPrompt() {
    if (isStandalone()) return;
    var bar = $("#install-bar");
    if (!bar) return;

    var ua = navigator.userAgent;
    var mobile = /Android|iPhone|iPad|iPod/i.test(ua) || window.matchMedia("(max-width: 820px)").matches;
    if (!mobile) return;

    try {
      if (localStorage.getItem("ll.install.dismissed")) return;
    } catch (e) {}

    function show(text, actionText, onClick) {
      $("#install-text").textContent = text;
      var action = $("#install-action");
      action.hidden = !actionText;
      action.textContent = actionText || "";
      action.onclick = onClick || null;
      bar.hidden = false;
      document.body.classList.add("has-install");
    }

    function hide() {
      bar.hidden = true;
      document.body.classList.remove("has-install");
    }

    var dismissed = false;
    $("#install-close").addEventListener("click", function () {
      dismissed = true;
      hide();
      try {
        localStorage.setItem("ll.install.dismissed", "1");
      } catch (e) {}
    });

    var deferred = null;
    window.addEventListener("beforeinstallprompt", function (e) {
      if (dismissed) return;
      e.preventDefault();
      deferred = e;
      show("Install LabelLens \u2014 it opens like an app and works offline.", "Install", function () {
        hide();
        deferred.prompt();
        if (deferred.userChoice) {
          deferred.userChoice.then(function () {
            deferred = null;
          });
        }
      });
    });

    window.addEventListener("appinstalled", function () {
      hide();
      try {
        localStorage.setItem("ll.install.dismissed", "1");
      } catch (e) {}
    });

    /* iOS has no install prompt API, so explain the two taps instead. */
    var ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    var safari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(ua);
    if (ios && safari && !deferred) {
      show("Add LabelLens to your home screen: tap Share, then Add to Home Screen.", "", null);
    }
  }

  function boot() {
    if ("BarcodeDetector" in window) {
      var btn = $("#scan-btn");
      if (btn) btn.hidden = false;
    }
    applyMarket();
    bind();
    renderScoringTable();
    renderRecent();
    route();
    registerWorker();
    installPrompt();

    if (!navigator.onLine) {
      toast("You are offline \u2014 product lookups will fail, but pasted labels still work");
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
