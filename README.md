# 929 Hazard

Emergency monitoring and geographic information dashboard
**929 Fire Rescue Volunteer – Radio Communication Group Inc.** · <https://929fire.org>

Plain HTML, CSS and JavaScript. No build step. Leaflet 1.9.4 is included in `assets/vendor/`.

## Before you go live

| # | Item | Why |
|---|------|-----|
| 1 | Replace the sample records | Records with "Sample" in their name or address are placeholders, not real incidents or facilities. |
| 2 | Fill in barangay contacts | `data/cities/*.json`. Only 911 is pre-filled. |
| 3 | Deploy the earthquake relay and check it | See "Live earthquake data". |
| 4 | Protect the accounts | Sign-in runs in the browser; see "Accounts". |
| 5 | Restrict the CARTO key | The key is visible to anyone who opens the site. |
| 6 | Check satellite imagery terms | Satellite tiles come from Esri, not CARTO. |

## Run it on your computer

The app must be served over HTTP (opening `index.html` as a file will not work).

    cd 929-hazards-app-main
    python tools/serve.py

Open <http://localhost:8080>. Sign-in needs HTTPS or `localhost`.

## Deploy

**Inside the existing website (recommended)**

1. Copy this project folder into the website root, next to `index.html`, and name it `929-hazard`.
2. Copy `website-integration/app.html` into the website root. The site's **App** menu button already points to `app.html`.
3. To use the cache headers, merge the entries in `929-hazard/vercel.json` into the root `vercel.json` (keep `"cleanUrls": true`).

Link to the app as `929-hazard/` (with the final slash). Without it the app still works, but the browser
may first request a few files from the wrong folder and log harmless 404s.

**On its own** — upload the contents of this folder to any static host (Vercel, Netlify, GitHub Pages, cPanel).
The **Main website** button in Settings opens `mainSiteUrl` from `data/config.json` (`https://929fire.org`).

## Configuration: `data/config.json`

| Setting | Meaning |
|---|---|
| `map.cartoApiKey` | CARTO basemaps key (sent as `?key=`) |
| `map.styles` | Tile addresses and credits for Dark, Light, Satellite. Keep the credits visible. |
| `map.boundaryUrl` | Monitoring area GeoJSON |
| `datasets.*.url` | Where each layer's data comes from |
| `datasets.*.refreshSeconds` | Default refresh interval (`0` = manual). Users can change it in Settings. |
| `datasets.barangays.urls` | The city files |
| `auth` | `local` or `api` (see below) |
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

Layer files are `{ "meta": { "verified": false, "updated": "...", "notice": "..." }, "items": [ ... ] }`.
Edit objects in `items`; open apps pick up the change at the next refresh and **notify** about new, changed and
removed records.

* `meta.verified: false` shows **Not yet verified** in that section. Set it to `true` only after every record is
  checked. Change `meta.updated` when you edit.
* Give every record a **unique** `id`. Two records with the same `id` count as one (the later one is kept).
  To update an incident, edit its record instead of adding a second one.
* Coordinates are decimal degrees. Records with invalid values are skipped and counted in the panel.

| File | Fields |
|---|---|
| `fire_alerts.json` | `id, code, title, location, barangay, city, lat, lng, alarmLevel, date (YYYY-MM-DD), time (HH:MM), status, details` |
| `fire_hazards.json` | `id, name, level (very-high, high, moderate, low), description, status, updated, barangay, city, remarks, geometry` (GeoJSON Polygon or MultiPolygon, **[longitude, latitude]**) |
| `fire_stations.json` | `id, name, type, lat, lng, address, barangay, city, contact, status, units[], remarks` |
| `evacuation_centers.json` | `id, name, lat, lng, address, barangay, city, contact, capacity (null if not official), status, facilities[], remarks` |
| `fire_hydrants.json` | `id, number, lat, lng, address, barangay, city, status, type, lastInspected, remarks` |
| `cities/*.json` | One file per city, see below |

**Fire alerts:** `lat` and `lng` place the marker. An alert without them is still listed, marked "No map location".
The sample records use approximate points inside the named barangay. Statuses starting with `Fire Out`,
`Resolved`, `Closed`, `Cancelled` or `False Alarm` count as closed. To show no alerts, use `"items": []`.

### City and barangay contacts: `data/cities/`

`cabuyao.json`, `binan.json`, `calamba.json`, `san-pedro.json`, `santa-rosa.json`

    {
      "meta": { "verified": false, "updated": "..." },
      "city": { "name": "Cabuyao City", "pcode": "...", "province": "Laguna", "region": "...", "lat": 0, "lng": 0 },
      "barangays": [
        { "name": "Baclaran", "pcode": "PH0403404001", "lat": 14.245083, "lng": 121.167653,
          "contacts": [
            { "category": "Emergency Hotline / 911", "name": "National Emergency Hotline", "number": "911" },
            { "category": "Barangay Captain", "name": "", "number": "" }
          ] }
      ]
    }

* Type the person or office in `name` and the phone in `number`. Empty values show "Not yet provided".
* For two numbers use a slash: `"0917 000 0000 / (049) 000 0000"`.
* To add a person, copy a `{ ... }` line and separate lines with commas (no comma after the last one).
* Do not change `pcode`; it links the record to the map boundary.
* If a file has a typing mistake, the section names the file, keeps its last good content and the other cities
  still load. A checker such as <https://jsonlint.com> finds the line (do not paste private numbers into
  online tools; a code editor also marks the error).

Barangay names come from the supplied boundary file (141 barangays, 5 cities). Marker positions are computed
points inside each barangay, not barangay halls.

## Accounts

The five accounts are in `data/users.json`. Usernames are the e-mail addresses. Only salted PBKDF2-SHA256
hashes are stored; passwords are not written in any project file.

| Username | Role |
|---|---|
| `drin.wx@929fire.org` | Administrator |
| `alpasan@929fire.org` | Administrator |
| `andaluz@929fire.org` | Administrator |
| `members@929fire.org` | Member |
| `officers@929fire.org` | Officer |

**Security limits of sign-in on a static website**

* Anyone can download `users.json` and try to guess passwords against the hashes. Passwords that follow a
  pattern can be guessed quickly. Use long, unrelated passwords, and keep the code repository private.
* The check runs in the visitor's browser, so it can be bypassed. The dashboard and all data files are public;
  signing in does not restrict anything. Do not put private information in them.
* Profile changes are saved only in that browser. Roles and permissions cannot be edited there.

To change a password run `node tools/hash-password.mjs` and replace that account's `password` block.

### Server sign-in (recommended)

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

* All seven sections are watched. New, changed and removed records notify, using each section's sound.
  Settings has a switch and a sound for each section.
* Earthquakes: new and revised events from the last 24 hours. Default is any magnitude at any distance, which
  can be frequent with a live feed; raise the minimum in Settings. Old events leaving the feed do not notify.
* Nothing rings for records already present when the page opens; only later changes do.
* Changes are detected at each automatic refresh. A section set to "Manual only" notifies when refreshed.
  In a background tab only alerts and earthquakes keep refreshing.
* Banners, sounds and system notifications work while the app is open. Push alerts to a closed app need a server.
* Browsers block sound until the visitor taps or clicks the page once.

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
    data/                 configuration and JSON data (cities/ = barangay contacts)
    geojson/              monitoring boundary (as supplied)
    assets/               logo, markers, sounds, font, Leaflet
    sw.js                 shows notifications on mobile (caches nothing)

The app needs a connection to load; it does not store data for offline use. If the connection drops while
it is open, it keeps showing the last data received and says it is offline.

## Credits

Map library: Leaflet (BSD-2-Clause). Map data © OpenStreetMap contributors, © CARTO. Satellite imagery: Esri and
its data providers. Confirm that you hold the rights to distribute the supplied sound files.
