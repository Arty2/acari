// The entry point. One page plays one of two parts, chosen by its link: the
// timer (timer.js), or a remote pad for another timer (pad.js). What both
// need first is done here.
import { $, params, loadPrefs } from './util.js';

// Theme: the link's for this visit, else the saved one.
const theme = params.get('theme') ?? '';
if (theme === 'light' || (!theme && loadPrefs().theme === 'light')) document.body.classList.add('light');

// <meta name="version"> is the version; sw.js repeats it only to name its
// cache, and scripts/gates.sh checks the two agree.
const version = 'v' + (document.querySelector('meta[name="version"]')?.content ?? '');
$('manual-version').textContent = version;
$('app-version').textContent = version;

// The settings are in the fragment, and a change of fragment alone (a pasted
// link, a typed code) doesn't load the page again: do it, so the link in the
// address bar is always the one in effect.
window.addEventListener('hashchange', () => { delete document.documentElement.dataset.ready; location.reload(); });

const part = await import(params.has('remote') ? './pad.js' : './timer.js');
// The part is loaded and has drawn itself: the page can be used. (The load
// event comes too early to say so — it doesn't wait for the import above.)
document.documentElement.dataset.ready = '';

// The service worker keeps a copy of the app, so it opens with no network.
// Registered last: a page that failed to start shouldn't be the one cached.
//
// A new version, once downloaded, waits (sw.js). This page lets it in and
// reloads into it only at a good moment, as the part loaded above judges it
// (part.canUpdate): never in the middle of a session, with a window open, or
// during a remote session. Until then it carries on with its own copy. A
// page left open for days never navigates, so it asks for news itself.
const UPDATE_CHECK_MS = 30 * 60 * 1000, UPDATE_TRY_MS = 2000;
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').then(reg => {
    // No registration (service workers refused, as in some private windows
    // and in the tests): no updates to wait for.
    if (!reg) return;
    let asked = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!asked) return; // a first visit's worker taking charge: nothing to reload
      delete document.documentElement.dataset.ready;
      location.reload();
    });
    // The top line says a new version is waiting: "v0.4.1 > 0.4.2". The
    // waiting worker is asked its number (it knows it; the page doesn't).
    let told = null;
    const tellWaiting = w => {
      if (told === w || !navigator.serviceWorker.controller) return;
      told = w;
      const ch = new MessageChannel();
      ch.port1.onmessage = e => {
        if (typeof e.data === 'string' && /^[\w.]+$/.test(e.data)) $('app-version').textContent = `${version} > ${e.data}`;
      };
      w.postMessage('version', [ch.port2]);
    };
    setInterval(() => {
      if (reg.waiting) tellWaiting(reg.waiting);
      // Only a new version for a page that has an old one (a controller).
      if (asked || !reg.waiting || !navigator.serviceWorker.controller || !part.canUpdate?.()) return;
      asked = true;
      part.beforeUpdate?.();
      reg.waiting.postMessage('skipWaiting');
    }, UPDATE_TRY_MS);
    setInterval(() => reg.update().catch(() => {}), UPDATE_CHECK_MS);
  }).catch(() => {});
}
