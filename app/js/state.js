// The timer's state, in one object that timer.js and remote.js share: the
// count, the session and its queue, and the modes the screen is in. Also the
// settings in the link and the ones saved in the browser, which set it up.
// Functions here only read the state; what changes it is in timer.js.
import { params, PREFS_KEY, loadPrefs, absSec } from './util.js';
import { toMins, parseQueue, toEntry, warnPoints, scheduleEnd } from './queue.js';

// ── Settings in the link ──────────────────────────────
export const DEFAULT_MINS = toMins(params.get('mins')) || 10;
export const URL_LABEL    = (params.get('label') ?? '').slice(0, 32); // as long as a name may be anywhere else
const URL_NEXT_ITEMS      = parseQueue(params.get('next') ?? '');
export const URL_THEME    = params.get('theme') ?? '';
const URL_SOUND           = params.has('sound') ? +params.get('sound') : -1;
// How this screen shows the timer: the counter's size, in percent; the parts
// it hides; and overlay, a transparent page for streaming software. Each
// screen's own: not sent to the others in a remote session.
export const HIDEABLE = ['top', 'status', 'name', 'queue'];
export const toSize = v => { const n = Math.round(+v); return n >= 50 && n <= 200 ? n : null; };
export const toHide = a => Array.isArray(a) ? HIDEABLE.filter(k => a.includes(k)) : [];
const URL_SIZE            = params.has('size') ? toSize(params.get('size')) : null;
const URL_HIDE            = params.has('hide') ? toHide(params.get('hide').split(',')) : null;
// From a link only: an overlay is set up once, in the streaming software.
export const URL_OVERLAY  = params.get('overlay') === '1';

const DEFAULT_PRESETS = [
  {label:'5 min',mins:5},{label:'10 min',mins:10},{label:'25 min',mins:25},
  {label:'',mins:0},{label:'',mins:0},
];

export const S = {
  // The count. While running, the time left is resumeVal less the seconds
  // since resumeAbsSec (or, counting to a time of day, the time to it).
  totalSecs: DEFAULT_MINS * 60,
  remaining: DEFAULT_MINS * 60,
  resumeAbsSec: 0,
  resumeVal: DEFAULT_MINS * 60,
  running: false,
  // null, not -1, for "nothing drawn yet": -1 is a real value (one second
  // into overtime), and a first frame landing there was skipped.
  lastRenderedSec: null,
  // When the session started (absSec), for the time since start; null before.
  T0_ABSSEC: null,
  // When the schedule (this session and the queue) was planned to end, as
  // worked out when the session started; null before. Edits to the queue or
  // a length move it with them, so only running late or early shows as drift.
  planEnd: null,
  // What the face shows: idle, reset, run, warn, warn2, pause, ot, next, until, watch.
  uiState: 'idle',
  // A countdown to a time of day: its target (ms), its label, and its length
  // when it was set (the time to it then).
  untilTarget: null, untilLabel: '', untilLenSecs: 0,
  // The warnings set with W, for every session: warnSecs1 null is automatic
  // (see warnPoints in queue.js). sessionWarn: the current session's own,
  // from the queue, [first, second] with null for "as set with W"; or null.
  warnSecs1: null, warnSecs2: 60, sessionWarn: null,
  // The bell at the end: on (1) or off (0); bellRecord is set once it rang.
  soundMode: 0, bellRecord: null,
  customLabel: URL_LABEL,
  nextQueue: URL_NEXT_ITEMS.length ? URL_NEXT_ITEMS.slice() : [{label:'', mins:10}],
  // Sessions that have handed over to the next one, most recent last, so
  // Prev can step back. In memory only, and bounded.
  prevSessions: [],
  presets: DEFAULT_PRESETS.map(p => ({...p})),
  watchMode: false,
  // Whether the count ran when clock mode came on, to start it again when
  // clock mode goes off. Anything that loads, resets, pauses or ends the
  // session meanwhile clears it: leaving clock mode then mustn't start a
  // session nobody started.
  preWatchRunning: false,
  kioskMode: false,
  // A kiosk run from a remote is started from the remote: no hint to click.
  kioskByRemote: false,
  blackout: false,
  size: 100, hide: [],
  // This page's part in a remote session: 'solo' (none), 'host' (the kiosk that
  // holds the timer) or 'mirror' (a read-only kiosk that follows the host).
  role: 'solo',
  // The host while a remote pad drives it: it takes no clicks, taps or keys,
  // as a read-only kiosk takes none, until unlocked (remote.js).
  locked: false,
  // While the Share window previews a theme: the screen's own (state.js, ownLight).
  themeHeld: null,
};

// ── Derived ───────────────────────────────────────────
export const readOnly = () => S.role === 'mirror' || S.locked;
// The length of the countdown under way: totalSecs, or for a target time the
// time to it when it was set.
export const sessionLen = () => S.untilTarget ? S.untilLenSecs : S.totalSecs;
// The warning points in effect: [first, second], in seconds before the end.
export const warnings = () => warnPoints(S.sessionWarn, [S.warnSecs1, S.warnSecs2], sessionLen());
export const stateFor = rem => {
  const [w1, w2] = warnings();
  return rem < 0 ? 'ot' : (w2 > 0 && rem <= w2) ? 'warn2' : (w1 > 0 && rem <= w1) ? 'warn' : 'run';
};
// The count, worked out from the clock rather than kept by the frames.
export const liveRemaining = () => !S.running ? S.remaining
  : S.untilTarget ? Math.round((S.untilTarget - Date.now())/1000) : S.resumeVal - (absSec() - S.resumeAbsSec);
// Not started and not moved: the buttons that move the time change the length instead.
export const isFull = () => !S.running && !S.untilTarget && S.remaining === S.totalSecs;
// Started: a session is under way (running, paused, or counting to a time).
export const isStarted = () => S.running || S.T0_ABSSEC !== null || !!S.untilTarget;
// When the schedule would end now; and how far that is from the plan, in
// seconds (late is positive), or null with no plan.
// A running session ends at a fixed moment (the count runs in whole seconds
// from resumeAbsSec), not at now plus whole seconds left, which wobbled by a
// second as the milliseconds went by.
const currentEnd = () => S.untilTarget
  ?? (S.running ? Math.max(Date.now(), (S.resumeAbsSec + S.resumeVal) * 1000) : null);
export const projectedEnd = () => scheduleEnd(Date.now(), liveRemaining(), currentEnd(), S.nextQueue);
export const drift = () => S.planEnd === null ? null : Math.round((projectedEnd() - S.planEnd) / 1000);
// Shown only for a schedule: a queue still to come, or sessions already run.
export const showsDrift = () => S.planEnd !== null && (S.nextQueue.length > 0 || S.prevSessions.length > 0);
// An edit (a new queue, a new length) changes the plan, not the drift: d is
// the drift from before it, and stays.
export const replan = d => { if (d !== null && S.planEnd !== null) S.planEnd = projectedEnd() - d * 1000; };
export const currentSession = () => ({label: S.customLabel, mins: toMins(S.totalSecs / 60), ...(S.sessionWarn ? {warn: S.sessionWarn} : {})});
export const isLight = () => document.body.classList.contains('light');
// The theme this screen has, as saved and as told to other devices: while
// the Share window previews another (S.themeHeld), still the one before it.
export const ownLight = () => S.themeHeld ?? isLight();

// ── Prefs ─────────────────────────────────────────────
// Each saved field is checked on its own, so one bad field costs that field
// and not the rest.
const storedPrefs = loadPrefs();
// Fields a URL parameter set for this visit. savePrefs() keeps the stored
// value for these, so a share link's theme, sound, queue or label never
// replaces the user's own; changing one by hand clears its flag (setPrefOwn).
export const fromUrl = {
  theme: URL_THEME === 'light' || URL_THEME === 'dark',
  sound: [0,1].includes(URL_SOUND),
  nextQueue: URL_NEXT_ITEMS.length > 0,
  customLabel: !!URL_LABEL,
  display: URL_SIZE !== null || URL_HIDE !== null,
};
export const setPrefOwn = (...keys) => keys.forEach(k => { fromUrl[k] = false; });

{
  const p = storedPrefs;
  S.soundMode = [0,1].includes(URL_SOUND) ? URL_SOUND : p.sound === 1 ? 1 : 0;
  // A saved queue wins over the first-visit default even when empty: the user
  // cleared it, and it shouldn't come back as a 10-minute slot on reload.
  if (!URL_NEXT_ITEMS.length && Array.isArray(p.nextQueue)) S.nextQueue = p.nextQueue.map(toEntry).filter(Boolean);
  if (Array.isArray(p.presets) && p.presets.length === 5)
    S.presets = p.presets.map(e => toEntry(e) ?? {label:'', mins:0});
  const toWarn = v => typeof v === 'number' && v >= 0 && v <= 7200 ? Math.floor(v) : null;
  S.warnSecs1 = toWarn(p.warnSecs1);
  S.warnSecs2 = toWarn(p.warnSecs2) ?? S.warnSecs2;
  if (!URL_LABEL && typeof p.customLabel === 'string') S.customLabel = p.customLabel;
  const d = p.display && typeof p.display === 'object' ? p.display : {};
  S.size = URL_SIZE ?? toSize(d.size) ?? 100;
  S.hide = URL_HIDE ?? toHide(d.hide);
}

export const savePrefs = () => {
  // A read-only kiosk shows another kiosk's timer; none of it is this
  // device's to save.
  if (S.role === 'mirror') return;
  const now = {
    theme: ownLight() ? 'light' : 'dark',
    sound: S.soundMode, nextQueue: S.nextQueue, presets: S.presets,
    warnSecs1: S.warnSecs1, warnSecs2: S.warnSecs2, customLabel: S.customLabel,
    display: {size: S.size, hide: S.hide},
  };
  for (const k in fromUrl) if (fromUrl[k]) { if (k in storedPrefs) now[k] = storedPrefs[k]; else delete now[k]; }
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(now)); } catch {}
};

export const hardReset = () => { try { localStorage.removeItem(PREFS_KEY); } catch {} history.replaceState(null, '', location.pathname); location.reload(); };
