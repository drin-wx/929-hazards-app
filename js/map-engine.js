/* 929 Hazard — thin adapter over Leaflet 1.9 (assets/vendor/leaflet).
   The rest of the app talks only to this file, so the map library can be changed here. */
(function () {
  "use strict";
  var H = window.H, L = window.L;
  var BLANK = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
  /* stacking order of the vector groups (tiles are 200, markers 600, popups 700) */
  var PANES = { mask: 310, barangay: 320, hazards: 330, boundary: 340 };

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  function MapEngine(container, opts) {
    var self = this;
    this.el = container;
    this.baseMinZoom = opts.minZoom || 5;
    this.maxZoom = opts.maxZoom || 19;
    this.animate = true;
    this.limits = null;
    this.lastFit = null;
    this.inset = { top: 0, right: 0, bottom: 0, left: 0 };
    this.events = H.util.emitter(); this.on = this.events.on; this.emit = this.events.emit;

    var map = (this.map = L.map(container, {
      center: [opts.lat, opts.lng], zoom: opts.zoom, minZoom: this.baseMinZoom, maxZoom: this.maxZoom,
      zoomControl: false, attributionControl: false, zoomSnap: 0.25, zoomDelta: 1, wheelPxPerZoomLevel: 100
    }));
    this.renderers = {};
    Object.keys(PANES).forEach(function (name) {
      var pane = map.createPane("hz-" + name);
      pane.style.zIndex = PANES[name];
      self.renderers[name] = L.svg({ pane: "hz-" + name, padding: 0.4 });
    });
    this.base = null;
    this.popup = null;

    container.setAttribute("aria-label", "Interactive map. Use arrow keys to pan, plus and minus to zoom.");
    /* A drag that ends on a feature must not count as a click on it. */
    container.addEventListener("click", function (e) {
      if (e.detail !== 0 && map.dragging && map.dragging.moved && map.dragging.moved()) e.stopPropagation();
    }, true);

    map.on("move zoom", function () { self.emit("move"); });
    map.on("click", function (e) { self.emit("click", e); });
    map.on("popupclose", function (e) {
      if (self.popup === e.popup) { self.popup = null; self.emit("popupclose"); }
    });
    map.on("dragstart", function () { self.lastFit = null; });
    ["wheel", "dblclick", "touchstart", "keydown"].forEach(function (type) {
      container.addEventListener(type, function (e) {
        if (type !== "touchstart" || (e.touches && e.touches.length > 1)) self.lastFit = null;
      }, { passive: true });
    });
    map.on("moveend", function () { self.keepInside(); self.emit("moveend"); });

    var timer = 0;
    function resized() {
      if (!container.clientWidth || !container.clientHeight) return;
      var before = map.getSize();
      if (before.x === container.clientWidth && before.y === container.clientHeight) return;
      map.invalidateSize({ animate: false });
      clearTimeout(timer);
      timer = setTimeout(function () {
        self.emit("resize");
        if (self.lastFit) self.fitBounds(self.lastFit.bounds, Object.assign({}, self.lastFit.opts, { animate: false }));
      }, 120);
    }
    if ("ResizeObserver" in window) new ResizeObserver(resized).observe(container);
    window.addEventListener("resize", resized);
    this.emit("move");
  }

  Object.defineProperty(MapEngine.prototype, "z", { get: function () { return this.map.getZoom(); } });
  Object.defineProperty(MapEngine.prototype, "w", { get: function () { return this.map.getSize().x; } });
  Object.defineProperty(MapEngine.prototype, "h", { get: function () { return this.map.getSize().y; } });

  MapEngine.prototype.worldSize = function () { return 256 * Math.pow(2, this.z); };
  MapEngine.prototype.getCenter = function () { return this.map.getCenter(); };
  MapEngine.prototype.toScreen = function (lat, lng) { return this.map.latLngToContainerPoint([lat, lng]); };
  MapEngine.prototype.moving = function () { return this.animate && !document.hidden; };

  /* ---------- Basemap: new style fades in over the old one ---------- */
  MapEngine.prototype.setBasemap = function (defs) {
    var self = this, map = this.map, old = this.base;
    var generation = (this.generation = (this.generation || 0) + 1);
    var layers = defs.map(function (d, i) {
      var layer = L.tileLayer(d.url.replace("{key}", encodeURIComponent(d.key || "")), {
        subdomains: "abcd", maxZoom: self.maxZoom, maxNativeZoom: d.maxNativeZoom || 19, errorTileUrl: BLANK,
        referrerPolicy: "strict-origin-when-cross-origin", zIndex: generation * 10 + i, className: "hz-tile"
      });
      layer.on("tileload", function (e) { if (e.tile.src !== BLANK) self.emit("tile", true); });
      layer.on("tileerror", function () { self.emit("tile", false); });
      layer.addTo(map);
      return layer;
    });
    this.base = layers;
    if (!old) return;
    var done = false;
    function drop() { if (done) return; done = true; setTimeout(function () { old.forEach(function (l) { l.remove(); }); }, 320); }
    layers[0].once("load", drop);
    setTimeout(drop, 2500);
  };

  /* ---------- Polygons: polygons = [[ring, hole...], ...] with [lng,lat] positions ---------- */
  MapEngine.prototype.addPolygon = function (group, polygons, cls) {
    var latlngs = polygons.map(function (poly) {
      return poly.map(function (ring) { return ring.map(function (p) { return [p[1], p[0]]; }); });
    });
    var shape = L.polygon(latlngs, {
      pane: "hz-" + group, renderer: this.renderers[group], className: cls || "",
      interactive: /is-clickable|bnd-barangay/.test(cls || ""), bubblingMouseEvents: false, smoothFactor: 1.2,
      noClip: true /* clipping leaves visible seams along the clip box during camera moves */
    }).addTo(this.map);
    var path = shape.getElement();
    path.remove = function () { shape.remove(); };
    path.shape = shape;
    return path;
  };

  /* ---------- Markers (HTML/SVG nodes) ---------- */
  MapEngine.prototype.addMarker = function (lat, lng, node, z) {
    var marker = L.marker([lat, lng], {
      icon: L.divIcon({ className: "mx-marker", html: node, iconSize: [0, 0] }),
      keyboard: false, zIndexOffset: (z || 0) * 1000
    }).addTo(this.map);
    var style = {};
    Object.defineProperty(style, "zIndex", { set: function (v) { marker.setZIndexOffset(v * 1000); } });
    return { marker: marker, el: { style: style } };
  };
  MapEngine.prototype.removeMarker = function (mk) { mk.marker.remove(); };

  /* ---------- Popup ---------- */
  MapEngine.prototype.openPopup = function (lat, lng, node, offsetY) {
    this.closePopup(true);
    var popup = L.popup({ closeButton: false, autoPan: false, className: "hz-popup", offset: [0, -(offsetY || 0)], maxWidth: 290, minWidth: 220 })
      .setLatLng([lat, lng]).setContent(node);
    this.popup = popup;
    popup.openOn(this.map);
  };
  MapEngine.prototype.closePopup = function (silent) {
    var popup = this.popup;
    if (!popup) return;
    this.popup = null;
    this.map.closePopup(popup);
    if (!silent) this.emit("popupclose");
  };

  /* ---------- Camera ---------- */
  MapEngine.prototype.minAllowed = function () { return this.limits ? Math.max(this.baseMinZoom, this.limits.minZoom) : this.baseMinZoom; };
  MapEngine.prototype.setLimits = function (bounds) {
    this.limits = bounds ? Object.assign({}, bounds, { minZoom: Math.floor(bounds.minZoom * 4) / 4 }) : null;
    this.applyMinZoom();
    this.keepInside(true);
  };
  /* Leaflet's setMinZoom starts its own zoom animation, which would override a camera move
     requested right after it. Apply the limit instantly instead. */
  MapEngine.prototype.applyMinZoom = function () {
    var map = this.map, min = this.minAllowed();
    map.options.minZoom = min;
    if (map.getZoom() < min) map.setView(map.getCenter(), min, { animate: false });
  };
  /* Keeps the view centre inside the allowed box. */
  MapEngine.prototype.keepInside = function (instant) {
    var b = this.limits;
    if (!b || this.correcting) return;
    var c = this.map.getCenter();
    var lat = clamp(c.lat, b.south, b.north), lng = clamp(c.lng, b.west, b.east);
    if (Math.abs(lat - c.lat) < 1e-5 && Math.abs(lng - c.lng) < 1e-5) return;
    this.correcting = true;
    this.map.panTo([lat, lng], { animate: !instant && this.moving(), duration: 0.3 });
    this.correcting = false;
  };
  /* Place lat/lng in the middle of the area not covered by overlays. */
  MapEngine.prototype.flyTo = function (lat, lng, z, opts) {
    opts = opts || {};
    var map = this.map, i = this.inset;
    z = clamp(z === undefined || z === null ? this.z : z, this.minAllowed(), this.maxZoom);
    var p = map.project([lat, lng], z).subtract([(i.left - i.right) / 2, (i.top - i.bottom) / 2]);
    var center = map.unproject(p, z);
    var animate = this.moving() && opts.animate !== false;
    map.stop();
    if (!animate) map.setView(center, z, { animate: false });
    else if (Math.abs(z - this.z) < 0.05) map.panTo(center, { animate: true, duration: (opts.duration || 450) / 1000 });
    else map.flyTo(center, z, { duration: (opts.duration || 800) / 1000 });
  };
  MapEngine.prototype.zoomForBounds = function (b, pad, maxZoom) {
    pad = pad === undefined ? 24 : pad;
    var a = this.map.project([b.north, b.west], 0), c = this.map.project([b.south, b.east], 0), i = this.inset;
    var availW = Math.max(60, this.w - i.left - i.right - pad * 2), availH = Math.max(60, this.h - i.top - i.bottom - pad * 2);
    var z = Math.log2(Math.min(availW / Math.max(1e-9, c.x - a.x), availH / Math.max(1e-9, c.y - a.y)));
    return clamp(Math.floor(z * 4) / 4, this.baseMinZoom, maxZoom || this.maxZoom);
  };
  MapEngine.prototype.fitBounds = function (b, opts) {
    opts = opts || {};
    var map = this.map;
    var z = this.zoomForBounds(b, opts.padding, opts.maxZoom);
    if (this.limits && z < this.limits.minZoom) { this.limits.minZoom = z; this.applyMinZoom(); }
    var a = map.project([b.north, b.west], z), c = map.project([b.south, b.east], z);
    var mid = map.unproject(a.add(c).divideBy(2), z);
    this.flyTo(mid.lat, mid.lng, z, opts);
    this.lastFit = { bounds: b, opts: opts };
  };
  MapEngine.prototype.zoomBy = function (d) {
    var i = this.inset;
    var point = L.point((this.w + i.left - i.right) / 2, (this.h + i.top - i.bottom) / 2);
    this.lastFit = null;
    this.map.setZoomAround(point, clamp(this.z + d, this.minAllowed(), this.maxZoom), { animate: this.moving() });
  };

  H.MapEngine = MapEngine;
})();
