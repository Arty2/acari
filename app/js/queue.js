// ── Queue notation ──────────────────────────────────
// A queue entry is {label, mins} or {label, at:'HH:MM'} — label may be '' —
// and may carry warn: [first, second], the session's own warning points in
// seconds before the end, either one null for "as the timer is set".
// Written as sessions separated by "|", each "name>length":
//   Break>5   or  Break>5:00    a length, in minutes or as minutes:seconds
//   Wrap>[23:30]                a countdown to that time of day
//   15  or  [23:30]             the same with no name
//   Talk>45!5,1                 warnings 5 and 1 minutes before the end;
//                               "!0:30" the first only, "!,0:30" the second
//                               only, "0" turns one off
// The length follows the last ">", so names may hold colons, commas, "@" and
// ">"; a "|" in a name is written "\|". Lengths are whole minutes: seconds
// round to the nearest minute. This is the one reader and the one writer
// of the written form: links and the remote's queue box go through them.
// The queue window (queuewin.js) reads a box differently, "14:30" being a
// time of day there, and turns what it reads into this form.
import { fmt, nextUntilMs } from './util.js';

// Whole minutes, 1–999, or 0 for "not a duration". Every source of minutes
// goes through this — links, saved data, the remote's queue — so none of them
// can produce a fractional, infinite or NaN countdown.
export const toMins = v => { const n = Math.floor(+v); return n >= 1 && n <= 999 ? n : 0; };

const p2 = n => String(n).padStart(2, '0');
const AT_RE = /^\[\s*(\d{1,2}):(\d{2})\s*\]$/;
// "5", or "5:00" (minutes:seconds) rounded to whole minutes.
const lengthMins = v => {
  const m = v.trim().match(/^(\d{1,3}):([0-5]\d)$/);
  return m ? toMins(Math.max(1, Math.round(+m[1] + m[2] / 60))) : toMins(v);
};
// ── Warning points ──────────────────────────────────
// Written as a length is, minutes or minutes:seconds, up to two hours.
const MAX_WARN = 7200;
// One point: seconds, null for none written, undefined for unreadable.
const warnSecs = v => {
  const t = v.trim(); if (!t) return null;
  const m = t.match(/^(\d{1,3})(?::([0-5]\d))?$/); if (!m) return undefined;
  const secs = +m[1] * 60 + +(m[2] ?? 0);
  return secs <= MAX_WARN ? secs : undefined;
};
// "5,1", "5", ",0:30": [first, second], null when neither is written,
// undefined when it can't be read.
export const parseWarn = v => {
  const parts = String(v).split(',');
  if (parts.length > 2) return undefined;
  const [a, b = null] = parts.map(warnSecs);
  if (a === undefined || b === undefined) return undefined;
  return a === null && b === null ? null : [a, b];
};
const warnPart = s => s === null ? '' : s % 60 ? `${Math.floor(s / 60)}:${p2(s % 60)}` : String(s / 60);
// And back: sep is "," in a written queue, ", " in a box to type in.
export const warnStr = (w, sep = ',') => !w ? '' : warnPart(w[0]) + (w[1] === null ? '' : sep + warnPart(w[1]));
// From saved data or another device: whole seconds in range, or null.
const toWarn = v => Number.isInteger(v) && v >= 0 && v <= MAX_WARN ? v : null;
export const toWarnPair = w => {
  if (!Array.isArray(w)) return null;
  const pair = [toWarn(w[0]), toWarn(w[1])];
  return pair[0] === null && pair[1] === null ? null : pair;
};
// The points a session warns at: its own; else the timer's, as set with W
// (base: [first or null, second]); else, for the first, automatic: two
// minutes before the end, five for a session longer than ten minutes, as
// two minutes' notice is too little to wrap up a 45-minute talk. The kiosk
// and a remote pad keeping time for it both decide by this.
export const warnPoints = (own, base, lenSecs) => [
  own?.[0] ?? base[0] ?? (lenSecs > 10 * 60 ? 300 : 120),
  own?.[1] ?? base[1],
];

// ── Running late or early ───────────────────────────
// When the schedule would end, from now: the current session's time left (or
// its target time), then each session after it in turn. One that counts down
// to a time of day ends then, or at once if the schedule is already past it.
// Once the clock passes that time, the next one is tomorrow's: a time more
// than half a day on is taken as today's, gone by, or a schedule running a
// minute past it would read as a day late.
const HALF_DAY = 12 * 3600000;
export function scheduleEnd(now, left, target, queue) {
  let t = target ?? now + Math.max(0, left) * 1000;
  for (const e of queue) {
    if (e.at) {
      const [h, m] = e.at.split(':').map(Number), at = nextUntilMs(h, m);
      if (at - t <= HALF_DAY) t = Math.max(t, at);
    } else t += e.mins * 60000;
  }
  return t;
}
// How far the schedule has drifted from its plan, in seconds: later than
// planned is positive. planEnd is scheduleEnd as it was when the run started.
export const driftOf = (planEnd, now, left, target, queue) =>
  Math.round((scheduleEnd(now, left, target, queue) - planEnd) / 1000);
// As the timer and the pad show it, in whole minutes, rounded down: "+3 min
// late", "−1 min early". A schedule is never kept to the second, so less
// than a minute either way shows nothing (null). driftParts splits it for
// a narrow screen, which keeps only the first part: "+3 min".
export const driftParts = d => {
  const m = Math.floor(Math.abs(d) / 60);
  return m < 1 ? null : [(d > 0 ? '+' : '\u2212') + m + ' min', d > 0 ? ' late' : ' early'];
};
export const driftText = d => driftParts(d)?.join('') ?? '';
export const driftClass = d => d > 0 ? 'late' : 'early';

// The part after the name: a time of day in brackets, or a length.
export const parseLength = v => {
  const at = v.trim().match(AT_RE);
  if (at) { const h = +at[1], m = +at[2]; return h <= 23 && m <= 59 ? {at: `${p2(h)}:${p2(m)}`} : null; }
  const mins = lengthMins(v); return mins ? {mins} : null;
};
// Warnings that can't be read are left out, and the session kept: a typo in
// them shouldn't cost the session.
export const parseEntry = raw => {
  const s = raw.trim(); if (!s) return null;
  const sep = s.lastIndexOf('>'), rest = s.slice(sep + 1), bang = rest.indexOf('!');
  const len = parseLength(bang < 0 ? rest : rest.slice(0, bang));
  if (!len) return null;
  const warn = bang < 0 ? null : parseWarn(rest.slice(bang + 1));
  return {label: sep > 0 ? s.slice(0, sep).trim().slice(0, 32) : '', ...len, ...(warn ? {warn} : {})};
};
export const parseQueue = str =>
  str.split(/(?<!\\)\|/).map(x => parseEntry(x.replaceAll('\\|', '|'))).filter(Boolean);
// A session's length as it is written: minutes, or "[HH:MM]".
export const lengthStr = e => e.at ? `[${e.at}]` : String(e.mins);
// withWarn false: for a kiosk from before 0.5.0, which would read "25!5"
// as no length at all, and drop the session.
const entryStr = (e, withWarn) => (e.label ? String(e.label).replaceAll('|', '\\|') + '>' : '') + lengthStr(e)
  + (withWarn && e.warn ? '!' + warnStr(e.warn) : '');
export const queueStr = (q, withWarn = true) => q.map(e => entryStr(e, withWarn)).join('|');
// How it reads in a line of text: "05:00", or "[HH:MM]".
export const entryTime = e => e.at ? `[${e.at}]` : p2(e.mins) + ':00';

// An entry from saved data or from another device: checked field by field,
// and dropped (null) when it can't be a session.
export const toEntry = e => {
  if (!e || typeof e !== 'object') return null;
  const label = typeof e.label === 'string' ? e.label.trim().slice(0, 32) : '';
  const warn = toWarnPair(e.warn), w = warn ? {warn} : {};
  if (typeof e.at === 'string') { const t = parseLength('[' + e.at + ']'); return t ? {label, at: t.at, ...w} : null; }
  return toMins(e.mins) ? {label, mins: toMins(e.mins), ...w} : null;
};

// ── A queue row, as the kiosk and the remote pad both list it ─────────
//       BREAK [triangle] 05:00
//        WRAP [triangle and bar] 30:00 [23:30]   — the time left, then the target
// Three cells: the name, the icon, the time. The list lays them out in
// columns (see .sq-queued in tick.css) with the icon in the middle of the
// page: names end against it, times start from it. Built from text nodes:
// names come from links and pads.
const secsUntil = at => { const [h, m] = at.split(':').map(Number); return Math.round((nextUntilMs(h, m) - Date.now()) / 1000); };
const el = (cls, text = '') => { const s = document.createElement('span'); s.className = cls; s.textContent = text; return s; };
const icon = cls => { const i = el('ico ' + cls); i.setAttribute('aria-hidden', 'true'); return i; };
export function queueRow(entry, className) {
  const row = document.createElement('div');
  row.className = className;
  const rest = el('q-rest');
  if (entry.at) {
    const left = el('q-left', fmt(secsUntil(entry.at)));
    left.dataset.at = entry.at;
    rest.append(left, ` [${entry.at}]`);
  } else {
    rest.append(entryTime(entry));
  }
  // A space between the cells, for the row read as text.
  row.append(el('q-name', entry.label), ' ', icon(entry.at ? 'ico-target' : 'ico-play'), rest);
  return row;
}
export const tickQueueRows = root => root.querySelectorAll('.q-left').forEach(el => {
  const t = fmt(secsUntil(el.dataset.at)); if (el.textContent !== t) el.textContent = t;
});

// The list shows the next three sessions; an ellipsis stands for any more.
// (The whole queue is still in the queue window and the remote's queue box.)
export const QUEUE_SHOWN = 3;
export function queueRows(queue, rowClass, moreClass) {
  const rows = queue.slice(0, QUEUE_SHOWN).map(e => queueRow(e, rowClass));
  if (queue.length > QUEUE_SHOWN) {
    const more = el(moreClass, '\u2026');
    more.title = `${queue.length - QUEUE_SHOWN} more`;
    rows.push(more);
  }
  return rows;
}
