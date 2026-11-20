// The entry point. One page plays one of two parts, chosen by its link: the
// timer (timer.js), or a remote pad for another timer (pad.js). What both
// need first is done here.
import { $, params, loadPrefs } from './util.js';

// Theme: the link's for this visit, else the saved one.
// The remote pad is always dark (a control in the hand, often in a dark
// room); its picture of the kiosk takes the kiosk's theme on its own.
const theme = params.get('theme') ?? '';
if (!params.has('remote') && (theme === 'light' || (!theme && loadPrefs().theme === 'light'))) document.body.classList.add('light');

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
    let asked = null, swapped = false; // asked: the waiting worker this page let in
    // The reload, taken only if it is still a good moment: something may have
    // started between the asking and the new version taking charge. What it
    // would lose is kept for the reloaded page at the last moment.
    const reloadNow = () => {
      if (!part.canUpdate?.()) { swapped = true; return; }
      part.beforeUpdate?.();
      delete document.documentElement.dataset.ready; location.reload();
    };
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      // Asked for here, or another tab let a new version in (this page now
      // runs old code over the new copy): reload, at once or at the next
      // good moment. A first visit's worker taking charge (no new version
      // was ever seen) needs nothing. The top line keeps saying a new
      // version is on its way until the reload.
      if (asked || told || watched) reloadNow();
    });
    // The top line follows a new version: "v0.4.1 >", the ">" pulsing while
    // it downloads; then "v0.4.1 > 0.4.2" once it waits (the waiting worker
    // is asked its number: it knows it, the page doesn't); back to "v0.4.1"
    // if the download fails. Only for a page that has an older version.
    const verEl = $('app-version');
    const showVersion = (next = null, loading = false) => {
      if (next === null && !loading) { verEl.textContent = version; return; }
      const arrow = Object.assign(document.createElement('span'), {className: 'ver-arrow' + (loading ? ' loading' : ''), textContent: '>'});
      verEl.replaceChildren(version + ' ', arrow, ...(next ? [' ' + next] : []));
    };
    let told = null, watched = null;
    const tellWaiting = w => {
      if (told === w || !navigator.serviceWorker.controller) return;
      told = w;
      const ch = new MessageChannel();
      ch.port1.onmessage = e => { if (typeof e.data === 'string' && /^[\w.]+$/.test(e.data)) showVersion(e.data); };
      w.postMessage('version', [ch.port2]);
    };
    const watchInstalling = w => {
      if (!w || w === watched || !navigator.serviceWorker.controller) return;
      watched = w; showVersion(null, true);
      w.addEventListener('statechange', () => {
        if (w.state === 'installed') tellWaiting(w);
        // A download that failed: back to the one already waiting, if any.
        if (w.state === 'redundant' && reg.waiting !== w && !reg.installing) {
          if (reg.waiting) { told = null; tellWaiting(reg.waiting); } else showVersion();
        }
      });
    };
    reg.addEventListener('updatefound', () => watchInstalling(reg.installing));
    setInterval(() => {
      if (swapped) { if (part.canUpdate?.()) { swapped = false; reloadNow(); } return; }
      if (reg.installing) watchInstalling(reg.installing);
      if (reg.waiting) tellWaiting(reg.waiting);
      // Only a new version for a page that has an old one (a controller).
      // Asked of that same worker already: wait for it. A newer one that
      // replaced it is asked afresh.
      if (!reg.waiting || asked === reg.waiting || !navigator.serviceWorker.controller || !part.canUpdate?.()) return;
      asked = reg.waiting;
      reg.waiting.postMessage('skipWaiting');
    }, UPDATE_TRY_MS);
    setInterval(() => reg.update().catch(() => {}), UPDATE_CHECK_MS);
  }).catch(() => {});
}
