// The service worker: keeps a copy of every file of the app, so that Acari
// opens — and can be installed — with no network at all. It never touches
// anything off this origin; the remote control's own connections go around it.
//
// VERSION names the cache. It must equal <meta name="version"> in index.html
// (scripts/gates.sh checks): a new version is a new file here, which is what
// makes a browser fetch the new app, all of it at once, and drop the old.
const VERSION = '0.7.0';
const CACHE = 'tick-' + VERSION;
// Every file the app is made of. The gates fail if app/ and this list differ.
const FILES = [
  './',
  'tick.css',
  'manifest.webmanifest',
  'js/main.js',
  'js/timer.js',
  'js/state.js',
  'js/sound.js',
  'js/remote.js',
  'js/pad.js',
  'js/util.js',
  'js/queue.js',
  'js/transport.js',
  'js/qr.js',
  'js/queuewin.js',
  'js/clock-worker.js',
  'vendor/peerjs.min.js',
  'icons/icon.svg',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

self.addEventListener('install', e => {
  // All or nothing: addAll rejects if any file fails, and the old copy stays.
  // A new version then waits: the open page keeps the copy it started with
  // (it may still load a file from it, such as PeerJS), until it says now is
  // a good moment to change (main.js) and reloads into the new one. A first
  // visit has nothing to wait for.
  // Except over a version from before 0.4.2: its pages can't ask, so this
  // one would wait until every tab was closed, a reload included.
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => caches.keys()).then(keys => {
    if (!self.registration.active || keys.some(k => k !== CACHE && cannotAsk(k))) self.skipWaiting();
  }));
});
// A cache named for a version older than 0.4.2, the first whose pages say
// when to change.
const cannotAsk = key => {
  const m = /^tick-(\d+)\.(\d+)\.(\d+)$/.exec(key); if (!m) return false;
  const [a, b, c] = m.slice(1).map(Number);
  return a === 0 && (b < 4 || (b === 4 && c < 2));
};
self.addEventListener('message', e => {
  if (e.data === 'skipWaiting') self.skipWaiting();
  // Asked by a page that has an older version, to say which one is waiting.
  if (e.data === 'version') e.ports[0]?.postMessage(VERSION);
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('tick-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // The copy first — a timer on stage shouldn't wait on a weak connection —
  // and the network only for what isn't in it.
  e.respondWith(caches.match(e.request, {ignoreSearch: true}).then(hit => hit ?? fetch(e.request)));
});
