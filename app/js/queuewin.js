// The queue window: the current session (its name and its length) and the
// sessions after it. One window, used by the timer and by the remote pad;
// whoever opens it decides what OK does with what was typed.
//
// The list always ends with an empty, dimmed row to type a new session into;
// once anything is typed there it becomes a session of its own, and a new
// empty row appears under it. Rows left empty are dropped on OK.
//
// A length is minutes ("25"), or a time of day ("14:30") to count down to:
// here a colon means a time, so no brackets are needed. (In a written queue
// — a link, the pad's queue box — "5:00" is five minutes and a time of day
// is "[14:30]"; the window writes and reads that form at its edges.) So the
// target time is just the current session's length written as a time.
//
// Every session, the current one too, has a box for its own warnings: "5, 1"
// warns 5 and 1 minutes before the end. Empty, it warns as set with W.
import { $, openModal, closeModal, wireBtn, backdropClose } from './util.js';
import { parseLength, parseWarn, warnStr } from './queue.js';

// A length as the window shows it, and back to the queue's form.
const shown = e => e.raw ?? (e.at ? e.at : e.mins ? String(e.mins) : '');
const unbracket = v => String(v).trim().replace(/^\[\s*(.*?)\s*\]$/, '$1');
// A time may be written with a dot too, as many write it ("14.30"): read as a
// number that would be fourteen minutes, which is surely not what was meant.
const readLength = v => {
  const t = unbracket(v);
  return /^\d{1,2}[:.]\d{2}$/.test(t) ? parseLength('[' + t.replace('.', ':') + ']') : parseLength(t);
};
const toQueueForm = v => { const L = readLength(v); return L?.at ? `[${L.at}]` : L ? String(L.mins) : ''; };

let rows = [];          // the queue as edited, rebuilt from the fields as needed
let dragSrc = null;
let startLen = '';      // the current session's length as the window opened
let startLabel = '', startWarn = '', startQueue = ''; // and the rest, to tell what was edited
let onDone = null;
let warnFixed = false;  // no warnings can be set (a kiosk from before 0.5.0)

const lengthInput = (cls, value) => {
  const inp = document.createElement('input');
  inp.type = 'text'; inp.className = 'modal-input qr-mins ' + cls;
  inp.placeholder = 'min'; inp.title = 'Minutes, or HH:MM for a time of day';
  inp.autocomplete = 'off'; inp.spellcheck = false; inp.value = value;
  return inp;
};
const WARN_TITLE = 'Warnings, in minutes before the end: first, second (5, 1). 0 turns one off. Empty: as set with W';
const OLD_KIOSK = 'The kiosk needs updating to change this here';
const warnInput = value => {
  const inp = document.createElement('input');
  inp.type = 'text'; inp.className = 'modal-input qr-warn';
  inp.placeholder = 'warn'; inp.setAttribute('aria-label', 'Warnings');
  // Read only where they would not be sent, rather than dropped unseen.
  inp.readOnly = warnFixed; inp.title = warnFixed ? OLD_KIOSK : WARN_TITLE;
  inp.autocomplete = 'off'; inp.spellcheck = false; inp.value = value;
  return inp;
};
// Unreadable: kept as typed, as a length is.
const warnShown = e => e.rawWarn ?? warnStr(e.warn, ', ');

function buildRow(entry, idx, ghost = false) {
  const row = document.createElement('div');
  row.className = 'qr-row' + (ghost ? ' qr-ghost' : ''); row.draggable = !ghost; row.dataset.idx = idx;

  const handle = document.createElement('span');
  handle.className = 'qr-handle'; handle.textContent = '⠿';

  const labelInp = document.createElement('input');
  labelInp.type = 'text'; labelInp.className = 'modal-input qr-label';
  labelInp.placeholder = 'Name'; labelInp.maxLength = 32; labelInp.value = entry.label;
  labelInp.setAttribute('aria-label', 'Name');

  const minsInp = lengthInput('', shown(entry));
  minsInp.setAttribute('aria-label', 'Length');
  const warnInp = warnInput(warnShown(entry));

  // The empty row has no × until it is a session. (The handle and the × sit
  // outside the fields, in the window's side padding.)
  const del = document.createElement('button');
  del.className = 'qr-del'; del.textContent = '×'; del.setAttribute('aria-label', 'Remove');
  if (ghost) {
    const fields = [labelInp, minsInp, warnInp];
    const wake = () => {
      if (fields.every(f => !f.value.trim())) return;
      row.classList.remove('qr-ghost'); row.draggable = true;
      row.append(del);
      for (const f of fields) f.removeEventListener('input', wake);
      $('queue-list').append(buildRow({label: ''}, idx + 1, true));
    };
    for (const f of fields) f.addEventListener('input', wake);
  }
  del.addEventListener('click', e => {
    e.stopPropagation();
    rows = collect(); // keep edits typed into other rows
    rows.splice(idx, 1);
    rebuild();
  });

  // The marker is a line over the row dropped on: the dragged row goes in
  // just above it. Moving down, taking the row out first shifts the target
  // up by one, so it goes in one place earlier.
  const move = to => {
    if (dragSrc === null || dragSrc === to) { dragSrc = null; return; }
    rows = collect();
    const moved = rows.splice(dragSrc, 1)[0];
    rows.splice(dragSrc < to ? to - 1 : to, 0, moved);
    dragSrc = null; rebuild();
  };
  // Dragging with a mouse.
  // A drag that starts in a field is text being dragged, not the row.
  row.addEventListener('dragstart', e => {
    if (e.target instanceof HTMLInputElement) return;
    dragSrc = idx; row.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', ''); // Firefox starts no drag without data
  });
  // Ended, dropped on a row or not: nothing is being dragged any more.
  row.addEventListener('dragend', () => { row.classList.remove('dragging'); dragSrc = null; });
  row.addEventListener('dragover', e => { if (dragSrc === null) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; row.classList.add('drag-over'); });
  row.addEventListener('dragleave', () => row.classList.remove('drag-over'));
  row.addEventListener('drop', e => {
    row.classList.remove('drag-over');
    if (dragSrc === null) return; // text dropped into a field: the browser's to place
    e.preventDefault(); move(idx);
  });

  // Dragging by touch: hold the handle, then move it. Only the handle, so a
  // swipe anywhere else on a row scrolls the list; and only by touch or pen,
  // as a mouse drags the row the browser's own way, above.
  let holdTid = null, active = false;
  const rowAt = y => [...$('queue-list').querySelectorAll('.qr-row')].find(r => {
    const b = r.getBoundingClientRect(); return y >= b.top && y <= b.bottom;
  });
  const endHold = () => {
    clearTimeout(holdTid); holdTid = null; active = false;
    row.classList.remove('dragging');
    $('queue-list').querySelectorAll('.qr-row').forEach(r => r.classList.remove('drag-over'));
  };
  handle.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' || row.classList.contains('qr-ghost')) return;
    active = false;
    holdTid = setTimeout(() => { active = true; row.classList.add('dragging'); dragSrc = idx; }, 300);
  }, {passive: true});
  // The browser took the pointer over (a scroll): no hold. A mouse drag
  // cancels the pointer too, as the browser's own drag begins; that drag
  // has just set dragSrc, so only a touch hold's is forgotten here.
  row.addEventListener('pointercancel', () => { if (active || holdTid) { dragSrc = null; endHold(); } });
  row.addEventListener('pointermove', e => {
    if (!active) return;
    $('queue-list').querySelectorAll('.qr-row').forEach(r => r.classList.remove('drag-over'));
    rowAt(e.clientY)?.classList.add('drag-over');
  });
  row.addEventListener('pointerup', e => {
    const was = active;
    endHold();
    if (!was) return;
    const target = rowAt(e.clientY);
    if (target) move(+target.dataset.idx); else { dragSrc = null; rebuild(); }
  });

  row.append(handle, labelInp, minsInp, warnInp);
  if (!ghost) row.append(del);
  return row;
}

function rebuild() {
  $('queue-list').replaceChildren(...rows.map((e, i) => buildRow(e, i)), buildRow({label: ''}, rows.length, true));
}

// The sessions as typed, one per row (not the empty one at the end), so a
// row's place here is its place on screen: × and dragging go by it. A row
// emptied of everything stays as {empty}, to keep the places in step, and
// is dropped only on OK. A session with no length gets 10 minutes.
function collect() {
  return [...$('queue-list').querySelectorAll('.qr-row:not(.qr-ghost)')].map(row => {
    const label = row.querySelector('.qr-label').value.trim().slice(0, 32);
    const v = row.querySelector('.qr-mins').value.trim();
    const wv = row.querySelector('.qr-warn').value.trim();
    if (!label && !v && !wv) return {label: '', empty: true};
    // "14:30" (or "[14:30]") is a time of day, "5" a length in minutes.
    const len = readLength(v), warn = parseWarn(wv);
    // Unreadable: kept as typed (OK refuses it), so a rebuild after × or a
    // drag doesn't quietly turn it into some number of minutes.
    const w = warn ? {warn} : warn === undefined ? {rawWarn: wv} : {};
    return len ? {label, ...len, ...w} : v ? {label, raw: v, ...w} : {label, mins: 10, ...w};
  });
}
const sessions = () => collect().filter(e => !e.empty);

// current: {label, len, warn} — len as written ("25" or "[14:30]"), warn as
// shown ("5, 1"). done gets {label, len, warn, queue}: each null when it
// wasn't changed, so a running count isn't restarted by a window opened only
// to rename it.
export function openQueueWindow(current, queue, done) {
  onDone = done; warnFixed = !!current.noWarn;
  // fixed: the current session can't be changed from here (a kiosk too old).
  // noWarn: nor the warnings (a kiosk from before 0.5.0 has none).
  const titles = {'queue-current-len': 'Minutes, or HH:MM for a time of day', 'queue-current-warn': WARN_TITLE};
  for (const id of ['queue-current-label', 'queue-current-len', 'queue-current-warn']) {
    const fixed = current.fixed || (id === 'queue-current-warn' && current.noWarn);
    $(id).readOnly = !!fixed;
    $(id).title = fixed ? OLD_KIOSK : titles[id] ?? '';
  }
  $('queue-current-label').value = current.label;
  $('queue-current-len').value = startLen = unbracket(current.len);
  $('queue-current-len').classList.remove('bad');
  $('queue-current-warn').value = startWarn = current.warn ?? '';
  $('queue-current-warn').classList.remove('bad');
  // Cut as OK cuts it, so a long name left alone doesn't count as edited.
  startLabel = current.label.trim().slice(0, 32); startQueue = JSON.stringify(queue);
  rows = queue.map(e => ({...e}));
  rebuild();
  openModal('next-modal');
  $('queue-current-label').focus();
}
const close = () => closeModal('next-modal');

// done gets only what was edited (null for the rest), so a timer that moved
// on while the window was open isn't put back as it was: a session that
// loaded meanwhile isn't renamed, nor the queue it came from restored.
function commit() {
  // A session's length that can't be read: outlined, and the window stays
  // open, as for the current session's below. (It used to become a number
  // of minutes, whatever it was.)
  const bad = [...$('queue-list').querySelectorAll('.qr-row:not(.qr-ghost) :is(.qr-mins, .qr-warn)')]
    .filter(inp => inp.value.trim() && !(inp.classList.contains('qr-warn') ? parseWarn(inp.value) : readLength(inp.value)));
  for (const inp of bad) inp.classList.add('bad');
  if (bad.length) { bad[0].focus(); bad[0].select(); return; }
  const lenBox = $('queue-current-len'), len = lenBox.value.trim();
  // A length that can't be read is a typo, not "no length": an empty box
  // ends a countdown to a time, so a typo must not. Say so, and stay open.
  const lenOut = len === startLen.trim() ? null : len === '' ? '' : toQueueForm(len);
  if (lenOut === '' && len !== '') { lenBox.classList.add('bad'); lenBox.focus(); lenBox.select(); return; }
  const warnBox = $('queue-current-warn'), warn = warnBox.value.trim();
  if (parseWarn(warn) === undefined) { warnBox.classList.add('bad'); warnBox.focus(); warnBox.select(); return; }
  const label = $('queue-current-label').value.trim().slice(0, 32), queue = sessions();
  const out = {
    label: label === startLabel ? null : label,
    len: lenOut,
    warn: warn === startWarn.trim() ? null : warn,
    queue: JSON.stringify(queue) === startQueue ? null : queue,
  };
  close();
  onDone?.(out);
}
$('queue-current-len').addEventListener('input', () => $('queue-current-len').classList.remove('bad'));

wireBtn('next-set', commit);
wireBtn('next-cancel', close);
for (const id of ['queue-current-label', 'queue-current-len', 'queue-current-warn']) {
  $(id).addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); commit(); }
  });
}
// Escape closes the window from any field in it, on the pad as on the kiosk.
$('next-modal').addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); close(); } });
// Typing into a length outlined as unreadable takes the outline off.
$('next-modal').addEventListener('input', e => e.target.classList?.remove('bad'));
backdropClose('next-modal', close);
