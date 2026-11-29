/* 929 Hazard — shared helpers. Loaded first; creates the global namespace. */
(function () {
  "use strict";
  var H = (window.H = window.H || {});
  var U = (H.util = {});

  U.$ = function (s, root) { return (root || document).querySelector(s); };
  U.$$ = function (s, root) { return Array.prototype.slice.call((root || document).querySelectorAll(s)); };

  /* All JSON content is untrusted: escape before it goes into markup. */
  U.esc = function (v) {
    return String(v === null || v === undefined ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };

  /* Tiny event emitter */
  U.emitter = function () {
    var map = {};
    return {
      on: function (name, fn) { (map[name] = map[name] || []).push(fn); },
      emit: function (name, payload) {
        (map[name] || []).forEach(function (fn) {
          try { fn(payload); } catch (e) { console.error("[929 Hazard] listener failed:", name, e); }
        });
      }
    };
  };

  /* localStorage that never throws (private mode, blocked storage, bad JSON). */
  var memory = {};
  U.store = {
    get: function (key, fallback) {
      try {
        var raw = window.localStorage.getItem(key);
        if (raw !== null) return JSON.parse(raw);
      } catch (e) { /* fall through */ }
      return Object.prototype.hasOwnProperty.call(memory, key) ? memory[key] : fallback;
    },
    set: function (key, value) {
      memory[key] = value;
      try { window.localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
    },
    remove: function (key) {
      delete memory[key];
      try { window.localStorage.removeItem(key); } catch (e) { /* ignore */ }
    }
  };

  /* ---------- Philippine time ---------- */
  var TZ = "Asia/Manila";
  function fmt(opts) {
    opts.timeZone = TZ;
    var f = new Intl.DateTimeFormat("en-US", opts);
    return function (d) { return f.format(d); };
  }
  U.time = {
    clock: fmt({ hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true }),
    short: fmt({ hour: "numeric", minute: "2-digit", hour12: true }),
    dateLong: fmt({ weekday: "long", year: "numeric", month: "long", day: "numeric" }),
    dateMed: fmt({ year: "numeric", month: "short", day: "numeric" }),
    dateShort: fmt({ weekday: "short", month: "short", day: "numeric" })
  };
  /* "2026-11-27" + "00:40[:15]" written in Philippine time -> Date (or null) */
  U.parsePH = function (date, time) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) return null;
    var t = String(time || "00:00");
    var m = t.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if (!m) return null;
    var d = new Date(date + "T" + ("0" + m[1]).slice(-2) + ":" + m[2] + ":" + (m[3] || "00") + "+08:00");
    return isNaN(d.getTime()) ? null : d;
  };
  U.formatDate = function (value) {
    if (!value) return "—";
    var d = /^\d{4}-\d{2}-\d{2}$/.test(value) ? U.parsePH(value, "12:00") : new Date(value);
    return d && !isNaN(d.getTime()) ? U.time.dateMed(d) : String(value);
  };
  U.dateTime = function (d) { return d ? U.time.dateMed(d) + " · " + U.time.short(d) : "—"; };
  U.ago = function (d) {
    if (!d) return "never";
    var s = Math.round((Date.now() - d.getTime()) / 1000);
    if (s < 0) return U.dateTime(d);
    if (s < 10) return "just now";
    if (s < 60) return s + " s ago";
    if (s < 3600) return Math.floor(s / 60) + " min ago";
    if (s < 86400) return Math.floor(s / 3600) + " h ago";
    var days = Math.floor(s / 86400);
    return days + (days === 1 ? " day ago" : " days ago");
  };

  /* ---------- Geography ---------- */
  U.distanceKm = function (aLat, aLng, bLat, bLng) {
    var r = Math.PI / 180;
    var x = Math.pow(Math.sin(((bLat - aLat) * r) / 2), 2) +
      Math.cos(aLat * r) * Math.cos(bLat * r) * Math.pow(Math.sin(((bLng - aLng) * r) / 2), 2);
    return 12742 * Math.asin(Math.min(1, Math.sqrt(x)));
  };
  U.validLatLng = function (lat, lng) {
    return typeof lat === "number" && typeof lng === "number" && isFinite(lat) && isFinite(lng) &&
      Math.abs(lat) <= 85 && Math.abs(lng) <= 180;
  };
  U.boundsOf = function (points) { /* points: [lng,lat] */
    var b = { west: 180, south: 90, east: -180, north: -90 };
    points.forEach(function (p) {
      if (p[0] < b.west) b.west = p[0];
      if (p[0] > b.east) b.east = p[0];
      if (p[1] < b.south) b.south = p[1];
      if (p[1] > b.north) b.north = p[1];
    });
    return points.length ? b : null;
  };

  U.slug = function (v) { return String(v || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); };
  U.debounce = function (fn, ms) {
    var t;
    return function () { var a = arguments; clearTimeout(t); t = setTimeout(function () { fn.apply(null, a); }, ms); };
  };

  /* ---------- Interface icons (inline SVG, 24px stroke set) ---------- */
  var P = {
    flame: '<path d="M12 3c.6 3.2 5.5 5.2 5.5 10.2A5.5 5.5 0 0 1 12 19a5.5 5.5 0 0 1-5.5-5.6c0-2 1-3.7 2.3-5 .2 1.7 1 2.700 2.100 3.100C10.400 8.500 10.600 5.600 12 3z"/><path d="M12 19c-1.5 0-2.5-1-2.500-2.4 0-1.600 1.500-2.500 2.500-4 1 1.500 2.500 2.400 2.500 4 0 1.400-1 2.4-2.500 2.400z"/>',
    hazard: '<path d="M12 3.5 22 20.500H2z"/><path d="M12 10v4.500M12 17.500v.010"/>',
    station: '<path d="M3 21V9l9-5 9 5v12"/><path d="M2 21h20M7 21v-8h10v8M7 17h10M12 13v8"/>',
    barangay: '<path d="M9 4 3 6.500v13.500l6-2.500 6 2.500 6-2.500V4l-6 2.500z"/><path d="M9 4v13.500M15 6.500V20"/>',
    shelter: '<path d="M3 11 12 3.500 21 11"/><path d="M5 9.500V20h14V9.500"/><path d="M12 11v6M9 14h6"/>',
    quake: '<path d="M2 12h4l2-6 3 13 3-16 3 12 1.500-3H22"/>',
    hydrant: '<path d="M8 21V8a4 4 0 0 1 8 0v13M6 21h12M5 12h3M16 12h3M5 10v4M19 10v4M7 8h10M12 4V2.500"/><circle cx="12" cy="13" r="1.800"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.400 15a1.7 1.700 0 0 0 .3 1.900l.1.1a2 2 0 1 1-2.800 2.800l-.1-.1a1.700 1.700 0 0 0-1.900-.3 1.700 1.700 0 0 0-1 1.500V21a2 2 0 1 1-4 0v-.1a1.700 1.700 0 0 0-1.100-1.500 1.700 1.700 0 0 0-1.900.3l-.1.1a2 2 0 1 1-2.800-2.800l.1-.1a1.700 1.700 0 0 0 .3-1.900 1.700 1.700 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.700 1.700 0 0 0 1.500-1.1 1.700 1.700 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.800-2.8l.1.1a1.700 1.700 0 0 0 1.9.3H9a1.700 1.700 0 0 0 1-1.500V3a2 2 0 1 1 4 0v.1a1.700 1.700 0 0 0 1 1.500 1.700 1.700 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.800 2.800l-.1.1a1.700 1.700 0 0 0-.3 1.900V9a1.700 1.700 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.700 1.700 0 0 0-1.5 1z"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.400 3.600-7 8-7s8 2.600 8 7"/>',
    bell: '<path d="M6 9a6 6 0 0 1 12 0c0 6 2.500 7.500 2.500 7.500h-17S6 15 6 9z"/><path d="M10 20a2.200 2.200 0 0 0 4 0"/>',
    layers: '<path d="m12 3 10 5.500-10 5.500L2 8.500z"/><path d="m2 13 10 5.500L22 13"/>',
    map: '<path d="M12 21s-7-5.700-7-11.500a7 7 0 0 1 14 0C19 15.300 12 21 12 21z"/><circle cx="12" cy="9.500" r="2.500"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    fit: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/><rect x="8.500" y="8.500" width="7" height="7" rx="1"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.500-4.500L4 8M4 4v4h4M4 13a8 8 0 0 0 14.500 4.500L20 16M20 20v-4h-4"/>',
    search: '<circle cx="11" cy="11" r="6.500"/><path d="m16 16 5 5"/>',
    phone: '<path d="M5 3h4l1.500 5-2.500 1.500a12 12 0 0 0 6.500 6.500L16 13.500l5 1.500v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2z"/>',
    play: '<path d="M7 4.500 20 12 7 19.500z"/>',
    external: '<path d="M14 4h6v6M20 4l-9 9M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/>',
    logout: '<path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9"/>',
    check: '<path d="m4 12.500 5 5L20 6.500"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.500v.010"/>',
    chevron: '<path d="m9 5 7 7-7 7"/>'
  };
  U.icon = function (name, cls) {
    return '<svg class="ico ' + (cls || "") + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + (P[name] || P.info) + "</svg>";
  };
})();
