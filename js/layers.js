/* 929 Hazard — the seven layers: definitions, map features, information panel and detail views. */
(function () {
  "use strict";
  var H = window.H, U = H.util, esc = U.esc;
  var bus = U.emitter();
  var STORE = "929hz.view.v1";
  var PAGE = 60;

  /* enabled = layers switched on to stay on the map; off = the open layer, if the user hid it */
  /* On every opening: Latest Fire Alerts is the open layer; it and City and Barangay Info are switched on. */
  var state = { active: "alerts", enabled: { alerts: true, barangays: true }, off: null, selected: null, filters: {}, search: {}, limit: {}, scroll: {} };
  var markers = {};     /* layer -> Map(id -> {marker, sig, node}) */
  var shapes = new Map(); /* hazard id -> {path, sig} */
  var els = {};

  var HAZARD = {
    "very-high": { label: "Very High", rank: 4 }, "high": { label: "High", rank: 3 },
    "moderate": { label: "Moderate", rank: 2 }, "low": { label: "Low", rank: 1 }, "unclassified": { label: "Unclassified", rank: 0 }
  };
  function hazardInfo(l) { return HAZARD[l] || { label: l.replace(/-/g, " "), rank: 0 }; }
  function hazardClass(l) { return HAZARD[l] ? l : "unclassified"; }

  function tone(status) {
    var s = U.slug(status);
    if (/^(active|ongoing|responding|out-of-service|closed)/.test(s)) return "bad";
    if (/^(under-control|needs|standby|full|for-inspection|under-monitoring|maintenance|limited)/.test(s)) return "warn";
    if (/^(fire-out|resolved|operational|open|available|monitored)/.test(s)) return "good";
    return "neutral";
  }
  function chip(text, t) { return text ? '<span class="chip chip--' + (t || tone(text)) + '">' + esc(text) + "</span>" : ""; }
  function isActiveAlert(a) { return !/^(fire-out|resolved|closed|cancelled|false-alarm)/.test(U.slug(a.status)); }

  function magClass(m) { return m >= 6 ? "m6" : m >= 5 ? "m5" : m >= 4 ? "m4" : m >= 2 ? "m2" : "m1"; }
  function magLabel(m) { return m >= 6 ? "Strong or greater" : m >= 5 ? "Moderate" : m >= 4 ? "Light" : m >= 2 ? "Minor" : "Micro"; }
  function quakeDistance(q) {
    var c = H.map.areaCenter();
    return U.distanceKm(c.lat, c.lng, q.lat, q.lng);
  }
  function place(it) { return [it.barangay ? "Brgy. " + it.barangay : "", it.city].filter(Boolean).join(", "); }

  function row(label, value) {
    return value === null || value === undefined || value === "" ? "" : "<div class='kv'><dt>" + esc(label) + "</dt><dd>" + esc(value) + "</dd></div>";
  }
  function coords(it) { return it.lat.toFixed(5) + "° N, " + it.lng.toFixed(5) + "° E"; }
  function hasPoint(it) { return typeof it.lat === "number" && typeof it.lng === "number"; }
  function brgyName(b) { return /^barangay /i.test(b.name) ? b.name : "Brgy. " + b.name; }

  /* ---------- Emergency contacts (City and Barangay Info) ---------- */
  function numberLinks(number) {
    return number.split(/\s*[\/,;]\s*/).filter(Boolean).map(function (n) {
      var digits = n.replace(/[^\d+]/g, "");
      return digits.length >= 3 ? '<a class="contacts__call" href="tel:' + esc(digits) + '">' + U.icon("phone") + esc(n) + "</a>" : "<span>" + esc(n) + "</span>";
    }).join("");
  }
  function contactRows(list) {
    if (!list.length) return '<p class="contacts__empty">No contact entries yet.</p>';
    return '<ul class="contacts__list">' + list.map(function (c) {
      return '<li><span class="contacts__who"><small>' + esc(c.category) + "</small>" +
        (c.name ? "<b>" + esc(c.name) + "</b>" : '<span class="contacts__empty">Name not yet provided</span>') + '</span><span class="contacts__nums">' +
        (c.number ? numberLinks(c.number) : '<span class="contacts__empty">Number not yet provided</span>') + "</span></li>";
    }).join("") + "</ul>";
  }
  function contacts(b) {
    if (b.type !== "city") return '<section class="contacts"><h4 class="detail__sub">Emergency contacts · ' + esc(brgyName(b)) + "</h4>" + contactRows(b.contacts) + "</section>";
    var list = H.data.items("barangays").filter(function (x) { return x.type === "barangay" && x.city === b.city; })
      .sort(function (a, c) { return a.name.localeCompare(c.name); });
    return '<section class="contacts"><h4 class="detail__sub">Emergency contacts of all barangays (' + list.length + ")</h4>" +
      '<div class="contacts__grid">' + list.map(function (x) {
        return '<section class="contacts__brgy" aria-label="' + esc(brgyName(x)) + '"><h5><button type="button" data-item="' + esc(x.id) + '">' + esc(brgyName(x)) + "</button></h5>" + contactRows(x.contacts) + "</section>";
      }).join("") + "</div></section>";
  }

  function telLink(contact) {
    var digits = String(contact || "").replace(/[^\d+]/g, "");
    return digits.length >= 7 && !/placeholder|sample/i.test(contact)
      ? '<a class="btn btn--ghost" href="tel:' + esc(digits) + '">' + U.icon("phone") + "Call</a>" : "";
  }

  function intensities(title, obj) {
    if (!obj || typeof obj !== "object") return "";
    var keys = Object.keys(obj).sort(function (a, b) { return Number(b) - Number(a); });
    if (!keys.length) return "";
    return '<h4 class="detail__sub">' + esc(title) + '</h4><ul class="intensity">' + keys.map(function (k) {
      var areas = obj[k], text = "";
      if (areas && typeof areas === "object") {
        text = Object.keys(areas).map(function (p) {
          var towns = Array.isArray(areas[p]) ? areas[p].join(", ") : String(areas[p] || "");
          var name = p.replace(/\s*Instrumental Intensity\s*:?/i, "");
          return towns ? name + ": " + towns : name;
        }).join("; ");
      } else text = String(areas);
      return "<li><b>Intensity " + esc(k) + "</b><span>" + esc(text) + "</span></li>";
    }).join("") + "</ul>";
  }

  /* Fire stations, evacuation centers and hydrants share one card and one detail layout. */
  function facilityCard(icon, title, it, type, meta) {
    return { badge: '<img src="assets/icons/' + icon + '.svg" alt="">', title: title, sub: it.address || place(it), chips: chip(type, "neutral") + chip(it.status), meta: meta };
  }
  function facilityBody(it, extra) {
    return "<dl>" + row("Status", it.status || "Unknown") + row("Address", it.address) + row("Barangay", it.barangay) +
      row("City / Municipality", it.city) + extra + row("Coordinates", coords(it)) + row("Remarks", it.remarks) + row("Reference", it.id) + "</dl>";
  }

  /* ---------- Layer definitions, in display order ---------- */
  var LAYERS = [
    {
      id: "alerts", name: "Latest Fire Alerts", short: "Alerts", icon: "flame", geo: true, unit: "alert",
      filters: [["all", "All"], ["active", "Active"], ["closed", "Closed"]],
      match: function (a, f) { return f === "all" || (f === "active") === isActiveAlert(a); },
      text: function (a) { return [a.code, a.title, a.location, a.alarmLevel, a.status, a.barangay, a.city].join(" "); },
      card: function (a) {
        return {
          cls: "card--alert tone-" + tone(a.status) + (isActiveAlert(a) ? " is-live" : ""),
          badge: '<span class="code"><small>CODE</small>' + esc(a.code || "—") + "</span>",
          title: a.title, sub: a.location,
          chips: chip(a.alarmLevel, "level") + chip(a.status) + (hasPoint(a) ? "" : chip("No map location", "warn")),
          meta: U.dateTime(a.when) === "—" ? [a.date, a.time].join(" ") : U.dateTime(a.when)
        };
      },
      detail: function (a) {
        return {
          kicker: "Fire alert · Code " + (a.code || "—"), title: a.title,
          chips: chip(a.alarmLevel, "level") + chip(a.status),
          body: "<dl>" + row("Location", a.location) + row("Area", place(a)) + row("Alarm level", a.alarmLevel) +
            row("Date", a.when ? U.time.dateLong(a.when) : a.date) + row("Time", a.when ? U.time.short(a.when) + " PHST" : a.time) +
            row("Status", a.status) + row("Coordinates", hasPoint(a) ? coords(a) : "Not provided") +
            row("Additional information", a.details) + row("Reference", a.id) + "</dl>",
          note: "Confirm the location by radio before dispatch."
        };
      },
      marker: function (a) {
        if (!hasPoint(a)) return null;
        return { icon: "marker-alert", status: tone(a.status), label: ["Fire alert", a.code, a.title, a.status].filter(Boolean).join(" · "), cls: isActiveAlert(a) ? "is-live" : "is-closed" };
      }
    },
    {
      id: "hazards", name: "Fire Hazard Map", short: "Hazards", icon: "hazard", geo: true, unit: "area", source: "929 Database",
      filters: [["all", "All levels"], ["very-high", "Very High"], ["high", "High"], ["moderate", "Moderate"], ["low", "Low"]],
      match: function (h, f) { return f === "all" || h.level === f; },
      sort: function (a, b) { return hazardInfo(b.level).rank - hazardInfo(a.level).rank || a.name.localeCompare(b.name); },
      text: function (h) { return [h.name, h.level, h.description, h.barangay, h.city, h.status].join(" "); },
      card: function (h) {
        return {
          badge: '<span class="swatch hz-' + hazardClass(h.level) + '"></span>', title: h.name, sub: place(h),
          chips: '<span class="chip hz-chip hz-' + hazardClass(h.level) + '">' + esc(hazardInfo(h.level).label) + "</span>" + chip(h.status),
          meta: h.description
        };
      },
      detail: function (h) {
        var b = h.bounds;
        var wkm = U.distanceKm(h.lat, b.west, h.lat, b.east), hkm = U.distanceKm(b.south, h.lng, b.north, h.lng);
        return {
          kicker: "Fire hazard area", title: h.name,
          chips: '<span class="chip hz-chip hz-' + hazardClass(h.level) + '">' + esc(hazardInfo(h.level).label) + " hazard</span>" + chip(h.status),
          body: "<dl>" + row("Classification", hazardInfo(h.level).label) + row("Description", h.description) + row("Risk status", h.status) +
            row("Barangay", h.barangay) + row("City / Municipality", h.city) + row("Centre", coords(h)) +
            row("Approximate extent", wkm.toFixed(2) + " km × " + hkm.toFixed(2) + " km") +
            row("Date updated", U.formatDate(h.updated)) + row("Remarks", h.remarks) + row("Reference", h.id) + row("Data Source", "929 Database") + "</dl>"
        };
      }
    },
    {
      id: "stations", name: "Fire Station Map", short: "Stations", icon: "station", geo: true, unit: "station",
      filters: "type",
      text: function (s) { return [s.name, s.type, s.address, s.barangay, s.city, s.status].join(" "); },
      card: function (s) {
        return facilityCard("marker-station", s.name, s, s.type, s.contact || "Contact: not available");
      },
      detail: function (s) {
        return {
          kicker: s.type, title: s.name, chips: chip(s.type, "neutral") + chip(s.status), actions: telLink(s.contact),
          body: facilityBody(s, row("Contact", s.contact || "Not available") + row("Units", s.units.join(", ")))
        };
      },
      marker: function (s) { return { icon: "marker-station", status: tone(s.status), label: s.name }; }
    },
    {
      id: "barangays", name: "City and Barangay Info", short: "Barangays", icon: "barangay", geo: true, unit: "place",
      filters: "city",
      sort: function (a, b) { return (a.type === b.type ? 0 : a.type === "city" ? -1 : 1) || a.city.localeCompare(b.city) || a.name.localeCompare(b.name); },
      text: function (b) { return [b.name, b.city, b.province].join(" "); },
      card: function (b) {
        return {
          badge: '<img src="assets/icons/marker-' + (b.type === "city" ? "city" : "barangay") + '.svg" alt="">',
          title: b.name, sub: b.type === "city" ? b.province : [b.city, b.province].join(", "),
          chips: chip(b.type === "city" ? "City" : "Barangay", "neutral")
        };
      },
      detail: function (b) {
        return {
          kicker: b.type === "city" ? "City / Municipality" : "Barangay", title: b.name, chips: chip(b.province, "neutral"),
          body: "<dl>" + row("City / Municipality", b.city) + row("Province", b.province) + row("Region", b.region) +
            row("Location marker (latitude, longitude)", coords(b)) + "</dl>" + contacts(b)
        };
      },
      marker: function (b) { return { icon: b.type === "city" ? "marker-city" : "marker-barangay", label: b.name, text: b.type === "city" ? b.name.replace(/^City of | City$/g, "") : b.name, cls: "mk--" + b.type }; }
    },
    {
      id: "evacuation", name: "Evacuation Center Map", short: "Evacuation", icon: "shelter", geo: true, unit: "center",
      filters: "status",
      text: function (e) { return [e.name, e.address, e.barangay, e.city, e.status].join(" "); },
      card: function (e) {
        return facilityCard("marker-evacuation", e.name, e, "Evacuation Center",
          (e.contact || "Contact: not available") + " · " + (e.capacity === null ? "Capacity: not officially available" : "Capacity: " + e.capacity));
      },
      detail: function (e) {
        return {
          kicker: "Evacuation center", title: e.name, chips: chip("Evacuation Center", "neutral") + chip(e.status), actions: telLink(e.contact),
          body: facilityBody(e, row("Contact", e.contact || "Not available") +
            row("Capacity", e.capacity === null ? "Not officially available" : e.capacity) + row("Facilities", e.facilities.join(", ")))
        };
      },
      marker: function (e) { return { icon: "marker-evacuation", status: tone(e.status), label: e.name + " — " + e.status }; }
    },
    {
      id: "earthquakes", name: "Earthquake Map", short: "Quakes", icon: "quake", geo: true, unit: "event", source: "PHIVOLCS",
      filters: [["200", "Within 200 km"], ["500", "Within 500 km"], ["all", "All Philippines"]], defaultFilter: "200",
      match: function (q, f) { return f === "all" || quakeDistance(q) <= Number(f); },
      text: function (q) { return [q.location, q.origin, q.date, q.magnitude].join(" "); },
      card: function (q) {
        return {
          badge: '<span class="mag mag--' + magClass(q.magnitude) + '"><b>' + q.magnitude.toFixed(1) + "</b><small>" + esc(q.scale || "M") + "</small></span>",
          title: q.location, sub: "Depth " + (q.depth === null ? "—" : q.depth + " km") + " · " + Math.round(quakeDistance(q)) + " km from area",
          chips: (q.damage ? chip("Damage expected", "bad") : "") + (q.aftershocks ? chip("Aftershocks expected", "warn") : ""),
          meta: U.dateTime(q.when)
        };
      },
      detail: function (q) {
        return {
          kicker: "Earthquake · " + magLabel(q.magnitude), title: q.location,
          chips: '<span class="chip chip--mag mag--' + magClass(q.magnitude) + '">Magnitude ' + q.magnitude.toFixed(1) + " " + esc(q.scale) + "</span>",
          body: "<dl>" + row("Magnitude", q.magnitude.toFixed(1) + " " + q.scale) + row("Epicenter", q.location) +
            row("Depth", q.depth === null ? "Not stated" : q.depth + " km") +
            row("Date", q.when ? U.time.dateLong(q.when) : q.date) + row("Time", q.time + " PHST") +
            row("Coordinates", q.lat.toFixed(2) + "° N, " + q.lng.toFixed(2) + "° E") +
            row("Distance from area centre", Math.round(quakeDistance(q)) + " km") + row("Origin", q.origin) +
            row("Damage expected", q.damage === null ? "" : q.damage ? "Yes" : "No") +
            row("Aftershocks expected", q.aftershocks === null ? "" : q.aftershocks ? "Yes" : "No") +
            row("Bulletin number", q.infoNo || "") + row("Bulletin issued", q.issued ? U.dateTime(q.issued) : "") +
            row("Comment", q.comment) + row("Data Source", "PHIVOLCS") + "</dl>" + intensities("Reported intensities", q.reported) + intensities("Instrumental intensities", q.instrumental)
        };
      },
      marker: function (q) {
        var d = Math.round(Math.min(46, 8 + Math.pow(Math.max(0, q.magnitude), 1.9)));
        var recent = q.when && Date.now() - q.when.getTime() < 3600000 * 3;
        return { quake: true, size: d, cls: "mag--" + magClass(q.magnitude) + (recent ? " is-recent" : ""), label: "Magnitude " + q.magnitude.toFixed(1) + ", " + q.location, z: Math.round(q.magnitude * 10) };
      }
    },
    {
      id: "hydrants", name: "Fire Hydrant Map", short: "Hydrants", icon: "hydrant", geo: true, unit: "hydrant",
      filters: "status",
      text: function (h) { return [h.number, h.address, h.barangay, h.city, h.status].join(" "); },
      card: function (h) {
        return facilityCard("marker-hydrant", h.number, h, h.type || "Fire Hydrant", h.lastInspected ? "Inspected " + U.formatDate(h.lastInspected) : "Inspection date: not available");
      },
      detail: function (h) {
        return {
          kicker: "Fire hydrant", title: h.number, chips: chip(h.type || "Fire Hydrant", "neutral") + chip(h.status),
          body: facilityBody(h, row("Identification number", h.number) + row("Type", h.type) +
            row("Last inspected", h.lastInspected ? U.formatDate(h.lastInspected) : ""))
        };
      },
      marker: function (h) { return { icon: "marker-hydrant", status: tone(h.status), label: "Hydrant " + h.number + " — " + h.status }; }
    }
  ];
  var byId = {};
  LAYERS.forEach(function (l, i) { l.order = i + 1; byId[l.id] = l; if (l.geo) markers[l.id] = new Map(); });

  /* ---------- State helpers ---------- */
  function save() { U.store.set(STORE, { active: state.active, enabled: state.enabled, filters: state.filters }); }
  function visible(id) { return !!state.enabled[id] || (state.active === id && byId[id].geo && state.off !== id); }
  function filterValue(l) { return state.filters[l.id] || l.defaultFilter || "all"; }
  function filterOptions(l) {
    if (Array.isArray(l.filters)) return l.filters;
    var field = l.filters, seen = {};
    H.data.items(l.id).forEach(function (it) { if (it[field]) seen[it[field]] = 1; });
    return [["all", field === "city" ? "All cities" : field === "type" ? "All types" : "All statuses"]]
      .concat(Object.keys(seen).sort().map(function (v) { return [v, field === "city" ? v.replace(/^City of | City$/g, "") : v]; }));
  }
  function matchesFilter(l, it) {
    var f = filterValue(l);
    if (Array.isArray(l.filters)) return l.match(it, f);
    return f === "all" || it[l.filters] === f;
  }
  function filtered(l, withSearch) {
    var q = withSearch ? (state.search[l.id] || "").trim().toLowerCase() : "";
    var out = H.data.items(l.id).filter(function (it) {
      return matchesFilter(l, it) && (!q || l.text(it).toLowerCase().indexOf(q) !== -1);
    });
    if (l.sort) out.sort(l.sort);
    return out;
  }

  /* ---------- Map features ---------- */
  /* Fire alert markers always stay above the other layers. */
  function zFor(l, extra) { return (8 - l.order) * 100 + (state.active === l.id ? 1000 : 0) + (l.id === "alerts" ? 1500 : 0) + (extra || 0); }

  function markerNode(l, item, m) {
    var b = document.createElement("button");
    b.type = "button";
    b.className = "mk " + (m.quake ? "mk--quake " : "mk--pin mk--" + l.id + " ") + (m.cls || "");
    b.setAttribute("aria-label", m.label);
    b.title = m.label;
    if (m.quake) {
      b.style.setProperty("--d", m.size + "px");
      b.innerHTML = '<svg viewBox="0 0 40 40" aria-hidden="true"><circle class="halo" cx="20" cy="20" r="19"/><circle class="core" cx="20" cy="20" r="4"/></svg>';
    } else {
      b.innerHTML = '<img src="assets/icons/' + m.icon + '.svg" alt="" draggable="false">' +
        (m.status ? '<i class="mk__dot tone-' + m.status + '"></i>' : "") + (m.text ? '<span class="mk__label">' + esc(m.text) + "</span>" : "");
    }
    b.addEventListener("click", function () { select(l.id, item.id, { from: "map" }); });
    return b;
  }

  /* Reconciles markers with data: adds new, replaces changed, removes stale. Never duplicates. */
  function syncLayer(id) {
    var l = byId[id];
    if (!l || !l.geo || !H.map.engine) return;
    var map = H.map.engine, show = visible(id);
    var items = show ? filtered(l, false) : [];
    if (id === "hazards") {
      var keep = new Set();
      items.slice().sort(function (a, b) { return hazardInfo(a.level).rank - hazardInfo(b.level).rank; }).forEach(function (h) {
        keep.add(h.id);
        var sig = h.level + JSON.stringify(h.polygons) + h.name, cur = shapes.get(h.id);
        if (cur && cur.sig === sig) return;
        if (cur) cur.path.remove();
        var path = map.addPolygon("hazards", h.polygons, "hz-shape is-clickable hz-" + hazardClass(h.level));
        path.setAttribute("tabindex", "0"); path.setAttribute("role", "button");
        path.setAttribute("aria-label", h.name + ", " + hazardInfo(h.level).label + " hazard");
        path.addEventListener("click", function () { select("hazards", h.id, { from: "map" }); });
        path.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select("hazards", h.id, { from: "map" }); } });
        shapes.set(h.id, { path: path, sig: sig });
      });
      shapes.forEach(function (v, key) { if (!keep.has(key)) { v.path.remove(); shapes.delete(key); } });
    } else {
      var store = markers[id], wanted = new Set();
      items.forEach(function (it) {
        var spec = l.marker(it);
        if (!spec) return;
        wanted.add(it.id);
        var sig = it.lat + "," + it.lng + "|" + JSON.stringify(spec);
        var cur = store.get(it.id);
        if (cur && cur.sig === sig) { cur.marker.el.style.zIndex = zFor(l, spec.z); return; }
        if (cur) map.removeMarker(cur.marker);
        var node = markerNode(l, it, spec);
        store.set(it.id, { marker: map.addMarker(it.lat, it.lng, node, zFor(l, spec.z)), sig: sig, node: node, z: spec.z });
      });
      store.forEach(function (v, key) { if (!wanted.has(key)) { map.removeMarker(v.marker); store.delete(key); } });
    }
    if (id === "barangays") {
      H.map.barangayPaths.forEach(function (path) { path.classList.toggle("is-clickable", show); });
      map.el.classList.toggle("show-barangay-layer", show);
    }
    H.map.setDataCredits(LAYERS.filter(function (x) { return x.source && visible(x.id); }).map(function (x) { return x.short + " data: " + x.source; }));
    highlight();
  }

  function cityItem(name) { return H.data.items("barangays").find(function (b) { return b.type === "city" && b.city === name; }); }

  function highlight() {
    var sel = state.selected;
    LAYERS.forEach(function (l) {
      if (!l.geo || l.id === "hazards") return;
      markers[l.id].forEach(function (v, key) {
        var on = !!sel && sel.layer === l.id && sel.id === key;
        v.node.classList.toggle("is-selected", on);
        v.marker.el.style.zIndex = on ? 5000 : zFor(l, v.z);
      });
    });
    shapes.forEach(function (v, key) { v.path.classList.toggle("is-selected", !!sel && sel.layer === "hazards" && sel.id === key); });
    H.map.barangayPaths.forEach(function (path) { path.classList.remove("is-selected"); });
    /* The selected barangay or city; otherwise the city chosen in the city filter. */
    var city = state.active === "barangays" ? filterValue(byId.barangays) : "all";
    var it = sel && sel.layer === "barangays" ? H.data.find("barangays", sel.id) : city !== "all" ? cityItem(city) : null;
    if (it) {
        if (it.type === "city") {
          H.map.barangayPaths.forEach(function (path, code) { if (code.indexOf(it.pcode) === 0) path.classList.add("is-selected"); });
        } else if (H.map.barangayPath(it.pcode)) H.map.barangayPath(it.pcode).classList.add("is-selected");
    }
  }

  function focusOnMap(l, item) {
    var map = H.map.engine;
    if (!l.geo || !map) return;
    if (l.id !== "barangays" && !hasPoint(item)) return;
    if (l.id === "hazards") { map.fitBounds(item.bounds, { maxZoom: 15.5, padding: 50 }); return; }
    if (l.id === "barangays") {
      var f = H.map.boundary(), pts = [];
      if (f) f.features.forEach(function (ft) {
        var code = ft.props.ADM4_PCODE || ft.props.pcode || "";
        if (item.pcode && (item.type === "city" ? code.indexOf(item.pcode) === 0 : code === item.pcode)) ft.polygons.forEach(function (p) { pts = pts.concat(p[0]); });
      });
      if (pts.length) { map.fitBounds(U.boundsOf(pts), { maxZoom: 15, padding: 40 }); return; }
    }
    var z = l.id === "earthquakes" ? Math.max(8, Math.min(map.z, 11)) : Math.max(map.z, 15);
    map.flyTo(item.lat, item.lng, z);
  }

  function popup(l, item) {
    var map = H.map.engine;
    map.closePopup(true);
    if (!l.geo || !hasPoint(item) || document.documentElement.dataset.mode !== "desktop") return;
    if (item.type === "city" && l.id === "barangays") return; /* a popup would cover the highlighted city */
    var c = l.card(item), node = document.createElement("div");
    node.className = "popup";
    node.innerHTML = '<button type="button" class="popup__close" aria-label="Close popup">' + U.icon("close") + "</button>" +
      '<p class="popup__kicker">' + esc(l.short) + "</p><h3>" + esc(c.title) + "</h3>" +
      "<p>" + esc(c.sub || "") + '</p><div class="chips">' + c.chips + "</div>" +
      (l.source ? '<p class="popup__source">Data Source: ' + esc(l.source) + "</p>" : "");
    node.querySelector(".popup__close").addEventListener("click", function () { map.closePopup(); });
    map.openPopup(item.lat, item.lng, node, l.id === "hazards" ? 4 : l.id === "earthquakes" ? 16 : 40);
  }

  /* ---------- Selection ---------- */
  function select(layerId, itemId, opts) {
    opts = opts || {};
    var l = byId[layerId], item = H.data.find(layerId, itemId);
    if (!l || !item) return;
    if (!state.selected && state.active === layerId) state.scroll[layerId] = els.body.scrollTop;
    if (state.active !== layerId) activate(layerId, { keepView: true, silentRoute: true });
    if (l.geo && !visible(layerId)) { state.off = null; syncLayer(layerId); renderNav(); }
    if (l.geo && !matchesFilter(l, item)) { state.filters[layerId] = "all"; syncLayer(layerId); }
    state.selected = { layer: layerId, id: itemId };
    renderPanel();
    els.body.scrollTop = 0;
    highlight();
    bus.emit("select", { layer: layerId, id: itemId, from: opts.from });
    /* Let the layout settle (bottom sheet height) before moving the camera. */
    requestAnimationFrame(function () {
      if (!state.selected || state.selected.id !== itemId) return;
      if (opts.from !== "map" || document.documentElement.dataset.mode !== "desktop") focusOnMap(l, item);
      else if (l.id !== "hazards" && hasPoint(item)) ensureVisible(item);
      popup(l, item);
    });
  }
  function ensureVisible(item) {
    var map = H.map.engine, p = map.toScreen(item.lat, item.lng);
    if (p.x < 140 || p.x > map.w - 140 || p.y < 150 || p.y > map.h - 30) map.flyTo(item.lat, item.lng, map.z, { duration: 400 });
  }
  function clearSelection(opts) {
    if (!state.selected) return;
    var layer = state.selected.layer;
    state.selected = null;
    H.map.engine.closePopup(true);
    renderPanel();
    els.body.scrollTop = state.scroll[layer] || 0;
    highlight();
    if (!opts || !opts.silent) bus.emit("deselect", layer);
  }

  function activate(id, opts) {
    opts = opts || {};
    if (!byId[id]) id = "alerts";
    var changed = state.active !== id;
    if (changed && !state.selected) state.scroll[state.active] = els.body.scrollTop;
    var previous = state.active;
    state.active = id;
    if (changed) { state.selected = null; H.map.engine.closePopup(true); }
    state.off = null;
    save();
    LAYERS.forEach(function (l) { syncLayer(l.id); });
    H.map.updateLimits();
    renderNav();
    renderPanel();
    if (changed) {
      els.body.scrollTop = state.scroll[id] || 0;
      els.body.classList.remove("fade-in"); void els.body.offsetWidth; els.body.classList.add("fade-in");
      /* Earthquakes happen outside the area: frame the listed events together with it. */
      if (id === "earthquakes" && !opts.keepView) requestAnimationFrame(function () { if (state.active === id && !state.selected) fitResults(); });
      /* Returning from the wide earthquake view: bring the monitoring area back. */
      if (previous === "earthquakes" && !opts.keepView) H.map.fitArea(true);
    }
    bus.emit("activate", { id: id, silentRoute: opts.silentRoute });
  }

  function setEnabled(id, on) {
    state.enabled[id] = !!on;
    if (state.active === id) state.off = on ? null : id;
    save();
    if (!on && state.selected && state.selected.layer === id) H.map.engine.closePopup(true);
    syncLayer(id);
    renderNav();
    if (state.active === id) renderPanelHead();
  }

  /* ---------- Navigation lists (sidebar and mobile sheet) ---------- */
  function countFor(l) {
    if (l.id === "alerts") return H.data.items("alerts").filter(isActiveAlert).length;
    if (l.id === "earthquakes") return filtered(l, false).length;
    return H.data.items(l.id).length;
  }
  function buildNav() {
    U.$$("[data-layer-nav]").forEach(function (nav) {
      nav.innerHTML = LAYERS.map(function (l) {
        return '<li class="layer" data-id="' + l.id + '">' +
          '<button type="button" class="layer__main" data-open="' + l.id + '">' +
          '<span class="layer__icon">' + U.icon(l.icon) + "</span>" +
          '<span class="layer__text"><span class="layer__name">' + esc(l.name) + "</span></span>" +
          '<span class="layer__count"></span></button>' +
          '<label class="switch" title="Show on map"><input type="checkbox" data-toggle="' + l.id + '" aria-label="Show ' + esc(l.name) + ' on the map"><span></span></label></li>';
      }).join("");
      nav.addEventListener("click", function (e) {
        var b = e.target.closest("[data-open]");
        if (b) bus.emit("navigate", b.dataset.open);
      });
      nav.addEventListener("change", function (e) {
        if (e.target.dataset.toggle) setEnabled(e.target.dataset.toggle, e.target.checked);
      });
    });
  }
  function renderNav() {
    U.$$("[data-layer-nav] .layer").forEach(function (li) {
      var l = byId[li.dataset.id], s = H.data.get(l.id);
      li.classList.toggle("is-active", state.active === l.id);
      li.querySelector(".layer__main").setAttribute("aria-current", state.active === l.id ? "true" : "false");
      var count = li.querySelector(".layer__count");
      count.textContent = s && s.lastSuccess ? countFor(l) : s && s.error ? "!" : "…";
      count.classList.toggle("is-alert", l.id === "alerts" && countFor(l) > 0);
      var box = li.querySelector("input"); if (box) box.checked = visible(l.id);
    });
  }

  /* ---------- Information panel ---------- */
  function statusLine(l) {
    var s = H.data.get(l.id);
    if (!s) return "";
    if (s.loading && !s.lastSuccess) return '<span class="spin" aria-hidden="true"></span> Loading…';
    var parts = [];
    if (s.partial) parts.push('<span class="txt-bad">A file could not be read (' + esc(s.error) + ")</span>");
    else if (s.error) parts.push('<span class="txt-bad">' + (s.lastSuccess ? "Update failed — showing earlier data" : "Not loaded") + "</span>");
    if (s.lastSuccess) parts.push('Checked <b data-ago="' + s.lastSuccess.getTime() + '">' + U.ago(s.lastSuccess) + "</b>");
    var iv = H.data.interval(l.id);
    parts.push(iv ? "auto every " + (iv >= 60 ? iv / 60 + " min" : iv + " s") : "auto refresh off");
    if (H.data.isSnapshot(l.id)) {
      var gen = new Date(s.meta.generated_at);
      parts.push('<span class="txt-warn">Saved snapshot, not live · generated ' + esc(U.dateTime(gen)) + "</span>");
    } else if (s.meta && s.meta.updated) parts.push("data dated " + esc(U.formatDate(s.meta.updated)));
    if (s.meta && s.meta.verified === false) parts.push('<span class="txt-warn">Not yet verified</span>');
    if (s.skipped) parts.push('<span class="txt-warn">' + s.skipped + " invalid entr" + (s.skipped === 1 ? "y" : "ies") + " skipped</span>");
    return parts.join(" · ");
  }

  function renderPanelHead() {
    var l = byId[state.active], s = H.data.get(l.id);
    var n = s && s.lastSuccess ? filtered(l, true).length : 0;
    els.icon.innerHTML = U.icon(l.icon);
    els.panel.dataset.layer = l.id;
    els.title.textContent = l.name;
    els.count.textContent = s && s.lastSuccess ? n + " " + l.unit + (n === 1 ? "" : "s") : "";
    els.source.hidden = !l.source;
    els.source.textContent = l.source ? "Data Source: " + l.source : "";
    els.refresh.classList.toggle("is-spinning", !!(s && s.loading));
    els.status.innerHTML = statusLine(l);
    els.hidden.hidden = !(l.geo && !visible(l.id));
  }

  var lastToolbar = "";
  function renderToolbar() {
    var l = byId[state.active];
    var opts = filterOptions(l);
    var sig = l.id + JSON.stringify(opts);
    if (sig !== lastToolbar) {
      lastToolbar = sig;
      els.filters.innerHTML = opts.map(function (o) { return '<button type="button" data-filter="' + esc(o[0]) + '">' + esc(o[1]) + "</button>"; }).join("");
      els.search.value = state.search[l.id] || "";
      els.search.placeholder = "Search " + l.short.toLowerCase() + "…";
      els.fit.hidden = l.id !== "earthquakes";
    }
    U.$$("button", els.filters).forEach(function (b) {
      var on = b.dataset.filter === filterValue(l);
      b.classList.toggle("is-on", on); b.setAttribute("aria-pressed", String(on));
    });
  }

  var lastBody = "";
  function setBody(html) { if (html !== lastBody) { els.body.innerHTML = html; lastBody = html; return true; } return false; }

  function empty(title, text, retry) {
    return '<div class="empty"><h3>' + esc(title) + "</h3><p>" + esc(text) + "</p>" + (retry ? '<button type="button" class="btn" data-retry>Try again</button>' : "") + "</div>";
  }

  function renderPanel() {
    if (!els.body) return;
    var l = byId[state.active], s = H.data.get(l.id);
    renderPanelHead();
    var sel = state.selected && state.selected.layer === l.id ? H.data.find(l.id, state.selected.id) : null;
    if (state.selected && !sel && s && s.lastSuccess) { state.selected = null; H.map.engine.closePopup(true); }
    els.panel.classList.toggle("has-detail", !!sel);
    if (sel) {
      var d = l.detail(sel);
      setBody('<article class="detail"><div class="detail__bar"><button type="button" class="btn btn--ghost" data-back>' + U.icon("back") + "Back to list</button>" +
        (l.geo && (l.id === "barangays" || hasPoint(sel)) ? '<button type="button" class="btn" data-locate>' + U.icon("map") + "Show on map</button>" : "") + (d.actions || "") + "</div>" +
        '<p class="detail__kicker">' + esc(d.kicker) + "</p><h3>" + esc(d.title) + '</h3><div class="chips">' + d.chips + "</div>" +
        d.body + (d.note ? '<p class="note">' + esc(d.note) + "</p>" : "") + "</article>");
      return;
    }
    renderToolbar();
    if (!s || (!s.lastSuccess && !s.error)) { setBody('<div class="cards" aria-busy="true">' + new Array(4).join('<div class="skeleton"></div>') + "</div>"); return; }
    if (!s.lastSuccess) { setBody(empty("Could not load " + l.name, s.error, true)); return; }
    var items = filtered(l, true);
    if (!items.length) {
      var none = !s.items.length;
      setBody(empty(none ? "No entries yet" : "Nothing matches", none ? "This data source is currently empty." : "Try a different filter or search term.", false));
      return;
    }
    var limit = state.limit[l.id] || PAGE;
    var legend = l.id === "hazards" ? '<ul class="legend" aria-label="Hazard level colours">' + ["very-high", "high", "moderate", "low"].map(function (k) { return '<li><span class="swatch hz-' + k + '"></span>' + HAZARD[k].label + "</li>"; }).join("") + "</ul>"
      : l.id === "earthquakes" ? '<ul class="legend" aria-label="Magnitude colours">' + [["m1", "< 2"], ["m2", "2–3.9"], ["m4", "4–4.9"], ["m5", "5–5.9"], ["m6", "6+"]].map(function (k) { return '<li><span class="swatch mag--' + k[0] + '"></span>M ' + k[1] + "</li>"; }).join("") + "</ul>" : "";
    var html = legend + '<ul class="cards">' + items.slice(0, limit).map(function (it) {
      var c = l.card(it);
      return '<li><button type="button" class="card ' + (c.cls || "") + '" data-item="' + esc(it.id) + '"><span class="card__badge">' + c.badge + "</span>" +
        '<span class="card__body"><span class="card__title">' + esc(c.title) + "</span>" +
        (c.sub ? '<span class="card__sub">' + esc(c.sub) + "</span>" : "") +
        (c.chips ? '<span class="chips">' + c.chips + "</span>" : "") +
        (c.meta ? '<span class="card__meta">' + esc(c.meta) + "</span>" : "") + "</span></button></li>";
    }).join("") + "</ul>" +
      (items.length > limit ? '<button type="button" class="btn btn--ghost more" data-more>Show more (' + (items.length - limit) + " remaining)</button>" : "");
    var top = els.body.scrollTop;
    if (setBody(html)) els.body.scrollTop = top;
  }

  function init() {
    ["panel", "panelIcon", "panelTitle", "panelCount", "panelSource", "panelRefresh", "panelStatus", "panelHidden", "panelFilters", "panelSearch", "panelFit", "panelBody"].forEach(function (id) {
      els[id === "panel" ? "panel" : id.replace(/^panel/, "").toLowerCase()] = document.getElementById(id);
    });
    var saved = U.store.get(STORE, null);
    /* Filters are remembered; the open and switched-on layers start from the defaults. */
    if (saved) { state.filters = saved.filters || {}; delete state.filters.barangays; }
    buildNav();

    els.filters.addEventListener("click", function (e) {
      var b = e.target.closest("[data-filter]"); if (!b) return;
      var l = byId[state.active];
      state.filters[l.id] = b.dataset.filter; state.limit[l.id] = PAGE; save();
      syncLayer(l.id); renderNav(); renderPanel(); els.body.scrollTop = 0;
      if (l.id === "earthquakes") fitResults();
      /* Choosing a city highlights its whole area and lists the contacts of all its barangays. */
      if (l.id === "barangays") {
        var city = b.dataset.filter === "all" ? null : cityItem(b.dataset.filter);
        if (city) select("barangays", city.id, { from: "filter" }); else H.map.fitArea(true);
      }
    });
    els.search.addEventListener("input", U.debounce(function () {
      var l = byId[state.active];
      state.search[l.id] = els.search.value; state.limit[l.id] = PAGE;
      renderPanel(); els.body.scrollTop = 0;
    }, 160));
    els.body.addEventListener("click", function (e) {
      var item = e.target.closest("[data-item]");
      if (item) return select(state.active, item.dataset.item, { from: "list" });
      if (e.target.closest("[data-back]")) return clearSelection();
      if (e.target.closest("[data-locate]") && state.selected) {
        var l = byId[state.selected.layer], it = H.data.find(l.id, state.selected.id);
        if (it) { bus.emit("locate", l.id); requestAnimationFrame(function () { focusOnMap(l, it); popup(l, it); }); }
        return;
      }
      if (e.target.closest("[data-more]")) { state.limit[state.active] = (state.limit[state.active] || PAGE) + PAGE; renderPanel(); }
      if (e.target.closest("[data-retry]")) H.data.load(state.active);
    });
    els.refresh.addEventListener("click", function () { H.data.load(state.active); });
    els.fit.addEventListener("click", function () { bus.emit("locate", "earthquakes"); requestAnimationFrame(fitResults); });
    document.getElementById("panelShow").addEventListener("click", function () { state.off = null; syncLayer(state.active); renderNav(); renderPanelHead(); });

    H.map.on("boundary", function () {
      H.map.barangayPaths.forEach(function (path, code) {
        path.addEventListener("click", function () {
          if (!visible("barangays")) return;
          var it = H.data.items("barangays").find(function (b) { return b.pcode === code && b.type === "barangay"; });
          if (it) select("barangays", it.id, { from: "map" });
        });
      });
      LAYERS.forEach(function (l) { syncLayer(l.id); });
      renderNav(); renderPanel();
    });
    H.map.engine.on("popupclose", function () { /* detail stays open in the panel */ });

    H.data.on("change", function (ev) {
      syncLayer(ev.key); renderNav();
      if (ev.key === state.active) {
        renderPanel();
        if (!ev.initial && !state.selected) { els.body.classList.remove("flash"); void els.body.offsetWidth; els.body.classList.add("flash"); }
      }
    });
    H.data.on("status", function (key) {
      if (key !== state.active) { renderNav(); return; }
      var s = H.data.get(key);
      if (!s.lastSuccess) renderPanel(); else renderPanelHead();
      renderNav();
    });
    H.settings.on("change", function (ev) { if (ev.section === "refresh") renderPanelHead(); });
    document.documentElement.addEventListener("modechange", function () { H.map.engine.closePopup(true); });
    setInterval(function () {
      U.$$("[data-ago]").forEach(function (n) { n.textContent = U.ago(new Date(Number(n.dataset.ago))); });
    }, 5000);
  }

  function fitResults() {
    var items = filtered(byId.earthquakes, false);
    if (!items.length) return;
    var pts = items.map(function (q) { return [q.lng, q.lat]; });
    var b = H.map.boundary();
    if (b) pts.push([b.bounds.west, b.bounds.south], [b.bounds.east, b.bounds.north]);
    H.map.updateLimits();
    H.map.engine.fitBounds(U.boundsOf(pts), { maxZoom: 11, padding: 30 });
  }

  H.layers = {
    list: LAYERS, get: function (id) { return byId[id]; }, on: bus.on,
    init: init, activate: activate, select: select, clearSelection: clearSelection, setEnabled: setEnabled,
    active: function () { return state.active; }, selected: function () { return state.selected; },
    isActiveAlert: isActiveAlert, quakeDistance: quakeDistance, sync: syncLayer, render: renderPanel, fitResults: fitResults
  };
})();
