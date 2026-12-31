/* NABD | نبض — service worker: app shell offline, map tiles cached opportunistically */
var VERSION = 'nabd-v1.7.1';
var SHELL = VERSION + '-shell';
var TILES = VERSION + '-tiles';

var ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon-48.png',
  './icon-72.png',
  './icon-96.png',
  './icon-144.png',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-192.png',
  './icon-maskable-512.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(SHELL).then(function (c) {
      return c.addAll(ASSETS).catch(function () { /* a missing optional asset must not block install */ });
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        /* the OSM snapshot lives in its own cache so it survives app updates */
        if (k !== SHELL && k !== TILES && k !== 'nabd-data-v1') return caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

function isTile(url) {
  return url.origin !== self.location.origin && /\/\d+\/\d+\/\d+\.png$/.test(url.pathname);
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);

  /* map tiles: serve from cache, refresh in the background, cap the cache */
  if (isTile(url)) {
    e.respondWith(
      caches.open(TILES).then(function (cache) {
        return cache.match(req).then(function (hit) {
          var net = fetch(req).then(function (res) {
            if (res && res.ok) {
              cache.put(req, res.clone());
              cache.keys().then(function (keys) {
                if (keys.length > 260) cache.delete(keys[0]);
              });
            }
            return res;
          }).catch(function () { return hit; });
          return hit || net;
        });
      })
    );
    return;
  }

  if (url.origin !== self.location.origin) return;

  /* navigations: network first, shell fallback so a cold offline open still works */
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(SHELL).then(function (c) { c.put(req, copy); });
        return res;
      }).catch(function () {
        return caches.match(req).then(function (hit) {
          return hit || caches.match('./index.html');
        });
      })
    );
    return;
  }

  /* everything else local: cache first, refresh in the background */
  e.respondWith(
    caches.match(req).then(function (hit) {
      var net = fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(SHELL).then(function (c) { c.put(req, copy); });
        }
        return res;
      }).catch(function () { return hit; });
      return hit || net;
    })
  );
});

/* ---- push: a notification arrives whether or not the app is open ------------------------- */
self.addEventListener('push', function (event) {
  var payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch (e) {
    payload = { notification: { title: 'نبض', body: event.data ? event.data.text() : '' } };
  }
  var n = payload.notification || payload;
  var data = payload.data || {};
  var title = n.title || data.title || 'نبض';
  var body = n.body || data.body || '';
  event.waitUntil(self.registration.showNotification(title, {
    body: body,
    icon: './icon-192.png',
    badge: './icon-96.png',
    dir: 'rtl',
    lang: 'ar',
    tag: data.tag || 'nabd',
    data: { url: data.url || './' }
  }));
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var url = (event.notification.data && event.notification.data.url) || './';
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) {
      if (list[i].url.indexOf(self.registration.scope) === 0) {
        if (list[i].navigate) { try { list[i].navigate(url); } catch (e) {} }
        return list[i].focus();
      }
    }
    if (self.clients.openWindow) return self.clients.openWindow(url);
  }));
});
