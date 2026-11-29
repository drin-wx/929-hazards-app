/* 929 Hazard — map setup: basemap styles, monitoring boundary, controls and map preferences. */
(function () {
  "use strict";
  var H = window.H, U = H.util;
  var map, config, boundary = null, barangayPaths = new Map(), nodes = {};
  var tileOk = 0, tileFail = 0;
  var baseCredits = [], dataCredits = [];
  var bus = U.emitter();

  function geometries(geo) {
    var features = geo.type === "FeatureCollection" ? geo.features : geo.type === "Feature" ? [geo] : [{ geometry: geo, properties: {} }];
    return features.filter(function (f) { return f && f.geometry && /Polygon$/.test(f.geometry.type); }).map(function (f) {
      return { props: f.properties || {}, polygons: f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates };
    });
  }

  /* Outer outline of adjoining polygons: an edge shared by two polygons is interior
     and cancels out; the edges used once are chained back into rings. */
  function outline(features) {
    var edges = new Map();
    function key(p) { return p[0].toFixed(6) + "," + p[1].toFixed(6); }
    features.forEach(function (f) {
      f.polygons.forEach(function (poly) {
        poly.forEach(function (ring) {
          for (var i = 1; i < ring.length; i++) {
            var a = key(ring[i - 1]), b = key(ring[i]);
            if (a === b) continue;
            var k = a < b ? a + "|" + b : b + "|" + a;
            var e = edges.get(k);
            if (e) e.n++; else edges.set(k, { n: 1, a: a, b: b, pa: ring[i - 1], pb: ring[i] });
          }
        });
      });
    });
    var adj = new Map(), outer = [];
    edges.forEach(function (e) {
      if (e.n % 2 === 0) return;
      outer.push(e);
      [e.a, e.b].forEach(function (k) { if (!adj.has(k)) adj.set(k, []); adj.get(k).push(e); });
    });
    var rings = [];
    outer.forEach(function (start) {
      if (start.used) return;
      start.used = true;
      var ring = [start.pa, start.pb], at = start.b;
      while (at !== start.a) {
        var next = (adj.get(at) || []).find(function (e) { return !e.used; });
        if (!next) break;
        next.used = true;
        if (next.a === at) { ring.push(next.pb); at = next.b; } else { ring.push(next.pa); at = next.a; }
      }
      if (ring.length >= 4) rings.push(ring);
    });
    return rings;
  }

  function insideRing(lng, lat, ring) {
    var inside = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var a = ring[i], b = ring[j];
      if ((a[1] > lat) !== (b[1] > lat) && lng < ((b[0] - a[0]) * (lat - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
    return inside;
  }

  function drawBoundary(geo) {
    var features = geometries(geo);
    if (!features.length) throw new Error("The GeoJSON contains no polygons.");
    var rings = outline(features), all = [];
    features.forEach(function (f) { f.polygons.forEach(function (p) { p[0].forEach(function (c) { all.push(c); }); }); });
    boundary = { features: features, rings: rings, bounds: U.boundsOf(all) };

    /* Dim everything outside the monitoring area (evenodd hole). */
    var b = boundary.bounds;
    var big = [[b.west - 25, b.south - 20], [b.east + 25, b.south - 20], [b.east + 25, b.north + 20], [b.west - 25, b.north + 20], [b.west - 25, b.south - 20]];
    nodes.mask = map.addPolygon("mask", [[big].concat(rings)], "bnd-mask");
    features.forEach(function (f) {
      var code = f.props.ADM4_PCODE || f.props.pcode || "";
      var path = map.addPolygon("barangay", f.polygons, "bnd-barangay");
      if (code) { path.dataset.pcode = code; barangayPaths.set(code, path); }
    });
    var asPolys = rings.map(function (r) { return [r]; });
    nodes.casing = map.addPolygon("boundary", asPolys, "bnd-casing");
    nodes.line = map.addPolygon("boundary", asPolys, "bnd-line");
  }

  function applyPreferences(prev) {
    var s = H.settings.get().map;
    if (!prev || prev.style !== s.style) setStyle(s.style);
    map.animate = s.animations && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var root = map.el;
    root.classList.toggle("hide-boundary", !s.boundary);
    root.classList.toggle("hide-mask", !s.boundary || !s.dimOutside);
    root.classList.toggle("hide-brgy-lines", !s.boundary || !s.barangayLines);
    root.classList.toggle("hide-labels", !s.labels);
    document.getElementById("zoomButtons").hidden = !s.zoomButtons;
    document.getElementById("scaleBar").hidden = !s.scaleBar;
    updateLimits();
  }

  /* "Keep focus on the area": stop users drifting away. Relaxed on the earthquake layer. */
  function updateLimits() {
    if (!boundary) return;
    var s = H.settings.get().map;
    var quake = H.layers && H.layers.active() === "earthquakes";
    if (!s.lockToArea || quake) { map.setLimits(null); return; }
    var b = boundary.bounds, mx = (b.east - b.west) * 0.35, my = (b.north - b.south) * 0.35;
    var saved = map.inset; map.inset = { top: 0, right: 0, bottom: 0, left: 0 };
    var fit = map.zoomForBounds(b, 12);
    map.inset = saved;
    map.setLimits({ west: b.west - mx, east: b.east + mx, south: b.south - my, north: b.north + my, minZoom: fit - 1.6 });
  }

  function setStyle(name) {
    var styles = config.map.styles;
    var def = styles[name] || styles.dark;
    tileOk = tileFail = 0;
    document.getElementById("tileWarning").hidden = true;
    map.el.dataset.style = styles[name] ? name : "dark";
    map.setBasemap(def.layers.map(function (l) { return Object.assign({ key: config.map.cartoApiKey }, l); }));
    baseCredits = (def.attribution || []).map(function (a) {
      return '<a href="' + U.esc(a.url) + '" target="_blank" rel="noopener">' + U.esc(a.text) + "</a>";
    });
    renderCredits();
  }
  /* Basemap credits plus the data sources of the layers currently on the map. */
  function renderCredits() {
    document.getElementById("attribution").innerHTML = baseCredits.concat(dataCredits.map(function (t) { return "<span>" + U.esc(t) + "</span>"; })).join(" · ");
  }

  function updateScale() {
    var c = map.getCenter();
    var mpp = (40075016.686 * Math.cos((c.lat * Math.PI) / 180)) / map.worldSize();
    var target = mpp * 90, pow = Math.pow(10, Math.floor(Math.log10(target)));
    var nice = [5, 2, 1].map(function (n) { return n * pow; }).find(function (n) { return n <= target; }) || pow;
    var bar = document.getElementById("scaleBar");
    bar.style.width = Math.round(nice / mpp) + "px";
    bar.textContent = nice >= 1000 ? nice / 1000 + " km" : nice + " m";
  }

  function loadBoundary() {
    var warn = document.getElementById("boundaryWarning");
    warn.hidden = true;
    return H.data.fetchJson(config.map.boundaryUrl).then(function (res) {
      drawBoundary(res.json);
      applyPreferences(H.settings.get().map);
      H.map.fitArea(false);
      bus.emit("boundary", boundary);
    }).catch(function (e) {
      console.error("[929 Hazard] boundary:", e);
      warn.hidden = false;
    });
  }

  H.map = {
    on: bus.on,
    init: function (cfg) {
      config = cfg;
      map = new H.MapEngine(document.getElementById("map"), { lat: 14.25, lng: 121.11, zoom: 11, minZoom: 5, maxZoom: 19 });
      H.map.engine = map;

      var scaleQueued = false, zoomClass = "";
      map.on("move", function () {
        var cls = map.z >= 13.4 ? "z-near" : map.z >= 12.1 ? "z-mid" : map.z >= 8.5 ? "z-far" : "z-wide";
        if (cls !== zoomClass) {
          map.el.classList.remove("z-near", "z-mid", "z-far", "z-wide");
          map.el.classList.add(cls); if (cls === "z-wide") map.el.classList.add("z-far");
          zoomClass = cls;
        }
        if (!scaleQueued) { scaleQueued = true; setTimeout(function () { scaleQueued = false; updateScale(); }, 120); }
      });
      map.on("tile", function (ok) {
        if (ok) tileOk++; else tileFail++;
        document.getElementById("tileWarning").hidden = !(tileFail >= 4 && tileFail > tileOk);
      });
      map.on("resize", U.debounce(updateLimits, 150));
      window.addEventListener("online", function () { setStyle(H.settings.get().map.style); });

      document.getElementById("zoomIn").addEventListener("click", function () { map.zoomBy(1); });
      document.getElementById("zoomOut").addEventListener("click", function () { map.zoomBy(-1); });
      document.getElementById("fitArea").addEventListener("click", function () { H.map.fitArea(true); });
      document.getElementById("boundaryRetry").addEventListener("click", loadBoundary);
      document.getElementById("tileRetry").addEventListener("click", function () { setStyle(H.settings.get().map.style); });

      applyPreferences(null);
      H.settings.on("change", function (ev) { if (ev.section === "map") applyPreferences(ev.previous.map); });
      return loadBoundary();
    },
    fitArea: function (animate) {
      if (!boundary) return;
      map.closePopup();
      updateLimits();
      map.fitBounds(boundary.bounds, { animate: animate !== false, padding: Math.min(map.w, map.h) < 420 ? 14 : 30 });
    },
    updateLimits: updateLimits,
    setDataCredits: function (list) {
      if (list.join() === dataCredits.join()) return;
      dataCredits = list; renderCredits();
    },
    boundary: function () { return boundary; },
    inArea: function (lat, lng) { return !!boundary && boundary.rings.some(function (r) { return insideRing(lng, lat, r); }); },
    areaCenter: function () {
      if (!boundary) return { lat: 14.25, lng: 121.11 };
      var b = boundary.bounds;
      return { lat: (b.north + b.south) / 2, lng: (b.east + b.west) / 2 };
    },
    barangayPath: function (pcode) { return barangayPaths.get(pcode) || null; },
    barangayPaths: barangayPaths
  };
})();
