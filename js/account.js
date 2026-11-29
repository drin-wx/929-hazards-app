/* 929 Hazard — sign-in and profile.
   "demo" mode checks PBKDF2 hashes from users.json IN THE BROWSER. That is a demonstration only:
   it cannot protect data on a static site. "api" mode delegates to a real server (see README). */
(function () {
  "use strict";
  var H = window.H, U = H.util, esc = U.esc;
  var SESSION = "929hz.session.v1", PROFILE = "929hz.profile.";
  var config, auth, me = null, failures = 0, lockedUntil = 0;
  var bus = U.emitter();

  /* The only fields a user may edit. Role and permissions are never written from the browser. */
  var FIELDS = [
    { id: "username", label: "Username", type: "text", max: 30, auto: "username", required: true },
    { id: "fullName", label: "Full name", type: "text", max: 80, auto: "name", required: true },
    { id: "birthday", label: "Birthday", type: "date", auto: "bday" },
    { id: "email", label: "Email", type: "email", max: 100, auto: "email" },
    { id: "mobile", label: "Mobile number", type: "tel", max: 20, auto: "tel" },
    { id: "address", label: "Address", type: "text", max: 160, auto: "street-address" }
  ];

  function b64(s) { return Uint8Array.from(atob(s), function (c) { return c.charCodeAt(0); }); }
  function derive(password, rec) {
    return crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"])
      .then(function (key) { return crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: b64(rec.salt), iterations: rec.iterations }, key, 256); })
      .then(function (bits) { return new Uint8Array(bits); });
  }
  function equal(a, b) {
    if (a.length !== b.length) return false;
    var d = 0;
    for (var i = 0; i < a.length; i++) d |= a[i] ^ b[i];
    return d === 0;
  }

  /* ---------- Demo provider ---------- */
  var demo = {
    users: function () {
      return H.data.fetchJson(auth.usersUrl).then(function (r) {
        if (!r.json || !Array.isArray(r.json.users)) throw new Error("The account file is not in the expected format.");
        return r.json.users.filter(function (u) { return u && u.id && u.username; });
      });
    },
    /* users.json record + this device's edits to allowed fields */
    view: function (u) {
      var edits = U.store.get(PROFILE + u.id, {}) || {}, out = { id: u.id, username: u.username, role: u.role, roleLabel: u.roleLabel || u.role, permissions: u.permissions || [] };
      FIELDS.forEach(function (f) {
        var base = f.id === "username" ? u.username : (u.profile || {})[f.id];
        out[f.id] = typeof edits[f.id] === "string" ? edits[f.id] : base || "";
      });
      return out;
    },
    login: function (username, password) {
      if (!window.crypto || !crypto.subtle) return Promise.reject(new Error("Secure sign-in needs HTTPS (or localhost). Open the app over a secure address."));
      return demo.users().then(function (users) {
        var name = username.toLowerCase();
        var user = users.find(function (u) { return demo.view(u).username.toLowerCase() === name; });
        var rec = user && user.password ? user.password : users[0] && users[0].password;
        if (!rec) throw new Error("No accounts are configured.");
        /* Always derive, so a wrong username takes as long as a wrong password. */
        return derive(password, rec).then(function (bits) {
          if (!user || user.active === false || !user.password || !equal(bits, b64(user.password.hash))) throw new Error("Incorrect username or password.");
          var expires = Date.now() + (auth.sessionHours || 12) * 3600000;
          U.store.set(SESSION, { id: user.id, expires: expires });
          return demo.view(user);
        });
      });
    },
    restore: function () {
      var s = U.store.get(SESSION, null);
      if (!s || !s.id || !(s.expires > Date.now())) { U.store.remove(SESSION); return Promise.resolve(null); }
      return demo.users().then(function (users) {
        var u = users.find(function (x) { return x.id === s.id && x.active !== false; });
        if (!u) U.store.remove(SESSION);
        return u ? demo.view(u) : null;
      });
    },
    save: function (values) {
      return demo.users().then(function (users) {
        var name = values.username.toLowerCase();
        if (users.some(function (u) { return u.id !== me.id && (demo.view(u).username.toLowerCase() === name || u.username.toLowerCase() === name); })) throw new Error("That username is already taken.");
        var edits = {};
        FIELDS.forEach(function (f) { edits[f.id] = values[f.id]; });
        if (!U.store.set(PROFILE + me.id, edits)) throw new Error("This browser is blocking storage, so changes cannot be kept.");
        return demo.view(users.find(function (u) { return u.id === me.id; }));
      });
    },
    logout: function () { U.store.remove(SESSION); return Promise.resolve(); }
  };

  /* ---------- Server provider (cookie session) ---------- */
  function call(method, path, body) {
    return fetch(auth.apiBaseUrl.replace(/\/$/, "") + path, {
      method: method, credentials: "include", cache: "no-store",
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) {
      if (r.status === 204) return null;
      return r.json().catch(function () { return null; }).then(function (j) {
        if (!r.ok) throw new Error((j && j.message) || (r.status === 401 ? "Incorrect username or password." : "The sign-in server returned an error (" + r.status + ")."));
        return j;
      });
    });
  }
  function fromServer(j) {
    var u = j && (j.user || j);
    if (!u || !u.username) return null;
    var out = { id: u.id, username: u.username, role: u.role, roleLabel: u.roleLabel || u.role || "Member", permissions: u.permissions || [] };
    var p = u.profile || u;
    FIELDS.forEach(function (f) { if (f.id !== "username") out[f.id] = p[f.id] || ""; });
    return out;
  }
  var api = {
    login: function (u, p) { return call("POST", "/login", { username: u, password: p }).then(fromServer); },
    restore: function () { return call("GET", "/me").then(fromServer).catch(function () { return null; }); },
    save: function (v) { return call("PUT", "/profile", v).then(fromServer); },
    logout: function () { return call("POST", "/logout").catch(function () {}); }
  };
  function provider() { return auth.mode === "api" ? api : demo; }

  /* ---------- View ---------- */
  function initials(name) { return (name || "?").trim().split(/\s+/).slice(0, 2).map(function (w) { return w.charAt(0).toUpperCase(); }).join(""); }
  function today() { return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date()); }

  function render() {
    var body = document.getElementById("accountBody");
    U.$$("[data-account-label]").forEach(function (n) { n.textContent = me ? me.username : "Account"; });
    U.$$("[data-account-avatar]").forEach(function (n) { n.innerHTML = me ? '<span class="avatar avatar--sm">' + esc(initials(me.fullName || me.username)) + "</span>" : U.icon("user"); });
    if (!me) {
      body.innerHTML = '<div class="login"><img src="assets/logo/logo-400.webp" alt="929 Fire Rescue logo" width="128" height="128">' +
        '<h3 class="login__title">929 <em>HAZARD</em></h3>' +
        '<form id="loginForm" novalidate><label>Username<input type="text" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="60" required></label>' +
        '<label>Password<span class="pw"><input name="password" type="password" autocomplete="current-password" maxlength="200" required><button type="button" data-showpw aria-pressed="false">Show</button></span></label>' +
        '<p class="form-msg" role="alert"></p><button type="submit" class="btn btn--block">Login</button></form>' +
        (auth.mode !== "api" ? '<p class="note note--demo">Demonstration sign-in with sample accounts. Not secure for real member data.</p>' : "") +
        '<p class="login__dev">Developed by ' + esc(config.organization) + "</p></div>";
      return;
    }
    body.innerHTML = '<div class="profile"><div class="profile__card"><span class="avatar">' + esc(initials(me.fullName || me.username)) + "</span><div><h3>" + esc(me.fullName || me.username) + "</h3><p>@" + esc(me.username) + '</p><span class="chip chip--level">' + esc(me.roleLabel) + "</span></div>" +
      '<button type="button" class="btn btn--ghost" data-logout>' + U.icon("logout") + "Log out</button></div>" +
      '<section class="group"><h3>Personal information</h3><form id="profileForm" novalidate><div class="fields">' + FIELDS.map(function (f) {
        return "<label>" + f.label + '<input name="' + f.id + '" type="' + f.type + '" autocomplete="' + f.auto + '" value="' + esc(me[f.id]) + '"' + (f.max ? ' maxlength="' + f.max + '"' : "") + (f.type === "date" ? ' min="1900-01-01" max="' + today() + '"' : "") + (f.required ? " required" : "") + "></label>";
      }).join("") + '</div><p class="form-msg" role="status"></p><button type="submit" class="btn">Save changes</button></form>' +
      (auth.mode !== "api" ? '<p class="note">Demo mode: changes are saved in this browser only.</p>' : "") + "</section>" +
      '<section class="group"><h3>Account access</h3><p class="group__lead">Set by an administrator. You cannot change these here.</p><dl><div class="kv"><dt>Role</dt><dd>' + esc(me.roleLabel) + '</dd></div><div class="kv"><dt>Permissions</dt><dd>' + esc(me.permissions.map(function (p) { return p.replace(/_/g, " "); }).join(", ") || "None") + "</dd></div></dl>" +
      '<div class="actions"><a class="btn btn--ghost" href="#/settings">' + U.icon("settings") + "Alert and notification settings</a></div></section></div>";
  }

  function message(form, text, ok) {
    var m = form.querySelector(".form-msg");
    m.textContent = text; m.classList.toggle("is-ok", !!ok);
  }
  function validate(v) {
    if (!/^[A-Za-z0-9._-]{3,30}$/.test(v.username)) return "Username must be 3–30 letters, numbers, dots, dashes or underscores.";
    if (!v.fullName) return "Please enter your full name.";
    if (v.birthday && (v.birthday < "1900-01-01" || v.birthday > today())) return "Please enter a valid birthday.";
    if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) return "Please enter a valid email address.";
    if (v.mobile && !/^[+\d][\d\s()-]{6,19}$/.test(v.mobile)) return "Please enter a valid mobile number.";
    return "";
  }

  H.account = {
    on: bus.on,
    user: function () { return me; },
    init: function (cfg) {
      config = cfg; auth = cfg.auth;
      var body = document.getElementById("accountBody");
      render();
      body.addEventListener("click", function (e) {
        var show = e.target.closest("[data-showpw]");
        if (show) {
          var input = show.parentNode.querySelector("input"), on = input.type === "password";
          input.type = on ? "text" : "password"; show.textContent = on ? "Hide" : "Show"; show.setAttribute("aria-pressed", String(on));
        }
        if (e.target.closest("[data-logout]")) provider().logout().then(function () { me = null; render(); bus.emit("change", null); });
      });
      body.addEventListener("submit", function (e) {
        e.preventDefault();
        var form = e.target, button = form.querySelector('[type="submit"]');
        if (button.disabled) return;
        if (form.id === "loginForm") {
          var username = form.username.value.trim(), password = form.password.value;
          if (!username || !password) return message(form, "Enter your username and password.");
          if (Date.now() < lockedUntil) return message(form, "Too many attempts. Wait " + Math.ceil((lockedUntil - Date.now()) / 1000) + " seconds.");
          button.disabled = true; button.textContent = "Checking…"; message(form, "");
          provider().login(username, password).then(function (user) {
            if (!user) throw new Error("The server did not return an account.");
            failures = 0; me = user; render(); bus.emit("change", me);
          }).catch(function (err) {
            if (++failures >= 5) { lockedUntil = Date.now() + 30000; failures = 0; }
            button.disabled = false; button.textContent = "Login";
            message(form, err instanceof TypeError ? "Cannot reach the sign-in service. Check your connection." : err.message);
          });
        } else {
          var values = {};
          FIELDS.forEach(function (f) { values[f.id] = form.elements[f.id].value.trim(); });
          var problem = validate(values);
          if (problem) return message(form, problem);
          button.disabled = true;
          provider().save(values).then(function (user) {
            me = user || me; render(); bus.emit("change", me);
            message(document.getElementById("profileForm"), "Changes saved.", true);
          }).catch(function (err) { button.disabled = false; message(form, err.message); });
        }
      });
      return provider().restore().then(function (user) { me = user; render(); bus.emit("change", me); }).catch(function () {});
    }
  };
})();
