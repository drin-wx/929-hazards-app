/* 929 Hazard — alert rules, sounds, toasts, notification list and system notifications. */
(function () {
  "use strict";
  var H = window.H, U = H.util, esc = U.esc;
  var HISTORY = "929hz.notifications.v1";
  var SEEN = "929hz.seen.v1";
  var config, history = [], audio = {}, swReg = null, unlocked = false, seen = {};
  var RANK = { fire: 7, earthquake: 6, hazard: 5, evacuation: 4, station: 3, hydrant: 2, barangay: 1 };
  var LAYER_ICON = { fire: "flame", earthquake: "quake", hazard: "hazard", evacuation: "shelter", station: "station", hydrant: "hydrant", barangay: "barangay", info: "info" };
  /* Every dashboard section: [alert setting, notification category and sound] */
  var SECTIONS = {
    alerts: ["fire", "fire"], earthquakes: ["earthquake", "earthquake"], hazards: ["hazard", "hazard"], stations: ["stations", "station"],
    barangays: ["barangays", "barangay"], evacuation: ["evacuation", "evacuation"], hydrants: ["hydrants", "hydrant"]
  };
  var FIELD = { alarmLevel: "alarm level", level: "classification", lat: "location", lng: "location", lastInspected: "inspection date", polygons: "area outline", bounds: "area outline", units: "units", contacts: "contacts", updated: "date updated" };

  /* ---------- Sound ---------- */
  function player(id) {
    var def = config.sounds.find(function (s) { return s.id === id; }) || config.sounds[0];
    if (!audio[def.id]) { audio[def.id] = new Audio(def.file); audio[def.id].preload = "auto"; }
    return audio[def.id];
  }
  function showSoundHint(on) { document.getElementById("soundHint").hidden = !on; }
  function play(id, times) {
    var a = player(id), left = (times || 1) - 1;
    a.pause();
    try { a.currentTime = 0; } catch (e) { /* not ready yet */ }
    a.volume = Math.max(0, Math.min(1, H.settings.get().notify.volume / 100));
    a.onended = function () { if (left-- > 0) { a.currentTime = 0; a.play().catch(function () {}); } };
    var p = a.play();
    if (p && p.then) {
      p.then(function () { unlocked = true; showSoundHint(false); }).catch(function (e) {
        if (e && e.name === "NotAllowedError") showSoundHint(true);
        else if (e && e.name !== "AbortError") toast({ title: "Sound could not play", body: "The audio file may be missing or unsupported.", category: "info" });
      });
    }
  }
  /* Browsers only allow audio after a user gesture: prime every sound silently on the first tap. */
  function unlock() {
    if (unlocked || !config) return;
    unlocked = true; showSoundHint(false);
    var s = H.settings.get().notify.sounds;
    Object.keys(s).forEach(function (k) {
      var a = player(s[k]);
      if (!a.paused) return;
      a.muted = true;
      var p = a.play();
      if (p && p.then) p.then(function () { a.pause(); a.currentTime = 0; a.muted = false; }).catch(function () { a.muted = false; unlocked = false; });
    });
  }

  /* ---------- Toasts and history ---------- */
  function toast(n) {
    var host = document.getElementById("toasts");
    var el = document.createElement("div");
    el.className = "toast toast--" + n.category;
    el.setAttribute("role", n.category === "fire" ? "alert" : "status");
    el.innerHTML = '<span class="toast__icon">' + U.icon(LAYER_ICON[n.category] || "info") + '</span><button type="button" class="toast__body"><b>' + esc(n.title) + "</b><span>" + esc(n.body) + '</span></button><button type="button" class="toast__close" aria-label="Dismiss">' + U.icon("close") + "</button>";
    function dismiss() { el.classList.add("is-out"); setTimeout(function () { el.remove(); }, 220); }
    el.querySelector(".toast__close").addEventListener("click", dismiss);
    el.querySelector(".toast__body").addEventListener("click", function () { open(n); dismiss(); });
    host.prepend(el);
    while (host.children.length > 3) host.lastChild.remove();
    setTimeout(dismiss, n.category === "fire" ? 15000 : 7000);
  }
  function open(n) {
    if (!n.layer) return;
    location.hash = "#/layer/" + n.layer + (n.itemId ? "/" + encodeURIComponent(n.itemId) : "");
  }
  function system(n) {
    if (!H.settings.get().notify.browser || !("Notification" in window) || Notification.permission !== "granted") return;
    var opts = { body: n.body, icon: "assets/logo/logo-192.png", badge: "assets/logo/logo-192.png", tag: "929-" + n.category + "-" + (n.itemId || n.at), data: { hash: n.layer ? "#/layer/" + n.layer : "" } };
    if (swReg && swReg.showNotification) { swReg.showNotification(n.title, opts).catch(function () {}); return; }
    try { var x = new Notification(n.title, opts); x.onclick = function () { window.focus(); open(n); x.close(); }; }
    catch (e) { /* Mobile browsers require the service worker path. */ }
  }
  function renderHistory() {
    var list = document.getElementById("notifList");
    list.innerHTML = history.length ? history.map(function (n, i) {
      return '<li><button type="button" class="notif notif--' + esc(n.category) + (n.read ? "" : " is-unread") + '" data-n="' + i + '"><span class="toast__icon">' + U.icon(LAYER_ICON[n.category] || "info") +
        '</span><span><b>' + esc(n.title) + "</b><span>" + esc(n.body) + "</span><small>" + esc(U.dateTime(new Date(n.at))) + "</small></span></button></li>";
    }).join("") : '<li class="empty"><p>No notifications yet. New alerts will appear here while the app is open.</p></li>';
    var unread = history.filter(function (n) { return !n.read; }).length;
    U.$$("[data-notif-count]").forEach(function (b) { b.textContent = unread > 9 ? "9+" : unread; b.hidden = !unread; });
    U.$$("[data-notif-toggle]").forEach(function (b) { b.setAttribute("aria-label", "Notifications" + (unread ? ", " + unread + " unread" : "")); });
  }
  function dispatch(items) {
    if (!items.length) return;
    var prefs = H.settings.get().notify;
    if (!prefs.enabled) return;
    items.sort(function (a, b) { return RANK[b.category] - RANK[a.category]; });
    if (items.length > 3) {
      var rest = items.length - 2;
      items = items.slice(0, 2).concat([{ category: items[2].category, title: rest + " more updates", body: "Open the layer to review them.", layer: items[2].layer }]);
    }
    var now = Date.now();
    items.slice().reverse().forEach(function (n) { n.at = now; n.read = false; history.unshift(n); toast(n); system(n); });
    history = history.slice(0, 30);
    U.store.set(HISTORY, history);
    renderHistory();
    if (prefs.sound) {
      var top = items[0].category;
      play(prefs.sounds[top], top === "fire" && prefs.repeatFire ? 3 : 1);
    }
  }

  /* ---------- Rules ---------- */
  function changedFields(before, after) {
    var out = [];
    Object.keys(Object.assign({}, before, after)).forEach(function (k) {
      if (k === "when" || JSON.stringify(before[k]) === JSON.stringify(after[k])) return;
      var label = FIELD[k] || k;
      if (out.indexOf(label) === -1) out.push(label);
    });
    return out;
  }
  function recordName(key, x) {
    if (key === "barangays") return (x.type === "barangay" && !/^barangay /i.test(x.name) ? "Brgy. " + x.name : x.name) + (x.type === "barangay" ? ", " + x.city : "");
    return x.name || x.number || x.title || x.id;
  }

  function alertMessages(ev) {
    var out = [];
    function body(x) { return [x.title, x.location, x.status].filter(Boolean).join(" · "); }
    ev.added.forEach(function (x) {
      out.push({ title: [x.code, x.alarmLevel].filter(Boolean).join(" — ") || "New fire alert", body: body(x), itemId: x.id });
    });
    ev.changed.forEach(function (c) {
      out.push({ title: c.item.status !== c.previous.status ? "Alert update — " + c.item.status : "Fire alert updated", body: body(c.item), itemId: c.item.id });
    });
    ev.removed.forEach(function (x) { out.push({ title: "Fire alert removed", body: body(x) }); });
    return out;
  }

  function quakeMessages(ev, known, a) {
    var out = [];
    function add(q, word) {
      if (q.magnitude < a.quakeMinMag) return;
      if (!q.when || Date.now() - q.when.getTime() > 86400000) return; /* ignore old back-fill */
      var km = H.layers.quakeDistance(q);
      if (a.quakeMaxKm && km > a.quakeMaxKm) return;
      out.push({ title: word + " M" + q.magnitude.toFixed(1) + " · PHIVOLCS", body: q.location + " · " + Math.round(km) + " km from area", itemId: q.id });
    }
    ev.added.forEach(function (q) { if (!known[q.id]) add(q, "Earthquake"); });
    /* A revised bulletin counts as an update when what it reports has changed. */
    ev.changed.forEach(function (c) {
      var q = c.item, p = c.previous;
      if (["magnitude", "depth", "lat", "lng", "location"].some(function (k) { return q[k] !== p[k]; })) add(q, "Earthquake update");
    });
    return out; /* old events leaving the feed are not news */
  }

  function recordMessages(key, ev) {
    var name = H.layers.get(key).name, out = [];
    ev.added.forEach(function (x) { out.push({ title: name + ": new record", body: recordName(key, x), itemId: x.id }); });
    ev.changed.forEach(function (c) {
      var x = c.item, p = c.previous;
      var what = x.status !== p.status && x.status ? "status: " + x.status : "changed: " + changedFields(p, x).join(", ");
      out.push({ title: name + " updated", body: recordName(key, x) + " · " + what, itemId: x.id });
    });
    ev.removed.forEach(function (x) { out.push({ title: name + ": record removed", body: recordName(key, x) }); });
    return out;
  }

  function onChange(ev) {
    var a = H.settings.get().alerts, key = ev.key, section = SECTIONS[key];
    if (!section) return;
    /* Earthquakes are also remembered between visits, so a source that drops and re-adds
       an event does not ring twice. */
    var known = seen[key] || {};
    if (key === "earthquakes") {
      var next = {};
      H.data.items(key).forEach(function (q) { next[q.id] = 1; });
      seen[key] = next; U.store.set(SEEN, seen);
    }
    if (ev.initial || !a[section[0]]) return;
    var list = key === "alerts" ? alertMessages(ev) : key === "earthquakes" ? quakeMessages(ev, known, a) : recordMessages(key, ev);
    list.forEach(function (n) { n.category = section[1]; n.layer = key; });
    dispatch(list);
  }

  H.notify = {
    init: function (cfg) {
      config = cfg;
      history = U.store.get(HISTORY, []) || [];
      seen = U.store.get(SEEN, {}) || {};
      renderHistory();
      H.data.on("change", onChange);
      ["pointerdown", "keydown"].forEach(function (t) { document.addEventListener(t, unlock, { capture: true }); });
      document.getElementById("soundHint").addEventListener("click", function () { play(H.settings.get().notify.sounds.fire); });
      document.getElementById("notifList").addEventListener("click", function (e) {
        var b = e.target.closest("[data-n]"); if (!b) return;
        var n = history[Number(b.dataset.n)];
        if (n) { H.notify.close(); open(n); }
      });
      document.getElementById("notifClear").addEventListener("click", function () { history = []; U.store.set(HISTORY, history); renderHistory(); });
      if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
        navigator.serviceWorker.register("sw.js").then(function () { return navigator.serviceWorker.ready; })
          .then(function (r) { swReg = r; }).catch(function () { /* optional */ });
        navigator.serviceWorker.addEventListener("message", function (e) {
          if (e.data && typeof e.data.hash === "string" && e.data.hash.indexOf("#/") === 0) location.hash = e.data.hash;
        });
      }
    },
    requestPermission: function () {
      if (!("Notification" in window)) return Promise.resolve(false);
      if (Notification.permission === "granted") return Promise.resolve(true);
      return Promise.resolve(Notification.requestPermission()).then(function (p) { return p === "granted"; }).catch(function () { return false; });
    },
    preview: play,
    toast: toast,
    test: function () {
      var prefs = H.settings.get().notify;
      if (!prefs.enabled) return toast({ title: "Notifications are off", body: "Switch on “Enable notifications” first.", category: "info" });
      dispatch([{ category: "fire", title: "TEST — 929 Hazard notification", body: "This is only a test. No incident is reported.", layer: "alerts" }]);
    },
    toggle: function () {
      var c = document.getElementById("notifCenter");
      if (!c.hidden) return H.notify.close();
      renderHistory(); c.hidden = false;
      document.getElementById("notifClose").focus({ preventScroll: true });
    },
    close: function () {
      var c = document.getElementById("notifCenter");
      if (c.hidden) return;
      c.hidden = true;
      history.forEach(function (n) { n.read = true; }); U.store.set(HISTORY, history); renderHistory();
    }
  };
})();
