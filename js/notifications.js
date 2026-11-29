/* 929 Hazard — alert rules, sounds, toasts, notification list and system notifications. */
(function () {
  "use strict";
  var H = window.H, U = H.util, esc = U.esc;
  var HISTORY = "929hz.notifications.v1";
  var SEEN = "929hz.seen.v1";
  var config, history = [], audio = {}, swReg = null, unlocked = false, seen = {};
  var RANK = { fire: 4, earthquake: 3, hazard: 2, other: 1 };
  var LAYER_ICON = { fire: "flame", earthquake: "quake", hazard: "hazard", other: "bell", info: "info" };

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
  function onChange(ev) {
    var a = H.settings.get().alerts, key = ev.key, out = [];
    var demo = H.data.isDemo(key) ? "DEMO · " : "";
    /* Earthquakes are also remembered between visits, so a source that drops and re-adds
       an event does not ring twice. */
    var known = seen[key] || {};
    if (key === "earthquakes") {
      var next = {};
      H.data.items(key).forEach(function (q) { next[q.id] = 1; });
      seen[key] = next; U.store.set(SEEN, seen);
    }
    if (ev.initial) return;

    if (key === "alerts" && a.fire) {
      ev.added.forEach(function (x) {
        if (!H.layers.isActiveAlert(x)) return;
        out.push({ category: "fire", title: (x.simulated ? "TEST · " : demo) + [x.code, x.alarmLevel].filter(Boolean).join(" — "), body: x.title + " · " + x.location, layer: "alerts", itemId: x.id });
      });
      ev.changed.forEach(function (c) {
        var x = c.item, p = c.previous;
        if (x.status === p.status && x.alarmLevel === p.alarmLevel) return;
        out.push({ category: "fire", title: demo + "Alert update — " + x.status, body: x.title + " · " + x.alarmLevel + " · " + x.location, layer: "alerts", itemId: x.id });
      });
    }
    if (key === "earthquakes" && a.earthquake) {
      ev.added.forEach(function (q) {
        if (known[q.id] || q.magnitude < a.quakeMinMag) return;
        if (!q.when || Date.now() - q.when.getTime() > 86400000) return; /* ignore old back-fill */
        var km = H.layers.quakeDistance(q);
        if (a.quakeMaxKm && km > a.quakeMaxKm) return;
        out.push({ category: "earthquake", title: "Earthquake M" + q.magnitude.toFixed(1), body: q.location + " · " + Math.round(km) + " km from area", layer: "earthquakes", itemId: q.id });
      });
    }
    if (key === "hazards" && a.hazard) {
      ev.added.forEach(function (h) { out.push({ category: "hazard", title: demo + "New fire hazard area", body: h.name, layer: "hazards", itemId: h.id }); });
      ev.changed.forEach(function (c) {
        if (c.item.level === c.previous.level && c.item.status === c.previous.status) return;
        out.push({ category: "hazard", title: demo + "Hazard area updated", body: c.item.name + " · " + c.item.level.replace(/-/g, " ") + " · " + c.item.status, layer: "hazards", itemId: c.item.id });
      });
    }
    if ((key === "evacuation" || key === "stations" || key === "hydrants") && a.other) {
      ev.changed.forEach(function (c) {
        if (c.item.status === c.previous.status) return;
        out.push({ category: "other", title: demo + H.layers.get(key).short + " status changed", body: (c.item.name || c.item.number) + ": " + c.item.status, layer: key, itemId: c.item.id });
      });
    }
    dispatch(out);
  }

  H.notify = {
    init: function (cfg) {
      config = cfg;
      history = U.store.get(HISTORY, []) || [];
      seen = U.store.get(SEEN, {}) || {};
      renderHistory();
      H.data.on("change", onChange);
      ["pointerdown", "keydown"].forEach(function (t) { document.addEventListener(t, unlock, { capture: true }); });
      document.getElementById("soundHint").addEventListener("click", function () { play(H.settings.get().notify.sounds.other); });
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
