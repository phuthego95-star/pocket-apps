/* Recall Radar — application shell.
 *
 * Hash routing, four views, localStorage persistence. No framework: the whole
 * app is small enough that explicit render functions stay readable.
 */

(function () {
  "use strict";

  var RR = window.RR;
  var STORE_VEHICLES = "rr.vehicles.v1";
  var STORE_BRANDS = "rr.brands.v1";
  var STALE_MS = 12 * 60 * 60 * 1000;

  var state = {
    vehicles: load(STORE_VEHICLES, []),
    brands: load(STORE_BRANDS, []),
    type: "all"
  };

  var toastTimer = null;

  /* ------------------------------------------------------------- helpers */

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(v) { return RR.escape(v); }

  function load(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      var val = raw ? JSON.parse(raw) : fallback;
      return Array.isArray(val) ? val : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function save() {
    try {
      localStorage.setItem(STORE_VEHICLES, JSON.stringify(state.vehicles));
      localStorage.setItem(STORE_BRANDS, JSON.stringify(state.brands));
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
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, 3800);
  }

  function stale(ts) { return !ts || Date.now() - ts > STALE_MS; }

  function show(id) {
    $$("main > section").forEach(function (s) { s.hidden = s.id !== id; });
  }

  function scrollTop() {
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  function num(n) {
    return typeof n === "number" ? n.toLocaleString("en-US") : n;
  }

  /* ---------------------------------------------------------------- budget */

  function renderBudget() {
    var el = $("#budget-num");
    var wrap = $("#budget");
    if (!el || !wrap) return;
    var left = RR.remaining();
    el.textContent = num(left);
    wrap.classList.toggle("low", left < 200);
    wrap.title =
      "openFDA allows " + num(RR.LIMITS.perDay) + " requests per day without a key. " +
      num(left) + " left today.";
  }

  /* -------------------------------------------------------------- watchlist */

  function renderWatchlist() {
    var host = $("#watchlist");
    if (!host) return;

    if (!state.vehicles.length && !state.brands.length) {
      host.innerHTML = "";
      return;
    }

    var html = "";

    if (state.vehicles.length) {
      html += '<div class="watch-group"><h2>Cars</h2><div class="watch-items">';
      state.vehicles.forEach(function (v) {
        var title = vehicleLabel(v) || v.vin || "Vehicle";
        var sub = v.vin ? v.vin : "Added by make and model";
        var status = vehicleStatus(v);
        html +=
          '<a class="watch-card" href="#/v/' + encodeURIComponent(v.id) + '">' +
            '<button class="watch-remove" type="button" data-remove-vehicle="' + esc(v.id) + '" ' +
              'aria-label="Remove ' + esc(title) + '">&times;</button>' +
            '<span class="wc-title">' + esc(title) + "</span>" +
            '<span class="wc-sub">' + esc(sub) + "</span>" +
            '<span class="wc-count ' + status.tone + '"><span class="dot"></span>' + esc(status.text) + "</span>" +
          "</a>";
      });
      html += "</div></div>";
    }

    if (state.brands.length) {
      html += '<div class="watch-group"><h2>Brands</h2><div class="watch-items">';
      state.brands.forEach(function (b) {
        var status = brandStatus(b);
        html +=
          '<a class="watch-card" href="#/b/' + encodeURIComponent(b.id) + '">' +
            '<button class="watch-remove" type="button" data-remove-brand="' + esc(b.id) + '" ' +
              'aria-label="Stop watching ' + esc(b.name) + '">&times;</button>' +
            '<span class="wc-title">' + esc(b.name) + "</span>" +
            '<span class="wc-sub">' + (b.checkedAt ? "Checked " + esc(RR.relative(new Date(b.checkedAt))) : "Not checked yet") + "</span>" +
            '<span class="wc-count ' + status.tone + '"><span class="dot"></span>' + esc(status.text) + "</span>" +
          "</a>";
      });
      html += "</div></div>";
    }

    host.innerHTML = html;
  }

  function vehicleLabel(v) {
    return [v.year, RR.titleCase(v.make), v.model].filter(Boolean).join(" ") || "Vehicle";
  }

  function vehicleStatus(v) {
    if (!v.checkedAt) return { tone: "unknown", text: v.busy ? "Checking\u2026" : "Not checked yet" };
    if (v.error) return { tone: "unknown", text: "Check failed" };
    if (!v.count) return { tone: "none", text: "No recalls found" };
    return { tone: "has", text: v.count + (v.count === 1 ? " recall" : " recalls") };
  }

  function brandStatus(b) {
    if (!b.checkedAt) return { tone: "unknown", text: b.busy ? "Checking\u2026" : "Not checked yet" };
    if (b.error) return { tone: "unknown", text: "Check failed" };
    if (!b.total) return { tone: "none", text: "No recalls found" };
    return { tone: "has", text: b.total + (b.total === 1 ? " recall" : " recalls") };
  }

  /* ------------------------------------------------------------- navigation */

  function route() {
    var raw = location.hash.replace(/^#\/?/, "");
    var split = raw.split("?");
    var path = split[0] || "";
    var params = new URLSearchParams(split[1] || "");
    var parts = path.split("/").filter(Boolean);

    clearBusyMarks();

    if (!parts.length) {
      show("view-home");
      renderWatchlist();
      renderBudget();
      return;
    }

    switch (parts[0]) {
      case "v":
        openVehicle(decodeURIComponent(parts.slice(1).join("/")));
        return;
      case "b":
        openBrand(decodeURIComponent(parts.slice(1).join("/")));
        return;
      case "s":
        openSearch(params.get("q") || "", params.get("type") || "all");
        return;
      case "r":
        openRecord(parts[1], decodeURIComponent(parts.slice(2).join("/")));
        return;
      case "about":
        show("view-about");
        renderClasses();
        scrollTop();
        return;
      default:
        location.hash = "#/";
    }
  }

  function clearBusyMarks() {
    state.vehicles.forEach(function (v) { if (v.busy) { v.busy = false; } });
    state.brands.forEach(function (b) { if (b.busy) { b.busy = false; } });
  }

  /* ---------------------------------------------------------------- vehicle */

  function findVehicle(id) {
    for (var i = 0; i < state.vehicles.length; i++) {
      if (state.vehicles[i].id === id) return state.vehicles[i];
    }
    return null;
  }

  function openVehicle(id) {
    show("view-vehicle");
    scrollTop();
    var v = findVehicle(id);
    if (!v) {
      $("#vehicle-root").innerHTML = missingState("That vehicle is not in your list.", "#/", "Back to your cars");
      return;
    }
    renderVehicle(v);
    if (stale(v.checkedAt) && !v.busy) refreshVehicle(v);
  }

  function refreshVehicle(v) {
    v.busy = true;
    v.error = "";
    save();
    renderWatchlist();
    renderVehicle(v);

    var work;
    if (v.vin && !v.make) {
      work = RR.api.decodeVin(v.vin).then(function (decoded) {
        v.make = decoded.make;
        v.model = decoded.model;
        v.year = decoded.year;
        v.body = decoded.body;
        v.fuel = decoded.fuel;
        v.plant = decoded.plant;
        state.vehicles.forEach(function (other) {
          if (other.id === v.id) {
            other.make = v.make; other.model = v.model; other.year = v.year;
            other.body = v.body; other.fuel = v.fuel; other.plant = v.plant;
          }
        });
        return RR.api.vehicleRecalls(v.make, v.model, v.year);
      });
    } else if (!v.make || !v.model || !v.year) {
      v.busy = false;
      v.error = "Add a make, model and year to check this vehicle.";
      save();
      renderVehicle(v);
      renderWatchlist();
      return;
    } else {
      work = RR.api.vehicleRecalls(v.make, v.model, v.year);
    }

    work
      .then(function (result) {
        v.records = result.records;
        v.count = result.count;
        v.checkedAt = Date.now();
        v.error = "";
      })
      .catch(function (err) {
        v.error = err.message || "Could not check recalls.";
      })
      .then(function () {
        v.busy = false;
        save();
        renderBudget();
        renderWatchlist();
        if (location.hash.indexOf("#/v/" + encodeURIComponent(v.id)) === 0) renderVehicle(v);
      });
  }

  function renderVehicle(v) {
    var root = $("#vehicle-root");
    var title = vehicleLabel(v) || "Vehicle";
    var subtitle = v.body || (v.vin ? "VIN " + v.vin : "");

    var head =
      '<div class="crumb"><a href="#/">Home</a> <span aria-hidden="true">/</span> Vehicle</div>' +
      '<div class="detail-head">' +
        "<div>" +
          '<h1 class="detail-title">' + esc(title) + "</h1>" +
          '<p class="muted small">' + esc(subtitle) +
            (v.fuel ? " \u00b7 " + esc(v.fuel) : "") +
            (v.plant ? " \u00b7 built in " + esc(v.plant) : "") +
          "</p>" +
        "</div>" +
        '<button class="btn btn-ghost btn-small" type="button" data-remove-vehicle="' + esc(v.id) + '">Remove</button>' +
      "</div>";

    var status = "";
    if (v.busy) {
      status =
        '<div class="state"><div class="spinner"></div><p>Checking NHTSA for ' +
        esc(vehicleLabel(v)) + "\u2026</p></div>";
    } else if (v.error) {
      status =
        '<div class="state"><h2>Could not check this vehicle</h2><p>' + esc(v.error) + "</p>" +
        '<button class="btn btn-small" type="button" data-refresh-vehicle="' + esc(v.id) + '">Try again</button></div>';
    } else if (!v.count) {
      status =
        '<div class="state"><h2>No safety recalls on file</h2>' +
        "<p>NHTSA has no campaigns for the " + esc(vehicleLabel(v)) +
        ". That is good news, not a guarantee: a recall filed tomorrow will not be here today.</p></div>";
    }

    var caveat =
      '<p class="callout"><strong>Scope:</strong> these are the campaigns NHTSA has filed for every ' +
      esc(vehicleLabel(v)) + ", not a VIN-level match. " +
      'Some cover only part of a production run. To confirm against your exact VIN, use ' +
      '<a href="https://www.nhtsa.gov/recalls" rel="noopener" target="_blank">NHTSA\u2019s lookup</a>. ' +
      "Repairs are free at a franchised dealer whether or not you got the letter.</p>";

    var meta =
      '<p class="small muted">' +
        (v.checkedAt ? "Checked " + esc(RR.relative(new Date(v.checkedAt))) : "Not checked yet") +
        ' \u00b7 <button class="linkish" type="button" data-refresh-vehicle="' + esc(v.id) + '">Refresh</button>' +
      "</p>";

    var list = "";
    if (v.records && v.records.length) {
      list = '<div class="section-head"><h2>Safety campaigns</h2><span class="count">' +
        v.records.length + " listed</span></div><div class=\"recall-list\">";
      v.records.forEach(function (r) { list += vehicleCard(r); });
      list += "</div>";
    }

    root.innerHTML = head + meta + caveat + status + list;
  }

  function vehicleCard(r) {
    var date = RR.parseNhtsaDate(r.received);
    var flags = "";
    if (r.parkIt) flags += '<span class="badge park">Do not drive</span>';
    else if (r.parkOutside) flags += '<span class="badge park">Park outside</span>';

    return (
      '<article class="recall ' + (r.parkIt ? "c1" : "c2") + '">' +
        '<div class="recall-top">' +
          "<div>" +
            "<h3>" + esc(prettyComponent(r.component)) + "</h3>" +
            '<p class="firm">' + esc(r.manufacturer) + "</p>" +
          "</div>" +
          (flags || '<span class="badge ii">Safety</span>') +
        "</div>" +
        '<div class="recall-meta">' +
          "<span>Campaign <b>" + esc(r.campaign) + "</b></span>" +
          (date ? "<span>Filed <b>" + esc(RR.formatDate(date)) + "</b></span>" : "") +
          (r.overTheAir ? "<span><b>Software fix</b> over the air</span>" : "") +
        "</div>" +
        "<p>" + esc(r.summary) + "</p>" +
        (r.consequence ? '<p class="small"><b>Why it matters:</b> ' + esc(r.consequence) + "</p>" : "") +
        '<details class="block"><summary class="small"><b>Remedy and contacts</b></summary>' +
          "<p class=\"small\">" + esc(r.remedy) + "</p>" +
          (r.notes ? '<p class="small muted">' + esc(r.notes) + "</p>" : "") +
        "</details>" +
      "</article>"
    );
  }

  /* NHTSA components arrive SHOUTING with colons: "FUEL SYSTEM, GASOLINE:DELIVERY:FUEL PUMP". */
  function prettyComponent(value) {
    var text = String(value || "Recall").replace(/:/g, " \u203a ");
    return text.charAt(0) + text.slice(1).toLowerCase();
  }

  /* ------------------------------------------------------------------ brand */

  function findBrand(id) {
    for (var i = 0; i < state.brands.length; i++) {
      if (state.brands[i].id === id) return state.brands[i];
    }
    return null;
  }

  function openBrand(id) {
    show("view-brand");
    scrollTop();
    var b = findBrand(id);
    if (!b) {
      $("#brand-root").innerHTML = missingState("That brand is not in your list.", "#/", "Back to your brands");
      return;
    }
    renderBrand(b);
    if (stale(b.checkedAt) && !b.busy) refreshBrand(b);
  }

  function refreshBrand(b) {
    b.busy = true;
    b.error = "";
    save();
    renderWatchlist();
    renderBrand(b);

    RR.api
      .searchFda(b.name, null, { limit: 40 })
      .then(function (result) {
        b.records = result.records;
        /* Watchlist count is the number of matching recalls the API reports,
         * not the 40 records this page fetched. Sum the per-dataset totals. */
        var sum = 0;
        Object.keys(result.totals || {}).forEach(function (k) { sum += Number(result.totals[k]) || 0; });
        b.total = sum || result.records.length;
        b.totals = result.totals;
        b.checkedAt = Date.now();
        b.failed = result.failed;
        b.error = "";
        if (result.failed && result.failed.length && !result.records.length) {
          b.error = result.failed[0].message;
        }
      })
      .catch(function (err) {
        b.error = err.message || "Could not check this brand.";
      })
      .then(function () {
        b.busy = false;
        save();
        renderBudget();
        renderWatchlist();
        if (location.hash.indexOf("#/b/" + encodeURIComponent(b.id)) === 0) renderBrand(b);
      });
  }

  function renderBrand(b) {
    var root = $("#brand-root");
    var head =
      '<div class="crumb"><a href="#/">Home</a> <span aria-hidden="true">/</span> Brand</div>' +
      '<div class="detail-head">' +
        "<div>" +
          '<h1 class="detail-title">' + esc(b.name) + "</h1>" +
          '<p class="muted small">Food, drug and device recalls matched on firm or product name</p>' +
        "</div>" +
        '<button class="btn btn-ghost btn-small" type="button" data-remove-brand="' + esc(b.id) + '">Stop watching</button>' +
      "</div>";

    var meta =
      '<p class="small muted">' +
        (b.checkedAt ? "Checked " + esc(RR.relative(new Date(b.checkedAt))) : "Not checked yet") +
        ' \u00b7 <button class="linkish" type="button" data-refresh-brand="' + esc(b.id) + '">Refresh</button>' +
        (b.totals ? " \u00b7 " + esc(summaryTotals(b.totals)) : "") +
      "</p>";

    var body = "";
    if (b.busy) {
      body = '<div class="state"><div class="spinner"></div><p>Searching openFDA for \u201c' + esc(b.name) + "\u201d\u2026</p></div>";
    } else if (b.error) {
      body =
        '<div class="state"><h2>Could not check this brand</h2><p>' + esc(b.error) + "</p>" +
        '<button class="btn btn-small" type="button" data-refresh-brand="' + esc(b.id) + '">Try again</button></div>';
    } else if (!b.total) {
      body =
        '<div class="state"><h2>Nothing on file</h2>' +
        "<p>No food, drug or device enforcement reports mention \u201c" + esc(b.name) +
        "\u201d in the current index. A brand can be recalled under its parent company\u2019s name, so try the firm too.</p></div>";
    } else {
      body =
        '<div class="callout"><strong>Read before acting.</strong> These matches are by name, not by lot code. ' +
        "Check the product description and code info against the package in your hand.</div>" +
        '<div class="recall-list">';
      b.records.forEach(function (r) { body += fdaCard(r); });
      body += "</div>";
    }

    root.innerHTML = head + meta + body;
  }

  function summaryTotals(totals) {
    var bits = [];
    Object.keys(totals).forEach(function (id) {
      var t = RR.typeById(id);
      if (t && totals[id]) bits.push(totals[id] + " " + t.label.toLowerCase());
    });
    return bits.join(" \u00b7 ");
  }

  /* ----------------------------------------------------------------- search */

  function openSearch(query, type) {
    show("view-search");
    state.type = type || "all";
    scrollTop();
    setChips();

    var root = $("#search-root");
    var q = String(query || "").trim();

    if (!q) {
      root.innerHTML =
        '<div class="state"><h2>Search the US recall lists</h2>' +
        "<p>Try a product, a brand, a firm, a hazard (\u201clisteria\u201d), or a recall number from a package.</p></div>";
      return;
    }

    $("#q").value = q;

    root.innerHTML =
      '<h1 class="page-title">\u201c' + esc(q) + "\u201d</h1>" +
      '<div class="state"><div class="spinner"></div><p>Searching food, drug and device recalls\u2026</p></div>';

    var types = state.type === "all" ? null : [state.type];

    RR.api
      .searchFda(q, types, { limit: 25 })
      .then(function (result) {
        renderBudget();
        renderSearch(q, result);
      })
      .catch(function (err) {
        root.innerHTML =
          '<h1 class="page-title">\u201c' + esc(q) + "\u201d</h1>" +
          '<div class="state"><h2>Search failed</h2><p>' + esc(err.message) + "</p>" +
          '<button class="btn btn-small" type="button" data-retry-search="' + esc(q) + '">Try again</button></div>';
      });
  }

  function renderSearch(q, result) {
    var root = $("#search-root");
    var total = result.records.length;
    var meta =
      '<p class="small muted">' +
        (total ? total + (total === 1 ? " record" : " records") + " shown" : "No records") +
        (result.cached ? " \u00b7 from cache" : "") +
        (result.failed && result.failed.length ? " \u00b7 some sources failed" : "") +
      "</p>";

    var body;
    if (!total) {
      body =
        '<div class="state"><h2>Nothing found</h2>' +
        "<p>openFDA has no enforcement record matching \u201c" + esc(q) + "\u201d. " +
        "Try a shorter phrase, the firm name, or the recall number printed on the package.</p></div>";
    } else {
      body = '<div class="recall-list">';
      result.records.forEach(function (r) { body += fdaCard(r); });
      body += "</div>";
    }

    root.innerHTML = '<h1 class="page-title">\u201c' + esc(q) + "\u201d</h1>" + meta + body;
  }

  function fdaCard(r) {
    var key = RR.classKey(r.classification);
    var date = RR.parseFdaDate(r.report_date);
    var type = RR.typeById(r.source);
    var title = r.product || "(no product description)";
    var short = title.length > 130 ? title.slice(0, 127) + "\u2026" : title;

    return (
      '<article class="recall ' + (key ? "c" + (key === "i" ? "1" : key === "ii" ? "2" : "3") : "") + '">' +
        '<div class="recall-top">' +
          "<div>" +
            '<h3><a href="#/r/' + esc(r.source) + "/" + encodeURIComponent(r.recall_number) + '">' + esc(short) + "</a></h3>" +
            '<p class="firm">' + esc(r.firm) + (type ? " \u00b7 " + esc(type.label) : "") + "</p>" +
          "</div>" +
          (key ? '<span class="badge ' + key + '">' + esc(RR.classLabel(key)) + "</span>" : "") +
        "</div>" +
        (r.reason ? "<p>" + esc(r.reason) + "</p>" : "") +
        '<div class="recall-meta">' +
          "<span>Recall <b>" + esc(r.recall_number) + "</b></span>" +
          (date ? "<span>Reported <b>" + esc(RR.formatDate(date)) + "</b></span>" : "") +
          (r.status ? "<span>" + esc(r.status) + "</span>" : "") +
        "</div>" +
      "</article>"
    );
  }

  /* ----------------------------------------------------------------- record */

  function openRecord(type, recallNumber) {
    show("view-record");
    scrollTop();
    var root = $("#record-root");
    if (!RR.typeById(type) || !recallNumber) {
      root.innerHTML = missingState("That record link is incomplete.", "#/", "Back home");
      return;
    }

    root.innerHTML = '<div class="state"><div class="spinner"></div><p>Loading record\u2026</p></div>';

    RR.api
      .fetchRecord(type, recallNumber)
      .then(function (rec) {
        renderBudget();
        root.innerHTML = recordView(rec);
      })
      .catch(function (err) {
        root.innerHTML =
          '<div class="crumb"><a href="#/">Home</a> <span aria-hidden="true">/</span> Record</div>' +
          '<div class="state"><h2>Could not load that record</h2><p>' + esc(err.message) + "</p>" +
          '<a class="btn btn-small" href="#/">Back home</a></div>';
      });
  }

  function recordView(r) {
    var key = RR.classKey(r.classification);
    var type = RR.typeById(r.source);
    var date = RR.parseFdaDate(r.report_date);
    var initiated = RR.parseFdaDate(r.initiation_date);

    var rows = [
      ["Recall number", r.recall_number],
      ["Product type", type ? type.label : r.source],
      ["Recalling firm", r.firm],
      ["Location", [r.city, r.state].filter(Boolean).join(", ")],
      ["Reason", r.reason],
      ["Product", r.product],
      ["Lot / code info", r.code_info],
      ["Quantity", r.quantity],
      ["Distribution", r.distribution],
      ["Status", r.status],
      ["Initiated", initiated ? RR.formatDate(initiated) : ""],
      ["Reported", date ? RR.formatDate(date) : ""],
      ["Voluntary / mandated", r.voluntary]
    ];

    var kv = '<dl class="kv">';
    rows.forEach(function (row) {
      if (!row[1]) return;
      kv += "<dt>" + esc(row[0]) + "</dt><dd>" + esc(row[1]) + "</dd>";
    });
    kv += "</dl>";

    return (
      '<div class="crumb"><a href="#/">Home</a> <span aria-hidden="true">/</span> Record</div>' +
      '<div class="detail-head">' +
        "<div>" +
          '<h1 class="detail-title">' + esc(r.firm || "Recall record") + "</h1>" +
          '<p class="muted small">' + esc(r.recall_number) + (date ? " \u00b7 reported " + esc(RR.formatDate(date)) : "") + "</p>" +
        "</div>" +
        (key ? '<span class="badge ' + key + '">' + esc(RR.classLabel(key)) + "</span>" : "") +
      "</div>" +
      (key ? '<p class="callout"><strong>' + esc(RR.classLabel(key)) + ":</strong> " +
        esc(RR.CLASSES[RR.classLabel(key)].blurb) + "</p>" : "") +
      kv +
      '<p class="small muted">Source: openFDA enforcement report. Recall Radar does not edit these records.</p>'
    );
  }

  /* ------------------------------------------------------------------ about */

  function renderClasses() {
    var host = $("#class-grid");
    if (!host || host.dataset.done) return;
    var html = "";
    ["Class I", "Class II", "Class III"].forEach(function (name) {
      var c = RR.CLASSES[name];
      html +=
        '<div class="class-row"><span class="badge ' + c.key + '">' + esc(name) + "</span>" +
        "<p><strong>" + esc(c.blurb) + "</strong> " + esc(c.detail) + "</p></div>";
    });
    host.innerHTML = html;
    host.dataset.done = "1";
  }

  function missingState(message, href, label) {
    return (
      '<div class="state"><h2>Nothing here</h2><p>' + esc(message) + "</p>" +
      '<a class="btn btn-small" href="' + esc(href) + '">' + esc(label) + "</a></div>"
    );
  }

  /* ------------------------------------------------------------- interactions */

  function addVehicle(data) {
    var id = RR.vehicleId(data);
    var existing = findVehicle(id);
    if (existing) {
      toast("That vehicle is already on your list.");
      location.hash = "#/v/" + encodeURIComponent(id);
      return;
    }
    var vehicle = {
      id: id,
      vin: data.vin || "",
      make: data.make || "",
      model: data.model || "",
      year: data.year || "",
      body: "",
      fuel: "",
      plant: "",
      records: [],
      count: 0,
      checkedAt: 0,
      error: ""
    };
    state.vehicles.unshift(vehicle);
    save();
    renderWatchlist();
    location.hash = "#/v/" + encodeURIComponent(id);
  }

  function addBrand(name) {
    var clean = String(name || "").replace(/\s+/g, " ").trim();
    if (!clean) return false;
    var id = RR.brandId(clean);
    if (findBrand(id)) {
      toast("That brand is already on your list.");
      location.hash = "#/b/" + encodeURIComponent(id);
      return true;
    }
    state.brands.unshift({ id: id, name: clean, records: [], total: 0, checkedAt: 0, error: "" });
    save();
    renderWatchlist();
    location.hash = "#/b/" + encodeURIComponent(id);
    return true;
  }

  function removeVehicle(id) {
    state.vehicles = state.vehicles.filter(function (v) { return v.id !== id; });
    save();
    renderWatchlist();
    if (location.hash.indexOf("#/v/") === 0) location.hash = "#/";
    toast("Vehicle removed.");
  }

  function removeBrand(id) {
    state.brands = state.brands.filter(function (b) { return b.id !== id; });
    save();
    renderWatchlist();
    if (location.hash.indexOf("#/b/") === 0) location.hash = "#/";
    toast("Stopped watching that brand.");
  }

  function setChips() {
    $$("#type-chips .chip").forEach(function (chip) {
      chip.setAttribute("aria-pressed", chip.dataset.type === state.type ? "true" : "false");
    });
  }

  function submitSearch(form) {
    var q = String($("#q").value || "").trim();
    if (!q) {
      toast("Type something to search for.");
      return;
    }
    /* A recall number on a package is an identifier, not a search phrase.
     * Try it directly across the datasets instead of making the user pick a
     * result from a one-row list. */
    if (/^[A-Za-z]-\d{3,4}-\d{4}$/.test(q)) {
      openByRecallNumber(q);
      return;
    }
    location.hash = "#/s?q=" + encodeURIComponent(q) + "&type=" + encodeURIComponent(state.type);
  }

  function openByRecallNumber(number) {
    var order = ["food", "drug", "device"];
    var types = state.type === "all"
      ? order
      : [state.type].concat(order.filter(function (t) { return t !== state.type; }));
    var i = 0;

    function tryNext() {
      if (i >= types.length) {
        toast("No recall found with number " + number + ". Try searching the product or firm.");
        return;
      }
      var type = types[i++];
      var p;
      try {
        p = RR.api.fetchRecord(type, number);
      } catch (err) {
        p = Promise.reject(err);
      }
      p.then(function () {
        location.hash = "#/r/" + type + "/" + encodeURIComponent(number);
      }).catch(function (err) {
        if (err && err.code === "budget") {
          toast(err.message);
          return;
        }
        tryNext();
      });
    }

    tryNext();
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
    $("#vehicle-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var input = $("#vin-input");
      var err = $("#vin-error");
      var vin = String(input.value || "").toUpperCase().replace(/[^A-HJ-NPR-Z0-9]/g, "");
      input.value = vin;

      if (!vin) {
        err.textContent = "Enter a VIN, or add the car by make and model.";
        err.hidden = false;
        return;
      }
      if (!RR.VIN_RE.test(vin)) {
        err.textContent =
          "That does not look like a VIN. It should be 17 characters and never contains I, O or Q.";
        err.hidden = false;
        return;
      }
      err.hidden = true;
      addVehicle({ vin: vin });
      input.value = "";
    });

    $("#vin-manual-toggle").addEventListener("click", function () {
      var manual = $("#vin-manual");
      manual.hidden = !manual.hidden;
      if (!manual.hidden) $("#manual-make").focus();
    });

    $("#manual-add").addEventListener("click", function () {
      var make = String($("#manual-make").value || "").trim();
      var model = String($("#manual-model").value || "").trim();
      var year = String($("#manual-year").value || "").trim();
      var err = $("#vin-error");
      if (!make || !model || !year) {
        err.textContent = "Make, model and year are all needed to check a car.";
        err.hidden = false;
        return;
      }
      err.hidden = true;
      addVehicle({ make: make, model: model, year: year });
    });

    $("#brand-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var input = $("#brand-input");
      var err = $("#brand-error");
      var name = String(input.value || "").trim();
      if (!name) {
        err.textContent = "Enter a brand or firm name.";
        err.hidden = false;
        return;
      }
      err.hidden = true;
      if (addBrand(name)) input.value = "";
    });

    $("#search-form").addEventListener("submit", function (e) {
      e.preventDefault();
      submitSearch();
    });

    $("#type-chips").addEventListener("click", function (e) {
      var chip = e.target.closest(".chip");
      if (!chip) return;
      state.type = chip.dataset.type;
      setChips();
      var q = String($("#q").value || "").trim();
      if (q && location.hash.indexOf("#/s") === 0) {
        location.hash = "#/s?q=" + encodeURIComponent(q) + "&type=" + encodeURIComponent(state.type);
      }
    });

    document.addEventListener("click", function (e) {
      var el = e.target.closest(
        "[data-remove-vehicle],[data-remove-brand],[data-refresh-vehicle],[data-refresh-brand],[data-retry-search]"
      );
      if (!el) return;

      if (el.dataset.removeVehicle) {
        e.preventDefault();
        removeVehicle(el.dataset.removeVehicle);
      } else if (el.dataset.removeBrand) {
        e.preventDefault();
        removeBrand(el.dataset.removeBrand);
      } else if (el.dataset.refreshVehicle) {
        e.preventDefault();
        var v = findVehicle(el.dataset.refreshVehicle);
        if (v && !v.busy) refreshVehicle(v);
      } else if (el.dataset.refreshBrand) {
        e.preventDefault();
        var b = findBrand(el.dataset.refreshBrand);
        if (b && !b.busy) refreshBrand(b);
      } else if (el.dataset.retrySearch) {
        e.preventDefault();
        openSearch(el.dataset.retrySearch, state.type);
      }
    });

    window.addEventListener("hashchange", route);

    window.addEventListener("offline", function () {
      toast("You are offline \u2014 saved results still open, new checks will fail.");
    });
  }

  function boot() {
    bind();
    setChips();
    renderBudget();
    renderWatchlist();
    renderClasses();
    route();
    registerWorker();

    if (!navigator.onLine) {
      toast("You are offline \u2014 cached results only.");
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
