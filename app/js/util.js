// What the timer and the remote pad both need: element lookup, time
// formatting, the settings in the link, and the small window helpers.

export const $ = id => document.getElementById(id);
export const pad = n => String(n).padStart(2, '0');
export const absSec = () => Math.floor(Date.now() / 1000);

export function fmt(secs) {
  const sign = secs < 0 ? '+' : '', abs = Math.abs(secs);
  const h = Math.floor(abs/3600), m = Math.floor((abs%3600)/60), s = abs%60;
  return h > 0 ? `${sign}${h}:${pad(m)}:${pad(s)}` : `${sign}${pad(m)}:${pad(s)}`;
}
// The next time the clock reads h:m — today, or tomorrow if that has passed.
export const nextUntilMs = (h, m) => { const t = new Date(); t.setHours(h, m, 0, 0); if (t <= new Date()) t.setDate(t.getDate() + 1); return t.getTime(); };

// ── Settings in the link ──────────────────────────────
// After "#", not "?": a browser never sends the fragment to the server, so a
// session's name, its queue and a remote code stay on the device.
export const params = new URLSearchParams(location.hash.slice(1));
export const CODE_RE = /^[A-HJ-NP-Z2-9]{6}$/;
export const codeParam = name => { const v = (params.get(name) ?? '').toUpperCase(); return CODE_RE.test(v) ? v : ''; };
export const makeCode = () => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = ''; for (let i = 0; i < 6; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
};
export const baseUrl = location.origin + location.pathname;
export const remoteUrl = code => `${baseUrl}#remote=${code}`;
export const kioskUrl  = code => `${baseUrl}#kiosk=${code}`;
// A change of fragment alone doesn't load the page again, so say so.
// (The ready mark comes off first: this page is on its way out.)
export const go = url => { delete document.documentElement.dataset.ready; location.href = url; location.reload(); };

export const copyText = text => (navigator.clipboard?.writeText(text) ?? Promise.reject()).catch(() => {
  const inp = Object.assign(document.createElement('input'), {value: text});
  document.body.append(inp); inp.select(); document.execCommand('copy'); inp.remove();
});
// The window's title says which part this is (Timer or Remote) and how the
// timer stands, so a tab or a window in the taskbar can be told apart and
// read at a glance: "24:58 · Timer · Acari", "Paused · Remote · Acari",
// "+01:23 · Timer · Acari" in overtime. state '' leaves the time out.
export const setTitle = (state, part) => {
  const t = [state, part, 'Acari'].filter(Boolean).join(' · ');
  if (document.title !== t) document.title = t;
};
export const titleState = (running, secs) => running ? fmt(secs) : 'Paused';
// A link sent with the device's share sheet, or copied where there is none
// (or the sheet fails); onCopied says so. Closing the sheet without choosing
// (AbortError) is an answer, not a failure: nothing is copied then.
export const shareOrCopy = (url, title, onCopied = () => {}) => {
  const copy = () => copyText(url).then(onCopied);
  if (!navigator.share) return copy();
  navigator.share({title, url}).catch(e => { if (e?.name !== 'AbortError') copy(); });
};
export const haptic = () => { try { navigator.vibrate?.(50); } catch {} };

// ── Saved settings ────────────────────────────────────
// Saved data is migrated, not trusted: it may be an older version's shape,
// hand-edited, or garbage. Whoever reads a field checks it.
export const PREFS_KEY = 'tick_prefs';
export const loadPrefs = () => {
  let p = {};
  try { p = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') ?? {}; } catch {}
  return p && typeof p === 'object' ? p : {};
};

// ── Windows ───────────────────────────────────────────
// A window that changes the screen while open (Share previews) says how it
// is dismissed: onDismiss puts things back, and closes it. Dismissing (Escape,
// the screen locking or turning read-only) runs that, or simply closes.
const onDismiss = {};
export const openModal = (id, dismiss) => {
  if (dismiss) onDismiss[id] = dismiss;
  $(id).classList.add('open');
};
// Closing a window also takes the cursor out of it: a hidden field that
// kept focus swallowed every shortcut until the page was clicked.
export const closeModal = id => {
  delete onDismiss[id];
  const m = $(id);
  if (m.contains(document.activeElement)) document.activeElement.blur();
  m.classList.remove('open');
};
export const dismissModal = id => (onDismiss[id] ?? (() => closeModal(id)))();
export const dismissAll = () => document.querySelectorAll('.modal-overlay.open').forEach(m => dismissModal(m.id));
// A device asked to show itself: the cover flashes orange a few times, over
// whatever is on screen (tick.css), and goes back to how it was.
export function flashScreen() {
  const b = $('blackout');
  b.classList.remove('flash'); void b.offsetWidth; // a new flash starts again
  b.classList.add('flash');
}
document.addEventListener('animationend', e => { if (e.animationName === 'dev-flash') $('blackout').classList.remove('flash'); });
export const isAnyModalOpen = () => !!document.querySelector('.modal-overlay.open');
export const wireBtn = (id, fn) => $(id)?.addEventListener('click', e => { e.stopPropagation(); fn(); });
export const backdropClose = (id, fn) => $(id).addEventListener('click', e => { if (e.target === $(id)) fn(); });
