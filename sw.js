/* 929 Hazard — minimal service worker: lets mobile browsers show system notifications
   and reopens the app when one is tapped. It deliberately caches nothing, so data is never stale. */
self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  var hash = (event.notification.data && event.notification.data.hash) || "";
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
    var open = list.find(function (c) { return c.url.indexOf(self.registration.scope) === 0; });
    if (open) { open.postMessage({ hash: hash }); return open.focus(); }
    return self.clients.openWindow(self.registration.scope + hash);
  }));
});
