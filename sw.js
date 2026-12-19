// Offline support: precache every file the game needs, then serve from cache.
// Bump VERSION whenever any file changes so phones pick up the update.
const VERSION = 'birdie-bros-v17';
const FILES = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/style.css',
  'lib/three.module.min.js',
  'js/main.js', 'js/game.js', 'js/world.js', 'js/hole.js', 'js/physics.js', 'js/golfer.js',
  'js/ui.js', 'js/data.js', 'js/cpu.js', 'js/save.js', 'js/audio.js', 'js/util.js', 'js/fx.js', 'js/patterns.js', 'js/face.js', 'js/costumes.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Cache first (the game must work at sea), falling back to the network.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request).then((res) => {
      if (res.ok && new URL(e.request.url).origin === location.origin) {
        const copy = res.clone();
        caches.open(VERSION).then((c) => c.put(e.request, copy));
      }
      return res;
    }).catch(() => caches.match('index.html'))),
  );
});
