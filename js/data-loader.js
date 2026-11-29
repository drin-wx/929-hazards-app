/* 929 Hazard — central data manager.
   One place that fetches, validates, de-duplicates, schedules and caches every dataset. */
(function () {
  "use strict";
  var H = window.H, U = H.util;
  var bus = U.emitter();
  var sets = {};
  var TIMEOUT_MS = 15000;

  function num(v) { if (v === "" || v === null || v === undefined) return NaN; return Number(v); }
  function str(v) { return v === null || v === undefined ? "" : String(v).trim(); }
  function list(v) { return Array.isArray(v) ? v.map(str).filter(Boolean) : []; }

  /* ---------- Normalisers: raw entry -> item used by the app (or null to skip) ---------- */
  function point(raw, out) {
    var lat = num(raw.lat !== undefined ? raw.lat : raw.latitude);
    var lng = num(raw.lng !== undefined ? raw.lng : (raw.lon !== undefined ? raw.lon : raw.longitude));
    if (!U.validLatLng(lat, lng)) return null;
    out.lat = lat; out.lng = lng;
    return out;
  }
  function common(raw) {
    return {
      id: str(raw.id), barangay: str(raw.barangay), city: str(raw.city),
      address: str(raw.address), status: str(raw.status), remarks: str(raw.remarks)
    };
  }

  var normalise = {
    alerts: function (r) {
      var o = common(r);
      o.code = str(r.code); o.title = str(r.title); o.location = str(r.location);
      o.alarmLevel = str(r.alarmLevel); o.date = str(r.date); o.time = str(r.time);
      o.details = str(r.details);
      if (!o.title && !o.code) return null;
      /* An alert without valid coordinates is still listed; it just has no map marker. */
      if (!point(r, o)) o.lat = o.lng = null;
      o.when = U.parsePH(o.date, o.time);
      o.id = o.id || [o.code, o.title, o.date, o.time].join("|");
      return o;
    },
    hazards: function (r) {
      var o = common(r);
      /* Accepts an item with "geometry" or a GeoJSON Feature. */
      var src = r.type === "Feature" && r.properties ? Object.assign({ geometry: r.geometry, id: r.id }, r.properties) : r;
      if (src !== r) o = common(src);
      var g = src.geometry;
      if (!g || (g.type !== "Polygon" && g.type !== "MultiPolygon") || !Array.isArray(g.coordinates)) return null;
      var polys = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
      var pts = [];
      var ok = polys.length && polys.every(function (poly) {
        return Array.isArray(poly) && poly.length && poly.every(function (ring) {
          return Array.isArray(ring) && ring.length >= 4 && ring.every(function (p) {
            if (!Array.isArray(p) || !U.validLatLng(p[1], p[0])) return false;
            pts.push(p); return true;
          });
        });
      });
      if (!ok) return null;
      o.name = str(src.name) || "Unnamed hazard area";
      o.level = U.slug(src.level || src.classification) || "unclassified";
      o.description = str(src.description); o.updated = str(src.updated);
      o.polygons = polys; o.bounds = U.boundsOf(pts);
      o.lat = (o.bounds.south + o.bounds.north) / 2; o.lng = (o.bounds.west + o.bounds.east) / 2;
      o.id = o.id || o.name;
      return o;
    },
    stations: function (r) {
      var o = point(r, common(r)); if (!o) return null;
      o.name = str(r.name) || "Unnamed station"; o.type = str(r.type) || "Fire Station";
      o.contact = str(r.contact); o.units = list(r.units);
      o.id = o.id || o.name + "|" + o.lat + "," + o.lng;
      return o;
    },
    /* Rows come from the per-city files (see cityRows). */
    barangays: function (r) {
      var o = point(r, {}); if (!o) return null;
      o.name = str(r.name); if (!o.name) return null;
      o.type = r.type === "city" ? "city" : "barangay";
      o.city = str(r.city); o.province = str(r.province); o.region = str(r.region); o.pcode = str(r.pcode);
      o.contacts = (Array.isArray(r.contacts) ? r.contacts : []).filter(function (c) { return c && typeof c === "object"; }).map(function (c) {
        return { category: str(c.category) || "Other Barangay Emergency Contacts", name: str(c.name), number: str(c.number) };
      });
      o.id = o.pcode || o.name + "|" + o.city;
      return o;
    },
    evacuation: function (r) {
      var o = point(r, common(r)); if (!o) return null;
      o.name = str(r.name) || "Unnamed evacuation center"; o.contact = str(r.contact);
      o.capacity = r.capacity === null || r.capacity === undefined || r.capacity === "" ? null : r.capacity;
      o.facilities = list(r.facilities);
      o.id = o.id || o.name + "|" + o.lat + "," + o.lng;
      return o;
    },
    hydrants: function (r) {
      var o = point(r, common(r)); if (!o) return null;
      o.number = str(r.number) || str(r.id); o.type = str(r.type); o.lastInspected = str(r.lastInspected);
      o.id = o.id || o.number || o.lat + "," + o.lng;
      return o;
    },
    /* Matches the structure of the supplied earthquake JSON:
       { metadata:{generated_at}, data:[{ id, info_no, issued_on{date,time}, date, time, lat, lon,
         depth_km, magnitude{value,scale}, origin, damage, aftershocks, comment,
         reported_intensities, instrumental_intensities, location }] }  Times are Philippine time. */
    earthquakes: function (r) {
      var o = point(r, {}); if (!o) return null;
      var mag = r.magnitude && typeof r.magnitude === "object" ? r.magnitude : { value: r.magnitude };
      o.magnitude = num(mag.value); if (!isFinite(o.magnitude)) return null;
      o.scale = str(mag.scale);
      o.depth = isFinite(num(r.depth_km)) ? num(r.depth_km) : null;
      o.date = str(r.date); o.time = str(r.time); o.when = U.parsePH(o.date, o.time);
      o.location = str(r.location) || "Location not stated";
      o.origin = str(r.origin); o.infoNo = num(r.info_no) || 0;
      o.issued = r.issued_on ? U.parsePH(str(r.issued_on.date), str(r.issued_on.time)) : null;
      o.damage = typeof r.damage === "boolean" ? r.damage : null;
      o.aftershocks = typeof r.aftershocks === "boolean" ? r.aftershocks : null;
      o.comment = str(r.comment);
      o.reported = r.reported_intensities || null;
      o.instrumental = r.instrumental_intensities || null;
      o.id = str(r.id) || [o.date, o.time, o.lat, o.lng].join("|");
      /* "2026_1126_164015_B1" and "..._B2F" are bulletins for one event. */
      var m = o.id.match(/^(\d{4}_\d{4}_\d{4,6})_B\d+F?$/);
      o.eventKey = m ? m[1] : o.id;
      return o;
    }
  };

  function extract(json) {
    if (Array.isArray(json)) return { items: json, meta: {} };
    if (json && typeof json === "object") {
      var items = json.items || json.data || json.features;
      if (Array.isArray(items)) return { items: items, meta: json.meta || json.metadata || {} };
    }
    throw new Error("Unrecognised data format (expected an array, or an object with items/data).");
  }

  function process(key, json) {
    var parsed = extract(json), byId = new Map(), skipped = 0, duplicates = 0;
    parsed.items.forEach(function (raw) {
      var item = null;
      if (raw && typeof raw === "object") {
        try { item = normalise[key](raw); } catch (e) { item = null; }
      }
      if (!item) { skipped++; return; }
      var k = key === "earthquakes" ? item.eventKey : item.id;
      var prev = byId.get(k);
      if (prev) {
        duplicates++;
        if (key === "earthquakes" && item.infoNo < prev.infoNo) return;
      }
      if (key === "earthquakes") item.id = k;
      byId.set(k, item);
    });
    if (parsed.items.length && !byId.size) throw new Error("No valid entries found (" + skipped + " rejected).");
    var items = Array.from(byId.values());
    if (key === "alerts" || key === "earthquakes") {
      items.sort(function (a, b) { return (b.when ? b.when.getTime() : 0) - (a.when ? a.when.getTime() : 0); });
    }
    return { items: items, meta: parsed.meta, skipped: skipped, duplicates: duplicates };
  }

  function fetchJson(url) {
    var ctl = "AbortController" in window ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, TIMEOUT_MS);
    return fetch(url, { cache: "no-store", signal: ctl ? ctl.signal : undefined })
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status + " while loading " + url.split("?")[0]);
        return res.text();
      })
      .then(function (text) {
        try { return { json: JSON.parse(text), text: text }; }
        catch (e) { throw new Error("The file is not valid JSON: " + e.message); }
      })
      .catch(function (e) {
        if (e && e.name === "AbortError") throw new Error("Timed out after " + TIMEOUT_MS / 1000 + " s");
        throw e;
      })
      .finally(function () { clearTimeout(timer); });
  }

  /* A city file: { meta, city: {...}, barangays: [ {...} ] } -> one row for the city and one per barangay. */
  function cityRows(json) {
    var city = json && json.city, rows = json && json.barangays;
    if (!city || !city.name || !Array.isArray(rows)) throw new Error('Expected "city" and "barangays".');
    var base = { city: city.name, province: city.province, region: city.region };
    return [Object.assign({}, base, city, { type: "city", contacts: [] })]
      .concat(rows.map(function (b) { return Object.assign({}, base, b, { type: "barangay" }); }));
  }

  /* Reads a dataset made of one file, or of several city files. A file that cannot be read
     keeps its last good content, so one editing mistake does not empty the whole layer. */
  function request(s) {
    if (!s.urls) return fetchJson(s.url);
    return Promise.all(s.urls.map(function (url) {
      return fetchJson(url).then(function (res) {
        s.parts[url] = { rows: cityRows(res.json), meta: res.json.meta || {}, text: res.text };
        return "";
      }).catch(function (e) { return url.split("/").pop() + ": " + e.message; });
    })).then(function (results) {
      var problem = results.filter(Boolean).join("; ");
      var have = s.urls.filter(function (u) { return s.parts[u]; });
      if (!have.length) throw new Error(problem || "No files are configured.");
      var items = [], metas = [];
      have.forEach(function (u) { items = items.concat(s.parts[u].rows); metas.push(s.parts[u].meta); });
      var meta = {
        verified: metas.every(function (m) { return m.verified !== false; }),
        updated: metas.map(function (m) { return m.updated || ""; }).sort().pop()
      };
      return { json: { items: items, meta: meta }, text: have.map(function (u) { return s.parts[u].text; }).join("\n"), files: have, problem: problem };
    });
  }

  function intervalFor(key) {
    var override = H.settings ? H.settings.get().refresh[key] : undefined;
    return override === undefined || override === null ? sets[key].defaultInterval : override;
  }

  function schedule(key) {
    var s = sets[key];
    clearTimeout(s.timer);
    var base = intervalFor(key);
    /* Even with auto-refresh off, retry a dataset that has never loaded. */
    if (!base && !(s.error && !s.lastSuccess)) return;
    var wait = base || 30;
    if (s.failures) wait = Math.min(wait * Math.pow(2, s.failures - 1), Math.max(wait, 120));
    s.timer = setTimeout(function () {
      /* In a hidden tab only the alert feeds keep polling. */
      if (document.hidden && key !== "alerts" && key !== "earthquakes") { s.skippedWhileHidden = true; return; }
      load(key);
    }, wait * 1000);
  }

  function load(key) {
    var s = sets[key];
    if (!s) return Promise.resolve();
    if (s.inflight) return s.inflight;
    s.loading = true; s.lastAttempt = new Date();
    bus.emit("status", key);
    s.inflight = request(s).then(function (res) {
      var first = !s.lastSuccess;
      /* Rows of a city file that is being read for the first time are not "new data". */
      var late = new Set();
      if (!first && res.files) res.files.forEach(function (u) {
        if (s.files.indexOf(u) === -1) s.parts[u].rows.forEach(function (r) { late.add(String(r.pcode)); });
      });
      if (res.text !== s.text) {
        var out = process(key, res.json);
        var oldMap = s.map, newMap = new Map(), added = [], changed = [], removed = [];
        out.items.forEach(function (it) {
          var sig = JSON.stringify(it);
          newMap.set(it.id, { item: it, sig: sig });
          var o = oldMap.get(it.id);
          if (!o) { if (!late.has(it.id)) added.push(it); }
          else if (o.sig !== sig) changed.push({ item: it, previous: o.item });
        });
        oldMap.forEach(function (v, id) { if (!newMap.has(id)) removed.push(v.item); });
        s.text = res.text; s.map = newMap; s.items = out.items; s.meta = out.meta;
        s.skipped = out.skipped; s.duplicates = out.duplicates;
        s.lastSuccess = new Date(); s.error = null; s.failures = 0; s.loading = false;
        if (first || added.length || changed.length || removed.length) {
          s.lastChange = s.lastSuccess;
          bus.emit("change", { key: key, added: added, changed: changed, removed: removed, initial: first });
        }
      } else {
        s.lastSuccess = new Date(); s.error = null; s.failures = 0; s.loading = false;
      }
      if (res.files) s.files = res.files;
      s.partial = !!res.problem;
      if (res.problem) { s.error = res.problem; console.warn("[929 Hazard] " + key + ": " + res.problem); }
    }).catch(function (err) {
      s.loading = false; s.failures++; s.partial = false;
      s.error = navigator.onLine === false ? "You are offline." : (err && err.message) || "Could not load data.";
      if (err instanceof TypeError && navigator.onLine !== false) s.error = "Network or cross-origin (CORS) error while loading this source.";
      console.warn("[929 Hazard] " + key + ": " + s.error);
    }).then(function () {
      s.inflight = null;
      bus.emit("status", key);
      schedule(key);
    });
    return s.inflight;
  }

  H.data = {
    on: bus.on,
    init: function (config) {
      Object.keys(config.datasets).forEach(function (key) {
        if (!normalise[key]) return;
        sets[key] = {
          url: config.datasets[key].url, urls: config.datasets[key].urls || null, parts: {}, files: [], partial: false, defaultInterval: Number(config.datasets[key].refreshSeconds) || 0,
          items: [], meta: {}, map: new Map(), text: null, error: null, failures: 0,
          lastSuccess: null, lastAttempt: null, lastChange: null, loading: false, skipped: 0, duplicates: 0
        };
      });
      document.addEventListener("visibilitychange", function () {
        if (document.hidden) return;
        Object.keys(sets).forEach(function (k) {
          if (sets[k].skippedWhileHidden) { sets[k].skippedWhileHidden = false; load(k); }
        });
      });
      window.addEventListener("online", function () { H.data.refreshAll(); });
      return H.data.refreshAll();
    },
    keys: function () { return Object.keys(sets); },
    get: function (key) { return sets[key]; },
    items: function (key) { return sets[key] ? sets[key].items : []; },
    find: function (key, id) { var v = sets[key] && sets[key].map.get(id); return v ? v.item : null; },
    interval: intervalFor,
    load: load,
    reschedule: function () { Object.keys(sets).forEach(schedule); },
    refreshAll: function () { return Promise.all(Object.keys(sets).map(load)); },
    /* A bundled snapshot file (relative URL) with a generation time is not a live feed. */
    isSnapshot: function (key) {
      var s = sets[key];
      return !!(s && s.meta && s.meta.generated_at && !/^(https?:)?\/\//i.test(s.url) && !/^\/?api\//i.test(s.url));
    },
    fetchJson: fetchJson
  };
})();
