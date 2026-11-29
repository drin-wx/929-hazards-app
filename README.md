# 929 Hazard

Emergency monitoring and geographic information dashboard
**By 929 Fire and Rescue Volunteer – Radio Communication Group Incorporated**

Plain HTML, CSS and JavaScript. No build step. Leaflet 1.9.4 is included in `assets/vendor/`.

## Before you go live

| # | Item | Why |
|---|------|-----|
| 1 | Replace the sample data | Alerts, hazard areas, stations, evacuation centers and hydrants are **fictitious**. |
| 2 | Deploy the earthquake relay and check it | See "Live earthquake data". |
| 3 | Replace demo login with a server | Browser-only login protects nothing. |
| 4 | Restrict the CARTO key | The key is visible to anyone who opens the site. |
| 5 | Check satellite imagery terms | Satellite tiles come from Esri, not CARTO. |
| 6 | Secure the main website | Remove `assets/data/api/list-master.json` (members' personal data) from any public deployment. |

## Run it on your computer

The app must be served over HTTP (opening `index.html` as a file will not work).

    cd 929-hazard
    python tools/serve.py

Open <http://localhost:8080>. Sign-in needs HTTPS or `localhost`.

## Deploy

**Inside the existing website (recommended)**

1. Copy the `929-hazard` folder into the website root, next to `index.html`.
2. Copy `website-integration/app.html` into the website root. The site's **App** menu button already points to `app.html`.
3. To use the cache headers, merge the entries in `929-hazard/vercel.json` into the root `vercel.json` (keep `"cleanUrls": true`).

Link to the app as `929-hazard/` (with the final slash). Without it the app still works, but the browser
may first request a few files from the wrong folder and log harmless 404s.

**On its own** — upload the contents of this folder to any static host (Vercel, Netlify, GitHub Pages, cPanel).
Then set `mainSiteUrl` in `data/config.json` to the full address of the main website.

## Configuration: `data/config.json`

| Setting | Meaning |
|---|---|
| `map.cartoApiKey` | CARTO basemaps key (sent as `?key=`) |
| `map.styles` | Tile addresses and credits for Dark, Light, Satellite. Keep the credits visible. |
| `map.boundaryUrl` | Monitoring area GeoJSON |
| `datasets.*.url` | Where each layer's data comes from |
| `datasets.*.refreshSeconds` | Default refresh interval (`0` = manual). Users can change it in Settings. |
| `auth` | `demo` or `api` (see below) |
| `sounds` | Sound list shown in Settings |

### CARTO key

In the CARTO basemaps dashboard, restrict the key to your website's host names. Use a separate key
listing `localhost` for development. Details: <https://docs.carto.com/faqs/carto-basemaps>

### Live earthquake data

The source is `http://88.198.37.107:4187/phivolcs/data/earthquake/`. It is an HTTP address, which an HTTPS
website cannot read directly, so the app reads `/api/earthquake` on your own site and a small relay fetches
the source.

| Where it runs | What to do |
|---|---|
| Your computer | `python tools/serve.py`, then open <http://localhost:8080> (plain `python -m http.server` has no relay) |
| Vercel, inside the main website | Copy `api/earthquake.js` to `api/earthquake.js` in the **website root** |
| Vercel, this folder on its own | Nothing extra; `api/earthquake.js` is already in place |
| Other hosts | A relay in that host's language is needed |

To change the source, edit `SOURCE` in `api/earthquake.js` and `tools/serve.py` (or set the environment
variable `EARTHQUAKE_SOURCE_URL`). To go back to the saved sample, set `datasets.earthquakes.url` to
`data/earthquake-data-sample-link.json`.

The source must return the same structure as the sample:

    { "metadata": { "generated_at": "..." },
      "data": [ { "id": "2026_1126_164015_B1", "info_no": 1,
                  "issued_on": { "date": "2026-11-27", "time": "00:46:00" },
                  "date": "2026-11-27", "time": "00:40:15",
                  "lat": 10.87, "lon": 123.77, "depth_km": 13,
                  "magnitude": { "value": 2.1, "scale": "Ms" },
                  "origin": "tectonic", "damage": false, "aftershocks": false,
                  "comment": null, "reported_intensities": null,
                  "instrumental_intensities": null,
                  "location": "013 km N 63° W of Tabuelan (Cebu)" } ] }

* Dates and times are read as Philippine time.
* Bulletins for one event (`..._B1`, `..._B2F`) are merged; the highest `info_no` is kept.
* A direct link used instead of the relay must be HTTPS and allow your site through **CORS**.
* The "saved snapshot, not live" label disappears for `http(s)://` links and `api/` paths.

## Editing the data

Each file is `{ "meta": { "demo": true, "notice": "...", "updated": "..." }, "items": [ ... ] }`.
Add, edit or remove objects in `items`; open apps pick up the change at the next refresh.
Set `meta.demo` to `false` **only** when every entry is verified (this removes the "Sample data" labels).
Give every item a unique `id`. Coordinates are decimal degrees. Invalid entries are skipped and counted in the panel.

| File | Fields |
|---|---|
| `fire_alerts.json` | `id, code, title, location, barangay, city, alarmLevel, date (YYYY-MM-DD), time (HH:MM), status, details` |
| `fire_hazards.json` | `id, name, level (very-high, high, moderate, low), description, status, updated, barangay, city, remarks, geometry` (GeoJSON Polygon or MultiPolygon, **[longitude, latitude]**) |
| `fire_stations.json` | `id, name, type, lat, lng, address, barangay, city, contact, status, units[], remarks` |
| `barangays.json` | `id, type (city or barangay), name, city, province, region, pcode, lat, lng, areaSqKm` |
| `evacuation_centers.json` | `id, name, lat, lng, address, barangay, city, contact, capacity (null if not official), status, facilities[], remarks` |
| `fire_hydrants.json` | `id, number, lat, lng, address, barangay, city, status, type, lastInspected, remarks` |

Alerts whose status starts with `Fire Out`, `Resolved`, `Closed`, `Cancelled` or `False Alarm` count as closed.
All others count as active.

`barangays.json` was generated from the supplied boundary file (141 barangays, 5 cities). Marker positions
are computed points inside each polygon, not barangay halls. If you replace the boundary, keep the
`ADM4_PCODE` property equal to each barangay's `pcode` so clicking and highlighting still work.

## Accounts

### Demo accounts (testing only)

| Username | Password | Role |
|---|---|---|
| `demo.admin` | `Demo-Admin-929!` | Administrator |
| `demo.dispatcher` | `Demo-Dispatch-929!` | Dispatcher |
| `demo.volunteer` | `Demo-Volunteer-929!` | Volunteer |

`data/users.json` stores salted PBKDF2-SHA256 hashes, never plain passwords. **This is still not secure
on a public site**: anyone can download the file, attack the hashes, or bypass the check in the browser.
Never put real accounts in it. Delete this README section from any public copy.
Profile changes are saved only in the visitor's browser. Roles and permissions cannot be edited.
The dashboard itself is public; signing in does not restrict any layer.

To change a demo password run `node tools/hash-password.mjs` and paste the result into the account.

### Production sign-in

Set `"auth": { "mode": "api", "apiBaseUrl": "https://your-api.example" }`, delete `data/users.json`, and provide:

| Request | Body | Response |
|---|---|---|
| `POST /login` | `{ username, password }` | `{ user }` and an `HttpOnly; Secure` session cookie |
| `GET /me` | | `{ user }` or `401` |
| `PUT /profile` | `{ username, fullName, birthday, email, mobile, address }` | `{ user }` |
| `POST /logout` | | `204` |

`user = { id, username, role, roleLabel, permissions[], profile: { fullName, birthday, email, mobile, address } }`

The server must hash passwords (Argon2id or bcrypt), rate-limit sign-ins, protect against CSRF, send
CORS headers with credentials if it is on another domain, and **ignore any role or permission sent by the browser**.
This mode has not been tested against a real server.

## Notifications and sound

* Banners, sounds and system notifications work while the app is open. Push alerts to a closed app need a server.
* Browsers block sound until the visitor taps or clicks the page once.
* Background tabs may be slowed or suspended, especially on phones. Do not rely on this app as the only alert channel.
* Nothing rings for entries already present when the page opens; only later additions and changes do.
* **Settings → Simulate a fire alert** adds a clearly marked test entry on that device only.

## Files

    index.html            page shell
    css/                  style.css, responsive.css, animations.css
    js/app.js             start-up, layouts, routing, clock
    js/data-loader.js     fetching, validation, refresh, errors
    js/map-engine.js      Leaflet adapter
    js/map.js             basemaps, boundary, map preferences
    js/layers.js          the seven layers and information panel
    js/notifications.js   alert rules, sounds, notifications
    js/settings.js        saved preferences
    js/account.js         sign-in and profile
    js/utils.js           shared helpers and icons
    api/                  earthquake relay (Vercel)
    data/                 configuration and JSON data
    geojson/              monitoring boundary (as supplied)
    assets/               logo, markers, sounds, font, Leaflet
    sw.js                 shows notifications on mobile (caches nothing)

The app needs a connection to load; it does not store data for offline use. If the connection drops while
it is open, it keeps showing the last data received and says it is offline.

## Credits

Map library: Leaflet (BSD-2-Clause). Map data © OpenStreetMap contributors, © CARTO. Satellite imagery: Esri and
its data providers. Confirm that you hold the rights to distribute the supplied sound files.
