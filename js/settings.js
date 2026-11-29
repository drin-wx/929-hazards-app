/* 929 Hazard — preferences (saved on this device) and the Settings view. */
(function () {
  "use strict";
  var H = window.H, U = H.util, esc = U.esc;
  var KEY = "929hz.settings.v1";
  var bus = U.emitter();

  var DEFAULTS = {
    v: 2,
    map: { style: "dark", zoomButtons: true, scaleBar: true, boundary: true, barangayLines: true, labels: true, dimOutside: true, lockToArea: true, animations: true },
    /* Every section is monitored. Earthquakes: any magnitude, any distance (adjustable). */
    alerts: { fire: true, earthquake: true, hazard: true, stations: true, barangays: true, evacuation: true, hydrants: true, quakeMinMag: 0, quakeMaxKm: 0 },
    notify: { enabled: true, browser: false, sound: true, volume: 80, repeatFire: false, sounds: { fire: "alert", earthquake: "error", hazard: "incoming", station: "new_conversation", barangay: "new_conversation", evacuation: "new_conversation", hydrant: "new_conversation" } },
    refresh: {}
  };

  function merge(base, extra) {
    var out = Array.isArray(base) ? base.slice() : {};
    Object.keys(base).forEach(function (k) {
      var b = base[k], e = extra ? extra[k] : undefined;
      if (b && typeof b === "object") out[k] = merge(b, e && typeof e === "object" ? e : {});
      else out[k] = typeof e === typeof b ? e : b;
    });
    return out;
  }
  /* Carries preferences saved by the earlier version over to the per-section settings. */
  function migrate(saved) {
    if (saved.v === 2 || !Object.keys(saved).length) return saved;
    var a = saved.alerts || (saved.alerts = {}), sounds = (saved.notify || {}).sounds;
    if (a.other === false) a.stations = a.evacuation = a.hydrants = false;
    delete a.quakeMinMag; delete a.quakeMaxKm;
    if (sounds && sounds.other) ["station", "barangay", "evacuation", "hydrant"].forEach(function (k) { if (!sounds[k]) sounds[k] = sounds.other; });
    saved.v = 2;
    return saved;
  }
  function loadSaved() {
    var saved = migrate(U.store.get(KEY, {}) || {});
    var s = merge(DEFAULTS, saved);
    s.refresh = {};
    Object.keys(saved.refresh || {}).forEach(function (k) { if (typeof saved.refresh[k] === "number") s.refresh[k] = saved.refresh[k]; });
    return s;
  }
  var current = loadSaved();

  function set(path, value) {
    var previous = JSON.parse(JSON.stringify(current));
    var parts = path.split("."), node = current;
    for (var i = 0; i < parts.length - 1; i++) node = node[parts[i]];
    node[parts[parts.length - 1]] = value;
    var saved = U.store.set(KEY, current);
    bus.emit("change", { section: parts[0], path: path, value: value, previous: previous });
    var note = document.getElementById("settingsSaved");
    if (note) {
      note.textContent = saved ? "Saved on this device" : "This browser is blocking storage — settings last until you close the page";
      note.classList.add("is-on"); clearTimeout(note.t); note.t = setTimeout(function () { note.classList.remove("is-on"); }, 2200);
    }
  }
  function get(path) { return path.split(".").reduce(function (n, k) { return n ? n[k] : undefined; }, current); }

  /* ---------- View ---------- */
  var config;
  function toggle(path, label, help) {
    return '<label class="row"><span class="row__text"><b>' + esc(label) + "</b>" + (help ? "<small>" + esc(help) + "</small>" : "") +
      '</span><span class="switch"><input type="checkbox" data-set="' + path + '"' + (get(path) ? " checked" : "") + "><span></span></span></label>";
  }
  function select(path, label, options, help, extra) {
    var v = get(path);
    return '<div class="row"><label class="row__text" for="s-' + path + '"><b>' + esc(label) + "</b>" + (help ? "<small>" + esc(help) + "</small>" : "") + '</label><span class="row__control">' +
      '<select id="s-' + path + '" data-set="' + path + '">' + options.map(function (o) {
        return '<option value="' + esc(o[0]) + '"' + (String(v) === String(o[0]) ? " selected" : "") + ">" + esc(o[1]) + "</option>";
      }).join("") + "</select>" + (extra || "") + "</span></div>";
  }
  function soundRow(cat, label) {
    return select("notify.sounds." + cat, label, config.sounds.map(function (s) { return [s.id, s.label]; }), "",
      '<button type="button" class="icon-btn" data-preview="' + cat + '" aria-label="Preview ' + esc(label) + '">' + U.icon("play") + "</button>");
  }
  function refreshRow(key, label) {
    var def = config.datasets[key].refreshSeconds;
    var v = current.refresh[key] === undefined ? def : current.refresh[key];
    var opts = [15, 30, 60, 120, 300, 600, 900, 0];
    if (opts.indexOf(def) === -1) opts.push(def);
    if (opts.indexOf(v) === -1) opts.push(v);
    opts.sort(function (a, b) { return (a || 1e9) - (b || 1e9); });
    return '<div class="row"><label class="row__text" for="r-' + key + '"><b>' + esc(label) + '</b></label><span class="row__control"><select id="r-' + key + '" data-refresh="' + key + '">' +
      opts.map(function (o) {
        var text = !o ? "Manual only" : o < 60 ? o + " seconds" : o / 60 + (o === 60 ? " minute" : " minutes");
        return '<option value="' + o + '"' + (o === v ? " selected" : "") + ">" + text + (o === def ? " (default)" : "") + "</option>";
      }).join("") + "</select></span></div>";
  }
  function browserState() {
    if (!("Notification" in window)) return "This browser does not support system notifications.";
    if (Notification.permission === "denied") return "Blocked in your browser's site settings.";
    return "Shown by your device while 929 Hazard is open in the browser.";
  }

  function render() {
    var body = document.getElementById("settingsBody");
    if (!body || !config) return;
    var styles = Object.keys(config.map.styles);
    body.innerHTML =
      '<section class="group"><h3>Map settings</h3>' +
      '<div class="styles" role="radiogroup" aria-label="Map style">' + styles.map(function (id) {
        return '<label class="style style--' + esc(id) + '"><input type="radio" name="mapstyle" value="' + esc(id) + '" data-style' + (current.map.style === id ? " checked" : "") + "><span class='style__preview' aria-hidden='true'></span><span>" + esc(config.map.styles[id].label) + (id === "dark" ? " (default)" : "") + "</span></label>";
      }).join("") + "</div>" +
      '<div class="row"><span class="row__text"><b>Zoom controls</b><small>Zoom the map or show the whole monitoring area</small></span><span class="row__control">' +
      '<button type="button" class="icon-btn" data-zoom="-1" aria-label="Zoom out">' + U.icon("minus") + '</button><button type="button" class="icon-btn" data-zoom="1" aria-label="Zoom in">' + U.icon("plus") + '</button><button type="button" class="btn btn--ghost" data-zoom="fit">View boundary</button></span></div>' +
      toggle("map.zoomButtons", "Show zoom buttons on the map") +
      toggle("map.scaleBar", "Show scale bar") +
      toggle("map.boundary", "Show monitoring boundary") +
      toggle("map.barangayLines", "Show barangay lines") +
      toggle("map.labels", "Show city and barangay names") +
      toggle("map.dimOutside", "Dim areas outside the boundary") +
      toggle("map.lockToArea", "Keep the map focused on the area", "Limits how far you can pan away. Relaxed on the Earthquake layer.") +
      toggle("map.animations", "Animate map movement and panels") +
      "</section>" +

      '<section class="group"><h3>Alert settings</h3><p class="group__lead">Choose which events create a notification.</p>' +
      toggle("alerts.fire", "Latest fire alerts", "New, updated and removed records") +
      toggle("alerts.earthquake", "Earthquakes") +
      select("alerts.quakeMinMag", "Minimum magnitude", [[0, "Any"], [2, "2.0 and above"], [3, "3.0 and above"], [4, "4.0 and above"], [5, "5.0 and above"], [6, "6.0 and above"]]) +
      select("alerts.quakeMaxKm", "Maximum distance from the area", [[100, "100 km"], [200, "200 km"], [300, "300 km"], [500, "500 km"], [0, "Anywhere"]]) +
      toggle("alerts.hazard", "Fire hazard map", "New, updated and removed records") +
      toggle("alerts.stations", "Fire station map", "New, updated and removed records") +
      toggle("alerts.barangays", "City and Barangay Info", "New, updated and removed records, including contacts") +
      toggle("alerts.evacuation", "Evacuation center map", "New, updated and removed records") +
      toggle("alerts.hydrants", "Fire hydrant map", "New, updated and removed records") +
      "</section>" +

      '<section class="group"><h3>Notification settings</h3>' +
      toggle("notify.enabled", "Enable notifications", "In-app banners and the notification list") +
      toggle("notify.browser", "System notifications", browserState()) +
      toggle("notify.sound", "Sound alerts") +
      '<div class="row"><label class="row__text" for="volume"><b>Volume</b></label><span class="row__control"><input id="volume" type="range" min="0" max="100" step="5" value="' + current.notify.volume + '" data-set="notify.volume"><output id="volumeOut">' + current.notify.volume + "%</output></span></div>" +
      toggle("notify.repeatFire", "Play fire alert sound three times") +
      soundRow("fire", "Fire alert sound") + soundRow("earthquake", "Earthquake sound") + soundRow("hazard", "Fire hazard sound") + soundRow("station", "Fire station sound") +
      soundRow("barangay", "City and barangay sound") + soundRow("evacuation", "Evacuation center sound") + soundRow("hydrant", "Fire hydrant sound") +
      '<div class="actions"><button type="button" class="btn" data-test>Send test notification</button></div>' +
      '<p class="note">Notifications work only while this page is open. Background push alerts need a server.</p>' +
      "</section>" +

      '<section class="group"><h3>Automatic refresh</h3>' +
      H.layers.list.map(function (l) { return refreshRow(l.id, l.name); }).join("") +
      '<div class="actions"><button type="button" class="btn btn--ghost" data-refresh-all>Refresh all now</button></div></section>' +

      '<section class="group"><h3>About</h3><p class="note">929 Hazard · ' + esc(config.organization) + '. Settings are stored only in this browser.</p><div class="actions">' +
      '<a class="btn btn--ghost" href="' + esc(config.mainSiteUrl) + '">' + U.icon("external") + 'Main website</a><button type="button" class="btn btn--ghost" data-reset>Reset all settings</button></div></section>';
  }

  function init(cfg) {
    config = cfg;
    var body = document.getElementById("settingsBody");
    render();
    body.addEventListener("input", function (e) {
      if (e.target.id === "volume") document.getElementById("volumeOut").textContent = e.target.value + "%";
    });
    body.addEventListener("change", function (e) {
      var t = e.target;
      if (t.hasAttribute("data-style")) return set("map.style", t.value);
      if (t.dataset.refresh) { set("refresh." + t.dataset.refresh, Number(t.value)); return; }
      var path = t.dataset.set; if (!path) return;
      var value = t.type === "checkbox" ? t.checked : typeof get(path) === "number" ? Number(t.value) : t.value;
      if (path === "notify.browser" && value) {
        H.notify.requestPermission().then(function (ok) {
          set(path, ok); render();
          if (!ok) H.notify.toast({ title: "System notifications unavailable", body: browserState(), category: "info" });
        });
        return;
      }
      set(path, value);
      if (path.indexOf("notify.sounds.") === 0) H.notify.preview(value);
      if (path === "notify.volume") H.notify.preview(current.notify.sounds.fire);
    });
    body.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      if (b.dataset.preview) H.notify.preview(current.notify.sounds[b.dataset.preview]);
      else if (b.dataset.zoom) {
        if (b.dataset.zoom === "fit") { location.hash = "#/layer/" + H.layers.active(); setTimeout(function () { H.map.fitArea(true); }, 80); }
        else H.map.engine.zoomBy(Number(b.dataset.zoom));
      }
      else if (b.hasAttribute("data-test")) H.notify.test();
      else if (b.hasAttribute("data-refresh-all")) H.data.refreshAll().then(function () { H.notify.toast({ title: "Data checked", body: "All sources were requested again.", category: "info" }); });
      else if (b.hasAttribute("data-reset")) {
        var previous = current;
        U.store.remove(KEY); current = loadSaved(); render();
        ["map", "alerts", "notify", "refresh"].forEach(function (s) { bus.emit("change", { section: s, previous: previous }); });
      }
    });
    bus.on("change", function (ev) { if (ev.section === "refresh") H.data.reschedule(); });
    window.addEventListener("storage", function (e) {
      if (e.key !== KEY) return;
      var previous = current; current = loadSaved(); render();
      ["map", "alerts", "notify", "refresh"].forEach(function (s) { bus.emit("change", { section: s, previous: previous }); });
    });
  }

  H.settings = { init: init, render: render, on: bus.on, set: set, get: function () { return current; } };
})();
