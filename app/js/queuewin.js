// The queue window: the current session (its name and its length) and the
// sessions after it. One window, used by the timer and by the remote pad;
// whoever opens it decides what Done does with what was typed.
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
const readLength = v => {
  const t = unbracket(v);
  return /^\d{1,2}:\d{2}$/.test(t) ? parseLength('[' + t + ']') : parseLength(t);
};
const toQueueForm = v => { const L = readLength(v); return L?.at ? `[${L.at}]` : L ? String(L.mins) : ''; };

let rows = [];          // the queue as edited, rebuilt from the fields as needed
let dragSrc = null;
let startLen = '';      // the current session's length as the window opened
let onDone = null;

const lengthInput = (cls, value) => {
  const inp = document.createElement('input');
  inp.type = 'text'; inp.className = 'modal-input qr-mins ' + cls;
  inp.placeholder = 'min'; inp.title = 'Minutes, or HH:MM for a time of day';
  inp.autocomplete = 'off'; inp.spellcheck = false; inp.value = value;
  return inp;
};

function buildRow(entry, idx) {
  const row = document.createElement('div');
  row.className = 'qr-row'; row.draggable = true; row.dataset.idx = idx;

  const handle = document.createElement('span');
  handle.className = 'qr-handle'; handle.textContent = '⠿';

  const labelInp = document.createElement('input');
  labelInp.type = 'text'; labelInp.className = 'modal-input qr-label';
  labelInp.placeholder = 'Label'; labelInp.maxLength = 32; labelInp.value = entry.label;

  const minsInp = lengthInput('', shown(entry));

  const del = document.createElement('button');
  del.className = 'qr-del'; del.textContent = '×';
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
    if (e.target === del || e.target === labelInp || e.target === minsInp) return;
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

  row.append(handle, labelInp, minsInp, del);
  return row;
}

function rebuild() {
  $('queue-list').replaceChildren(...rows.map(buildRow));
}

function collect() {
  return [...$('queue-list').querySelectorAll('.qr-row')].map(row => {
    const label = row.querySelector('.qr-label').value.trim().slice(0, 32);
    const v = row.querySelector('.qr-mins').value.trim();
    // "14:30" (or "[14:30]") is a time of day, "5" a length in minutes.
    const len = readLength(v);
    return len ? {label, ...len} : {label, mins: Math.min(999, Math.max(1, parseInt(v, 10) || 1))};
  });
}

// current: {label, len} — len as written ("25" or "[14:30]"). done gets
// {label, len, queue}: len is null when the length wasn't changed, so a
// running count isn't restarted by a window opened only to rename it.
export function openQueueWindow(current, queue, done) {
  onDone = done;
  $('queue-current-label').value = current.label;
  $('queue-current-len').value = startLen = unbracket(current.len);
  rows = queue.map(e => ({...e}));
  rebuild();
  openModal('next-modal');
  $('queue-current-label').focus();
}
const close = () => closeModal('next-modal');

function commit() {
  const len = $('queue-current-len').value.trim();
  const out = {
    label: $('queue-current-label').value.trim().slice(0, 32),
    len: len === startLen.trim() ? null : toQueueForm(len),
    queue: collect().filter(e => e.mins > 0 || e.at),
  };
  close();
  onDone?.(out);
}

wireBtn('queue-add', () => {
  rows = collect();
  rows.push({label: '', mins: 10});
  rebuild();
  [...$('queue-list').querySelectorAll('.qr-label')].at(-1)?.focus();
});
wireBtn('next-set', commit);
wireBtn('next-cancel', close);
for (const id of ['queue-current-label', 'queue-current-len']) {
  $(id).addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); commit(); }
    if (e.key === 'Escape') { e.preventDefault(); close(); }
  });
}
backdropClose('next-modal', close);
