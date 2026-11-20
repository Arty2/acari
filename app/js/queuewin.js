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
import { $, openModal, closeModal, wireBtn, backdropClose } from './util.js';
import { parseLength } from './queue.js';

// A length as the window shows it, and back to the queue's form.
const shown = e => e.at ? e.at : e.mins ? String(e.mins) : '';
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
let startLabel = '', startQueue = ''; // and its name and the queue, to tell what was edited
let onDone = null;

const lengthInput = (cls, value) => {
  const inp = document.createElement('input');
  inp.type = 'text'; inp.className = 'modal-input qr-mins ' + cls;
  inp.placeholder = 'min'; inp.title = 'Minutes, or HH:MM for a time of day';
  inp.autocomplete = 'off'; inp.spellcheck = false; inp.value = value;
  return inp;
};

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

  // The empty row has no × until it is a session: a space keeps the columns.
  const del = document.createElement('button');
  del.className = 'qr-del'; del.textContent = '×'; del.setAttribute('aria-label', 'Remove');
  const delSpace = document.createElement('span');
  delSpace.className = 'qr-del-space';
  if (ghost) {
    const wake = () => {
      if (!labelInp.value.trim() && !minsInp.value.trim()) return;
      row.classList.remove('qr-ghost'); row.draggable = true;
      delSpace.replaceWith(del);
      labelInp.removeEventListener('input', wake); minsInp.removeEventListener('input', wake);
      $('queue-list').append(buildRow({label: ''}, idx + 1, true));
    };
    labelInp.addEventListener('input', wake); minsInp.addEventListener('input', wake);
  }
  del.addEventListener('click', e => {
    e.stopPropagation();
    rows = collect(); // keep edits typed into other rows
    rows.splice(idx, 1);
    rebuild();
  });

  const move = to => {
    if (dragSrc === null || dragSrc === to) { dragSrc = null; return; }
    rows = collect();
    rows.splice(to, 0, rows.splice(dragSrc, 1)[0]);
    dragSrc = null; rebuild();
  };
  // Dragging with a mouse.
  row.addEventListener('dragstart', e => { dragSrc = idx; row.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; });
  row.addEventListener('dragend', () => row.classList.remove('dragging'));
  row.addEventListener('dragover', e => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; row.classList.add('drag-over'); });
  row.addEventListener('dragleave', () => row.classList.remove('drag-over'));
  row.addEventListener('drop', e => { e.preventDefault(); row.classList.remove('drag-over'); move(idx); });

  // Dragging by touch: hold a row, then move it.
  let holdTid = null, active = false;
  const rowAt = y => [...$('queue-list').querySelectorAll('.qr-row')].find(r => {
    const b = r.getBoundingClientRect(); return y >= b.top && y <= b.bottom;
  });
  row.addEventListener('pointerdown', e => {
    if (row.classList.contains('qr-ghost') || e.target === del || e.target === labelInp || e.target === minsInp) return;
    active = false;
    holdTid = setTimeout(() => { active = true; row.classList.add('dragging'); dragSrc = idx; }, 300);
  }, {passive: true});
  row.addEventListener('pointermove', e => {
    if (!active) return;
    $('queue-list').querySelectorAll('.qr-row').forEach(r => r.classList.remove('drag-over'));
    rowAt(e.clientY)?.classList.add('drag-over');
  });
  row.addEventListener('pointerup', e => {
    clearTimeout(holdTid);
    row.classList.remove('dragging');
    if (!active) return;
    active = false;
    $('queue-list').querySelectorAll('.qr-row').forEach(r => r.classList.remove('drag-over'));
    const target = rowAt(e.clientY);
    if (target) move(+target.dataset.idx); else { dragSrc = null; rebuild(); }
  });

  row.append(handle, labelInp, minsInp, ghost ? delSpace : del);
  return row;
}

function rebuild() {
  $('queue-list').replaceChildren(...rows.map((e, i) => buildRow(e, i)), buildRow({label: ''}, rows.length, true));
}

// The sessions as typed, one per row (not the empty one at the end), so a
// row's place here is its place on screen: × and dragging go by it. A row
// emptied of both name and length stays as {empty}, to keep the places in
// step, and is dropped only on OK. A name with no length gets 10 minutes.
function collect() {
  return [...$('queue-list').querySelectorAll('.qr-row:not(.qr-ghost)')].map(row => {
    const label = row.querySelector('.qr-label').value.trim().slice(0, 32);
    const v = row.querySelector('.qr-mins').value.trim();
    if (!label && !v) return {label: '', empty: true};
    // "14:30" (or "[14:30]") is a time of day, "5" a length in minutes.
    const len = readLength(v);
    return len ? {label, ...len} : {label, mins: v ? Math.min(999, Math.max(1, parseInt(v, 10) || 1)) : 10};
  });
}
const sessions = () => collect().filter(e => !e.empty);

// current: {label, len} — len as written ("25" or "[14:30]"). done gets
// {label, len, queue}: len is null when the length wasn't changed, so a
// running count isn't restarted by a window opened only to rename it.
export function openQueueWindow(current, queue, done) {
  onDone = done;
  $('queue-current-label').value = current.label;
  $('queue-current-len').value = startLen = unbracket(current.len);
  $('queue-current-len').classList.remove('bad');
  startLabel = current.label.trim(); startQueue = JSON.stringify(queue);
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
  const lenBox = $('queue-current-len'), len = lenBox.value.trim();
  // A length that can't be read is a typo, not "no length": an empty box
  // ends a countdown to a time, so a typo must not. Say so, and stay open.
  const lenOut = len === startLen.trim() ? null : len === '' ? '' : toQueueForm(len);
  if (lenOut === '' && len !== '') { lenBox.classList.add('bad'); lenBox.focus(); lenBox.select(); return; }
  const label = $('queue-current-label').value.trim().slice(0, 32), queue = sessions();
  const out = {
    label: label === startLabel ? null : label,
    len: lenOut,
    queue: JSON.stringify(queue) === startQueue ? null : queue,
  };
  close();
  onDone?.(out);
}
$('queue-current-len').addEventListener('input', () => $('queue-current-len').classList.remove('bad'));

wireBtn('next-set', commit);
wireBtn('next-cancel', close);
for (const id of ['queue-current-label', 'queue-current-len']) {
  $(id).addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); commit(); }
    if (e.key === 'Escape') { e.preventDefault(); close(); }
  });
}
backdropClose('next-modal', close);
