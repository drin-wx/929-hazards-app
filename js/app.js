/* 929 Hazard — application controller: start-up, layout modes, routing,
   Philippine clock, bottom sheet / splitter and status indicators. */
(function () {
  "use strict";
  var H = window.H, U = H.util, esc = U.esc;
  var $ = U.$, $$ = U.$$;
  var UI = "929hz.ui.v1";
  var root = document.documentElement;
  var prefs = U.store.get(UI, {}) || {};
  var mode = "", sheet = "half", openView = null, openedInApp = false, lastFocus = null;

  /* ---------- Layout mode ---------- */
  var DESKTOP = window.matchMedia("(min-width: 900px) and (min-height: 560px) and (orientation: landscape), (min-width: 1200px) and (min-height: 560px)");
  var LANDSCAPE = window.matchMedia("(orientation: landscape) and (min-width: 560px)");

  function updateMode() {
    var next = DESKTOP.matches ? "desktop" : LANDSCAPE.matches ? "landscape" : "mobile";
    if (next !== mode) {
      mode = next; root.dataset.mode = mode;
      root.dispatchEvent(new CustomEvent("modechange"));
    }
    applyPanelSize();
  }

  /* ---------- Panel: splitter on desktop, bottom sheet on phones ---------- */
  function stageSize() { var s = $("#stage"); return { w: s.clientWidth, h: s.clientHeight }; }
  function sheetHeight(state) {
    var h = stageSize().h;
    var peek = 98;
    if (state === "peek") return peek;
    if (state === "full") return Math.max(peek, h - 8);
    return Math.max(peek, Math.round(h * (h < 560 ? 0.58 : 0.5)));
  }
  function setInset() {
    var engine = H.map && H.map.engine;
    if (!engine) return;
    /* Keep the boundary clear of whatever floats over the map. */
    var banner = $("#alertBanner").hidden ? 0 : $("#alertBanner").offsetHeight + 6;
    var inset = { top: banner, right: 0, bottom: 0, left: 0 };
    if (mode === "mobile") {
      inset.top = 52 + banner;
      inset.bottom = Math.min(sheetHeight(sheet), sheetHeight("half"));
    } else if (mode === "landscape") {
      inset.top = 50;
      inset.bottom = banner;
      inset.right = 48 + (sheet === "peek" ? 34 : $("#panel").offsetWidth);
    }
    engine.inset = inset;
  }
  function applyPanelSize() {
    var stage = $("#stage"), panel = $("#panel");
    if (!stage.clientHeight) return;
    stage.dataset.sheet = sheet;
    if (mode === "desktop") {
      var h = stage.clientHeight;
      var wanted = prefs.panelRatio ? Math.round(h * prefs.panelRatio) : Math.round(h * 0.38);
      var px = Math.max(180, Math.min(wanted, h - 220));
      stage.style.setProperty("--panel-h", px + "px");
      stage.style.removeProperty("--sheet-h");
      $("#splitter").setAttribute("aria-valuenow", String(Math.round((px / h) * 100)));
    } else if (mode === "mobile") {
      stage.style.setProperty("--sheet-h", sheetHeight(sheet) + "px");
    } else {
      stage.style.removeProperty("--sheet-h");
    }
    panel.setAttribute("data-sheet", sheet);
    setInset();
  }
  function setSheet(state) { sheet = state; applyPanelSize(); }

  function initSheet() {
    var panel = $("#panel"), stage = $("#stage"), drag = null, moved = false;
    function start(e) {
      if (mode !== "mobile" || (e.pointerType === "mouse" && e.button !== 0)) return;
      if (e.target.closest("#panelRefresh")) return;
      drag = { y: e.clientY, h: panel.offsetHeight, id: e.pointerId }; moved = false;
    }
    function move(e) {
      if (!drag || e.pointerId !== drag.id) return;
      var dy = drag.y - e.clientY;
      if (!moved && Math.abs(dy) < 6) return;
      moved = true; stage.classList.add("is-sizing");
      stage.style.setProperty("--sheet-h", Math.max(98, Math.min(drag.h + dy, sheetHeight("full"))) + "px");
    }
    function end(e) {
      if (!drag || e.pointerId !== drag.id) return;
      var dy = drag.y - e.clientY, h = drag.h + dy;
      drag = null; stage.classList.remove("is-sizing");
      if (!moved) return;
      var order = ["peek", "half", "full"];
      var best = order.reduce(function (a, b) { return Math.abs(sheetHeight(b) - h) < Math.abs(sheetHeight(a) - h) ? b : a; });
      /* A deliberate flick always moves at least one step. */
      if (best === sheet && Math.abs(dy) > 50) best = order[Math.max(0, Math.min(2, order.indexOf(sheet) + (dy > 0 ? 1 : -1)))];
      setSheet(best);
    }
    [$("#sheetHandle"), $("#panelHead")].forEach(function (n) { n.addEventListener("pointerdown", start); });
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    $("#sheetHandle").addEventListener("click", function () {
      if (moved) { moved = false; return; }
      if (mode === "landscape") return setSheet(sheet === "peek" ? "half" : "peek");
      setSheet(sheet === "peek" ? "half" : sheet === "half" ? "full" : "peek");
    });
    $("#panelSearch").addEventListener("focus", function () { if (mode === "mobile") setSheet("full"); });
  }

  function initSplitter() {
    var split = $("#splitter"), stage = $("#stage"), dragging = false;
    function setFromY(y) {
      var r = stage.getBoundingClientRect();
      prefs.panelRatio = Math.max(0.15, Math.min(0.75, (r.bottom - y) / r.height));
      applyPanelSize();
    }
    split.addEventListener("pointerdown", function (e) {
      dragging = true; stage.classList.add("is-sizing"); split.setPointerCapture(e.pointerId); e.preventDefault();
    });
    split.addEventListener("pointermove", function (e) { if (dragging) setFromY(e.clientY); });
    function done() { if (!dragging) return; dragging = false; stage.classList.remove("is-sizing"); U.store.set(UI, prefs); }
    split.addEventListener("pointerup", done);
    split.addEventListener("pointercancel", done);
    split.addEventListener("dblclick", function () { delete prefs.panelRatio; U.store.set(UI, prefs); applyPanelSize(); });
    split.addEventListener("keydown", function (e) {
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      e.preventDefault();
      var current = $("#panel").offsetHeight / stage.clientHeight;
      prefs.panelRatio = Math.max(0.15, Math.min(0.75, current + (e.key === "ArrowUp" ? 0.05 : -0.05)));
      U.store.set(UI, prefs); applyPanelSize();
    });
  }

  /* ---------- Routing ---------- */
  var VIEWS = ["layers", "settings", "account"];
  function parse() {
    var parts = location.hash.replace(/^#\/?/, "").split("/");
    if (VIEWS.indexOf(parts[0]) !== -1) return { view: parts[0] };
    if (parts[0] === "layer" && H.layers.get(parts[1])) {
      var item = null;
      try { item = parts[2] ? decodeURIComponent(parts.slice(2).join("/")) : null; } catch (e) { item = null; }
      return { layer: parts[1], item: item };
    }
    return {};
  }
  function replaceHash(hash) { history.replaceState(null, "", location.pathname + location.search + hash); }

  function showView(name) {
    if (openView === name) return;
    if (!openView && name) lastFocus = document.activeElement;
    openView = name;
    VIEWS.forEach(function (v) { $("#view-" + v).hidden = v !== name; });
    $("#scrim").hidden = !name;
    $("#app").inert = !!name;
    root.classList.toggle("has-view", !!name);
    if (name) {
      H.notify.close();
      if (name === "settings") H.settings.render();
      $("#view-" + name + " [data-close]").focus({ preventScroll: true });
    } else if (lastFocus && document.contains(lastFocus)) {
      try { lastFocus.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    }
    updateTabs();
  }
  function closeView() {
    if (!openView) return;
    if (openedInApp) { openedInApp = false; history.back(); }
    else { replaceHash("#/layer/" + H.layers.active()); route(); }
  }

  var pendingItem = null;
  function trySelect() {
    if (!pendingItem) return;
    var set = H.data.get(pendingItem.layer);
    if (!set || !set.lastSuccess) return;
    var p = pendingItem; pendingItem = null;
    var cur = H.layers.selected();
    if (H.data.find(p.layer, p.item) && !(cur && cur.layer === p.layer && cur.id === p.item)) H.layers.select(p.layer, p.item, { from: "route" });
  }
  function route() {
    var r = parse();
    if (r.view) { showView(r.view); return; }
    showView(null);
    openedInApp = false;
    if (!r.layer) return;
    if (r.layer !== H.layers.active()) H.layers.activate(r.layer);
    if (r.item) { pendingItem = r; trySelect(); }
    else if (H.layers.selected()) H.layers.clearSelection({ silent: true });
  }
  function go(hash) {
    var opening = /^#\/(layers|settings|account)/.test(hash);
    if (opening && !openView) openedInApp = true;
    if (location.hash === hash) route();
    else if (opening && openView) { replaceHash(hash); route(); }
    else location.hash = hash;
  }
  /* Opening a layer from the navigation. */
  function navigate(id) {
    var same = id === H.layers.active();
    if (openView) { replaceHash("#/layer/" + id); route(); }
    else { replaceHash("#/layer/" + id); }
    if (!same) H.layers.activate(id);
    else if (H.layers.selected()) H.layers.clearSelection();
    if (mode === "mobile") setSheet(id === "alerts" || same ? "half" : "peek");
    else if (mode === "landscape") setSheet("half");
  }

  /* ---------- Header, chips and status ---------- */
  function buildChips() {
    $("#chipsbar").innerHTML = H.layers.list.map(function (l) {
      return '<button type="button" data-chip="' + l.id + '">' + U.icon(l.icon) + "<span>" + esc(l.short) + "</span></button>";
    }).join("");
    $("#chipsbar").addEventListener("click", function (e) {
      var b = e.target.closest("[data-chip]"); if (b) navigate(b.dataset.chip);
    });
  }
  function updateActive() {
    var id = H.layers.active(), l = H.layers.get(id);
    $("#topLayer").textContent = l.name;
    $$("[data-chip]").forEach(function (b) {
      var on = b.dataset.chip === id;
      b.classList.toggle("is-on", on); b.setAttribute("aria-pressed", String(on));
      if (on && b.parentNode.scrollWidth > b.parentNode.clientWidth) {
        b.parentNode.scrollTo({ left: b.offsetLeft - (b.parentNode.clientWidth - b.offsetWidth) / 2, behavior: "smooth" });
      }
    });
    updateTabs();
  }
  function updateTabs() {
    var current = openView || (H.layers.active() === "alerts" ? "alerts" : "map");
    $$(".tabbar [data-tab]").forEach(function (n) {
      var on = n.dataset.tab === current;
      n.classList.toggle("is-on", on);
      if (on) n.setAttribute("aria-current", "page"); else n.removeAttribute("aria-current");
    });
    $$("[data-route-link]").forEach(function (n) { n.classList.toggle("is-on", n.dataset.routeLink === openView); });
  }
  function updateConnection() {
    var box = $("#conn"), keys = H.data.keys(), latest = 0, failed = [], loading = false;
    keys.forEach(function (k) {
      var s = H.data.get(k);
      if (s.error) failed.push(H.layers.get(k).short);
      if (s.loading && !s.lastSuccess) loading = true;
      if (s.lastSuccess) latest = Math.max(latest, s.lastSuccess.getTime());
    });
    var offline = navigator.onLine === false;
    var state = offline ? "offline" : failed.length ? "error" : loading || !latest ? "loading" : "ok";
    box.dataset.state = state;
    $("#connText").textContent = offline ? "Offline" : failed.length ? "Data issue" : state === "loading" ? "Loading" : "Online";
    $("#connTime").textContent = latest ? "Data checked " + U.time.clock(new Date(latest)) : "";
    box.title = failed.length ? "Problem loading: " + failed.join(", ") : $("#connTime").textContent;
    $("#offlineNotice").hidden = !offline;
  }
  function updateAlerts() {
    var banner = $("#alertBanner"), badge = $("#alertBadge");
    var active = H.data.items("alerts").filter(H.layers.isActiveAlert);
    badge.hidden = !active.length; badge.textContent = active.length;
    var was = banner.hidden;
    banner.hidden = !active.length;
    if (!active.length) { if (!was) reframe(); return; }
    var a = active[0];
    banner.dataset.id = a.id;
    banner.innerHTML = '<i aria-hidden="true"></i><span><b>' + active.length + " active alert" + (active.length > 1 ? "s" : "") +
      (a.simulated ? " · TEST" : H.data.isDemo("alerts") ? " · SAMPLE" : "") + "</b><small>" +
      esc([a.code, a.alarmLevel, a.title].filter(Boolean).join(" · ")) + "</small></span>";
    if (was) reframe();
  }
  /* The overlays changed size: update the map padding and re-centre an untouched view. */
  function reframe() {
    setInset();
    var engine = H.map.engine;
    if (engine && engine.lastFit) engine.fitBounds(engine.lastFit.bounds, Object.assign({}, engine.lastFit.opts, { animate: false }));
  }

  /* ---------- Philippine Standard Time ---------- */
  var offset = 0;
  function now() { return new Date(Date.now() + offset); }
  function tick() {
    var d = now();
    var time = U.time.clock(d), long = U.time.dateLong(d);
    $$("[data-clock-time]").forEach(function (n) { n.textContent = time; });
    $$("[data-clock-date]").forEach(function (n) { n.textContent = long; });
    $$("[data-clock-short]").forEach(function (n) { n.textContent = U.time.short(d); });
    $$("[data-clock-date-short]").forEach(function (n) { n.textContent = U.time.dateShort(d); });
    clearTimeout(tick.timer);
    tick.timer = setTimeout(tick, 1000 - (d.getTime() % 1000) + 5);
  }
  /* Corrects a wrong device clock using the web server's Date header. */
  function setOffset(value, source) {
    offset = value;
    $$("[data-clock-sync]").forEach(function (n) { n.textContent = "Asia/Manila · " + source; });
    tick();
  }
  function syncClock() {
    var t0 = Date.now();
    fetch("data/config.json?clock=" + t0, { method: "HEAD", cache: "no-store" }).then(function (res) {
      var t1 = Date.now(), server = Date.parse(res.headers.get("date") || "");
      if (!server || t1 - t0 > 5000) return;
      /* A cached reply (Age header) cannot be trusted as a clock: some hosts send the
         current Date together with the cache age. Use the device clock then. */
      if (Number(res.headers.get("age")) > 0) { setOffset(0, "device time"); return; }
      var diff = server + 500 - (t0 + t1) / 2;
      if (Math.abs(diff) > 2500) setOffset(diff, "corrected to server time");
      else setOffset(0, "matches server time");
    }).catch(function () { /* keep the device clock */ });
  }

  /* ---------- Start ---------- */
  function fatal(message) {
    $("#splash").classList.add("is-error");
    $("#splashMsg").textContent = message;
  }

  function start(config) {
    H.settings.init(config);
    root.classList.toggle("no-anim", !H.settings.get().map.animations);
    updateMode();
    H.map.init(config);
    setInset();
    H.layers.init();
    H.notify.init(config);

    var initial = parse();
    buildChips();
    if (initial.layer) H.layers.activate(initial.layer); else H.layers.activate(H.layers.active());
    if (initial.item) pendingItem = initial;
    sheet = H.layers.active() === "alerts" ? "half" : "peek";
    if (mode === "landscape") sheet = "half";

    H.layers.on("navigate", navigate);
    H.layers.on("activate", function (e) {
      updateActive();
      if (!openView && !pendingItem) replaceHash("#/layer/" + e.id);
    });
    H.layers.on("select", function (e) {
      if (openView) showView(null);
      if (mode === "mobile" && sheet !== "full") setSheet("half");
      else if (mode === "mobile" && e.from === "list") setSheet("half");
      else if (mode === "landscape") setSheet("half");
      replaceHash("#/layer/" + e.layer + "/" + encodeURIComponent(e.id));
    });
    H.layers.on("deselect", function (layer) { replaceHash("#/layer/" + layer); });
    H.layers.on("locate", function () { if (mode === "mobile") setSheet("peek"); });

    H.data.on("change", function (ev) { if (ev.key === "alerts") updateAlerts(); setTimeout(trySelect, 0); updateConnection(); });
    H.data.on("status", updateConnection);
    window.addEventListener("online", updateConnection);
    window.addEventListener("offline", updateConnection);

    H.settings.on("change", function (ev) {
      if (ev.section === "map") root.classList.toggle("no-anim", !H.settings.get().map.animations);
    });

    initSheet();
    initSplitter();
    applyPanelSize();
    updateActive();

    window.addEventListener("hashchange", route);
    document.addEventListener("click", function (e) {
      /* In-app links are routed here so they work under a <base> element too. */
      var link = e.target.closest('a[href^="#/"]');
      if (link) {
        e.preventDefault();
        var href = link.getAttribute("href");
        if (link.dataset.tab === "alerts") navigate("alerts");
        else if (link.dataset.tab && openView === link.dataset.tab) closeView();
        else go(href);
        return;
      }
      if (e.target.closest("[data-close]")) closeView();
      if (e.target.closest("[data-notif-toggle]")) H.notify.toggle();
      else if (!e.target.closest("#notifCenter") && !e.target.closest(".toast") && !$("#notifCenter").hidden) H.notify.close();
    });
    $("#notifClose").addEventListener("click", H.notify.close);
    $("#scrim").addEventListener("click", closeView);
    document.addEventListener("keydown", function (e) {
      if (e.key !== "Escape") return;
      if (!$("#notifCenter").hidden) H.notify.close();
      else if (openView) closeView();
      else if (H.layers.selected()) H.layers.clearSelection();
    });
    $("#tabMap").addEventListener("click", function () {
      if (openView) { replaceHash("#/layer/" + H.layers.active()); route(); }
      /* "Map" leaves the alert list for the map; the last map layer stays selected. */
      if (H.layers.active() === "alerts") navigate(prefs.lastGeo || "stations");
      if (H.layers.selected()) H.layers.clearSelection();
      setSheet("peek");
      H.map.fitArea(true);
    });
    H.layers.on("activate", function (e) {
      if (H.layers.get(e.id).geo) { prefs.lastGeo = e.id; U.store.set(UI, prefs); }
    });
    $("#alertBanner").addEventListener("click", function () {
      go("#/layer/alerts/" + encodeURIComponent(this.dataset.id));
    });
    $("#styleCycle").addEventListener("click", function () {
      var ids = Object.keys(config.map.styles);
      var next = ids[(ids.indexOf(H.settings.get().map.style) + 1) % ids.length];
      H.settings.set("map.style", next);
      H.notify.toast({ title: config.map.styles[next].label, body: "Map style changed.", category: "info" });
    });
    $("#refreshAll").addEventListener("click", function () {
      var b = this; b.classList.add("is-spinning");
      H.data.refreshAll().then(function () { b.classList.remove("is-spinning"); });
    });

    var queued = 0;
    function relayout() { cancelAnimationFrame(queued); queued = requestAnimationFrame(updateMode); }
    window.addEventListener("resize", relayout);
    window.addEventListener("orientationchange", relayout);
    if (DESKTOP.addEventListener) { DESKTOP.addEventListener("change", relayout); LANDSCAPE.addEventListener("change", relayout); }

    H.map.on("boundary", function (b) {
      var cities = {};
      b.features.forEach(function (f) { if (f.props.ADM3_EN) cities[f.props.ADM3_EN] = 1; });
      var n = Object.keys(cities).length;
      if (n) $("#areaSummary").textContent = n + " cities · " + b.features.length + " barangays";
    });

    tick(); syncClock(); setInterval(syncClock, 30 * 60000);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) tick(); });

    H.account.init(config);
    H.data.init(config).then(trySelect);
    route();
    updateConnection();
    setTimeout(function () { $("#splash").classList.add("is-done"); }, 250);
  }

  if (location.protocol === "file:") {
    fatal("This app must be opened through a web server, not as a local file. In the project folder run:  python -m http.server 8080  then visit http://localhost:8080");
    return;
  }
  H.data.fetchJson("data/config.json").then(function (res) {
    try { start(res.json); }
    catch (e) { console.error(e); fatal("929 Hazard could not start: " + e.message); }
  }).catch(function (e) {
    fatal("Could not load data/config.json — " + e.message + ". Check your connection and reload.");
  });
})();
