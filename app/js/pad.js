// The remote pad: the page opened with #remote=CODE. It shows the kiosk's
// timer, sends it commands, and keeps the timer going if the kiosk is lost.
// Loaded by main.js instead of timer.js.
import { $, pad, fmt, nextUntilMs, codeParam, remoteUrl, kioskUrl, go, haptic,
  openModal, closeModal, wireBtn, backdropClose, flashScreen, setTitle, titleState, shareOrCopy, CODE_RE } from './util.js';
import { parseQueue, parseLength, parseWarn, queueStr, queueRows, toMins, warnStr, warnPoints,
  scheduleEnd, driftOf, driftParts, driftClass, toEntry, toWarnPair } from './queue.js';
import { clientLink, LOST_MS } from './transport.js';
import { qrSvg } from './qr.js';
import { openQueueWindow } from './queuewin.js';

// A new version is taken (main.js) only by a pad with no timer to control,
// and nothing open: a reload would drop its link to the kiosk.
// Nor while a code is being typed into it, nor once its own timer (a pad
// with no code is one) has been used: a reload would drop that too.
export const canUpdate = () => !CODE && !model?.touched && !document.querySelector('.modal-overlay.open')
  && !(document.activeElement instanceof HTMLInputElement && document.activeElement.value);

// #remote=CODE opens the pad for that timer. #remote with no code, or one
// that can't be a code, still opens the pad, waiting for a code to be typed.
const CODE = codeParam('remote');

$('remote-pad').classList.add('open');
setTitle('', 'Remote'); // the time joins it at the first render, below
$('app').style.display = 'none';
$('toolbar').style.display = 'none';
// The kiosk's top line, elapsed time left and clock right, reused as is:
// moved into the pad under its status bar. The clock is this device's; the
// elapsed time is the kiosk's, from its snapshots.
const topBar = $('top-bar'), sessionEl = $('session-timer'), wallClock = $('wall-clock');
$('rc-preview').prepend(topBar);
const narrowPad = matchMedia('(max-width:420px)'); // as in tick.css
topBar.classList.add('in-pad');
const tickClock = () => { const d = new Date(); wallClock.textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
tickClock(); setInterval(tickClock, 250);

const statusBar = $('remote-status-bar');
const stateDisp = $('remote-state-display');
const labelDisp = $('remote-label-display');

const STATE_COLORS = {
  idle:'var(--c-idle)',run:'var(--c-run)',warn:'var(--c-warn)',warn2:'var(--c-warn)',
  pause:'var(--c-pause)',ot:'var(--c-ot)',reset:'var(--c-reset)',
  next:'var(--c-next)',until:'var(--c-until)',watch:'var(--c-watch)'
};
const ADJ_BTNS = [...document.querySelectorAll('.rc-btn[data-rc^="adj:"]')];

const oldKiosk = snap => !!snap && !('theme' in snap);
// A kiosk from before 0.5.0 has no warnings of a session's own, and would
// read "Talk>25!5" as no length at all, dropping the session: it is sent
// queues without them.
const noWarnKiosk = snap => !!snap && !('warnBase' in snap);
function rcApplyState(snap) {
  // Clock mode: the kiosk shows the time of day and nothing of the timer,
  // which runs on behind it; so does the picture of it.
  const watch = !!snap.watch;
  const now = new Date();
  stateDisp.textContent = watch ? `${pad(now.getHours())}:${pad(now.getMinutes())}` : fmt(snap.remaining);
  // While the kiosk is lost the time is this pad's own copy: the frame of the
  // picture goes dashed.
  $('rc-preview').classList.toggle('lost', kioskLost());
  stateDisp.style.color = watch ? STATE_COLORS.watch : STATE_COLORS[snap.uiState] ?? 'var(--fg)';
  // The colour already says running, paused or overtime; the line under
  // the time is for the session's name, and stays empty without one.
  labelDisp.textContent = watch ? '' : snap.customLabel || '';
  // The word the kiosk writes over the time when it is paused or over.
  const word = watch ? '' : {pause: 'Paused', ot: 'Overtime'}[snap.uiState] ?? '';
  const sl = $('rc-state-label');
  sl.textContent = word; sl.style.color = word ? STATE_COLORS[snap.uiState] : '';
  // The picture follows the kiosk: its theme, and dimmed while it is covered.
  const preview = $('rc-preview');
  const light = snap.theme === 'light';
  preview.classList.toggle('light', light);
  preview.classList.toggle('dark', snap.theme === 'dark');
  preview.classList.toggle('black', !!snap.black);
  preview.classList.toggle('watch', watch);
  // The button names the face on screen, as the kiosk's own does.
  const wb = $('rc-watch');
  wb.textContent = watch ? 'Clock' : 'Timer'; // the face on screen; a press switches
  wb.classList.toggle('hi-watch', watch);
  // A kiosk from before 0.4.2 (its state has no theme) can't switch to its
  // clock or its theme from here: those buttons are greyed out, not ignored.
  const legacy = oldKiosk(snap);
  const needs = legacy ? 'The kiosk needs updating for this' : '';
  wb.disabled = legacy; wb.title = needs;
  $('rc-theme').disabled = legacy; $('rc-theme').title = needs;
  // The message the kiosk shows, until it is cleared there.
  if (typeof snap.msg === 'string') previewMsg(snap.msg);
  // The queue, as the kiosk shows it: a NEXT heading, then one row per
  // session with its length and name. Built from text nodes only — names
  // come from whoever set the queue.
  const qd = $('rc-queue-display');
  qd.replaceChildren();
  if (!watch && Array.isArray(snap.nextQueue) && snap.nextQueue.length) {
    const head = document.createElement('div'); head.className = 'rc-q-head'; head.textContent = 'Next';
    qd.append(head);
    qd.append(...queueRows(snap.nextQueue, 'rc-q-row', 'rc-q-more'));
  }
  // The queue box: written in the same form the box reads (and a share
  // link uses), unless it is being edited.
  if (!rcQueueDirty && document.activeElement !== rcQueueInput && Array.isArray(snap.nextQueue))
    rcQueueInput.value = queueStr(snap.nextQueue);
  // Black is lit while the kiosk is covered. It covers in the kiosk's
  // background colour, so in the light theme it is White.
  $('rc-black').classList.toggle('on', !!snap.black);
  $('rc-black').setAttribute('aria-pressed', String(!!snap.black));
  $('rc-black').querySelector('.lbl').textContent = light ? 'White' : 'Black';
  // Prev and Next are greyed out when there's nowhere to go.
  $('rc-prev').disabled = !snap.prevCount || kioskLost(); // the history lives on the kiosk
  $('rc-next').disabled = !(snap.nextQueue?.length);
  // Nothing to reset before the start; and the minute buttons work on a
  // running count, or on the length of one that hasn't started.
  // In clock mode the timer isn't on screen: reset, start and the minute
  // buttons wait until it is back.
  $('rc-reset').disabled = !snap.started || watch;
  for (const b of ADJ_BTNS) b.disabled = watch || !!snap.untilTarget || !(snap.running || snap.full);
  // Start and pause share one button, which says what a press will do.
  const tg = $('rc-toggle');
  tg.querySelector('.ico').className = 'ico ' + (snap.running ? 'ico-pause' : 'ico-play');
  tg.querySelector('.lbl').textContent = snap.running ? 'Pause' : 'Start';
  tg.classList.toggle('hi-pause', !!snap.running);
  tg.classList.toggle('hi-start', !snap.running);
  // In overtime the count is past its end: pausing it would hide how far.
  tg.disabled = watch || (!!snap.running && snap.uiState === 'ot');
  renderWho(snap);
}

// ── Who is there ──────────────────────────────────────────────────
// More than this pad and one kiosk: the bar counts kiosks and remotes. A
// press on the count, or on Connected, lists them, from the kiosk's own list (a kiosk before 0.6.0 sends
// the counts only). Names and addresses come from other devices: text only.
const whoBtn = $('rc-others');
// Text from another device, or from storage: a string, cut to n, or ''.
const str = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
const el = (tag, cls, text) => Object.assign(document.createElement(tag), {className: cls, textContent: text ?? ''});
// A kiosk is an eye (it shows the timer); a remote is an open palm (it
// works it). Lines in the text's colour, on a 24-unit grid, each centred on
// it, so that both sit on the middle of the line beside them.
const ICONS = {
  kiosk: ['M2.5 12C5 7.5 8.3 5.5 12 5.5s7 2 9.5 6.5c-2.5 4.5-5.8 6.5-9.5 6.5S5 16.5 2.5 12Z', 'M12 9.2a2.8 2.8 0 1 0 0 5.6a2.8 2.8 0 1 0 0-5.6Z'],
  pad: ['M8.25 12V6', 'M11.75 10.5V3', 'M15.25 10.5V3.5', 'M18.75 11.5V6',
    'M8.25 12V15C8.25 18.8 10.55 21 13.75 21S18.75 18.8 18.75 15.5V11.5', 'M8.25 15L5.25 11.5'],
};
const SVG_NS = 'http://www.w3.org/2000/svg';
const icon = kind => {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'dev-ico dev-' + kind);
  for (const d of ICONS[kind]) { const p = document.createElementNS(SVG_NS, 'path'); p.setAttribute('d', d); svg.append(p); }
  return svg;
};
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
function renderWho(snap) {
  const kiosks = Math.max(1, snap.kiosks | 0), remotes = Math.max(1, snap.remotes | 0);
  const lost = kioskLost();
  const show = !lost && (kiosks > 1 || remotes > 1);
  whoBtn.hidden = !show;
  if (lost) { closeModal('rc-who-modal'); return; }
  const label = `${plural(kiosks, 'kiosk')}, ${plural(remotes, 'remote')}`;
  if (show && whoBtn.title !== label) {
    // An eye and a palm, each with its count.
    whoBtn.replaceChildren(icon('kiosk'), el('span', 'who-n', String(kiosks)),
      icon('pad'), el('span', 'who-n', String(remotes)));
    whoBtn.title = label; whoBtn.setAttribute('aria-label', label + ': list them');
  }
  if ($('rc-who-modal').classList.contains('open')) renderWhoList(snap);
}
const NET = {lan: 'Local', net: 'Internet', relay: 'Relayed'};
// The kiosk's own address is not in its list (it can't see itself from
// outside): this pad asks its connection, when the window opens.
let hostWhere = null;
let whoKey = '';
// One row a device, as a button: its address in colour, then how it is
// reached and what it is; its role at the end. A press flashes that device's
// screen, to tell which is which. One that has gone stays a while, dashed,
// and can't be flashed.
function renderWhoList(snap) {
  // Drawn again only when something in it changed (the pad draws 4 times a
  // second).
  const key = JSON.stringify([snap.who, snap.kiosks, snap.remotes, hostWhere]);
  if (key === whoKey) return;
  whoKey = key;
  const list = $('rc-who-list');
  if (!Array.isArray(snap.who)) {
    list.replaceChildren(el('p', 'rm-note', `${plural(Math.max(1, snap.kiosks | 0), 'kiosk')} and ${plural(Math.max(1, snap.remotes | 0), 'remote')}. The kiosk needs updating to list them.`));
    return;
  }
  const who = snap.who.slice(0, 80).filter(w => w && typeof w === 'object');
  const me = who.find(w => w.id === link?.cid);
  const row = w => {
    const mine = w === me, host = w.role === 'host', gone = !!w.gone;
    // Where it is: the kiosk's own by this pad's connection to it; a device
    // in this browser has no address to show; a browser may hide one.
    const bc = host ? me?.via === 'bc' : w.via === 'bc';
    const at = host ? hostWhere : w.via === 'p2p' ? {addr: str(w.addr, 45), net: str(w.net, 8)} : null;
    // Most browsers hide a device's local address (a .local name stands in
    // for it), and it is unknown until the connection is asked: then a word,
    // in capitals (tick.css), where an address would be.
    // A tab in the kiosk's browser has no address to show: it is another tab
    // there (this pad's own row, when this pad is one, is this tab).
    const title = bc ? (mine ? 'This tab' : 'Other tab') : at?.addr || 'Address unknown';
    const net = bc ? 'Local' : NET[at?.net] ?? '';
    const btn = el('button', 'who-row' + (host ? ' main' : '') + (gone ? ' gone' : '') + (mine ? ' me' : ''));
    btn.type = 'button'; btn.disabled = gone;
    const top = el('div', 'who-top');
    top.append(icon(w.role === 'pad' ? 'pad' : 'kiosk'), el('span', 'who-addr' + (!bc && !at?.addr ? ' who-noaddr' : ''), title));
    // This pad: a dot where the others have their role.
    if (mine) top.append(Object.assign(el('span', 'who-me-dot'), {title: 'This remote'}));
    else top.append(el('span', 'who-tag', gone ? 'disconnected' : host ? 'main' : w.role === 'mirror' ? 'read only' : ''));
    const sub = el('div', 'who-sub');
    if (net) sub.append(el('span', 'who-net', net), ' · ');
    sub.append(el('span', '', str(w.dev, 32) || 'Unknown device'));
    btn.append(top, sub);
    btn.setAttribute('aria-label', `${title}, ${net ? net + ', ' : ''}${str(w.dev, 32)}${gone ? ', disconnected' : ': flash its screen'}`);
    if (!gone) btn.addEventListener('click', () => {
      haptic();
      if (mine) flashScreen(); else link?.send({type: 'flash', id: str(w.id, 16)});
    });
    const li = el('li', ''); li.append(btn);
    return li;
  };
  // Those here first, then those gone; the count is of those here.
  const section = (title, ws) => {
    if (!ws.length) return [];
    const ul = el('ul', 'who-list');
    ul.append(...ws.filter(w => !w.gone).map(row), ...ws.filter(w => w.gone).map(row));
    return [el('div', 'who-head', `${title} · ${ws.filter(w => !w.gone).length}`), ul];
  };
  list.replaceChildren(
    ...section('Kiosks', who.filter(w => w.role === 'host' || w.role === 'mirror')),
    ...section('Remotes', who.filter(w => w.role === 'pad')));
}
// The count, or the status itself, opens the list while connected.
const openWho = () => {
  if (kioskLost()) return;
  haptic();
  whoKey = ''; renderWhoList(model); openModal('rc-who-modal');
  link?.peerAddr().then(a => { hostWhere = a; if (model) renderWhoList(model); });
};
whoBtn.addEventListener('click', openWho);
statusBar.addEventListener('click', openWho);
wireBtn('rc-who-close', () => closeModal('rc-who-modal'));
backdropClose('rc-who-modal', () => closeModal('rc-who-modal'));

function rcSetStatus(s, msg) {
  statusBar.textContent = msg;
  statusBar.className   = s === 'conn' ? 'conn' : s === 'err' ? 'err' : '';
}

let link = null;

// Commands go over every open transport (WebRTC and BroadcastChannel), so
// a pad in the same browser reaches the kiosk twice; the id lets it run once.
let rcCmdSeq = 0;
const rcCmdBase = Math.random().toString(36).slice(2, 8);
function sendCmd(cmd) {
  // While the kiosk is lost, this pad's copy is the timer: commands act on it.
  // So do they while its own timer waits to be handed to a kiosk that has
  // opened a link but not yet sent its state: sent, they'd be undone by it.
  if (kioskLost() || model.touched) { localCmd(cmd); return; }
  link?.send({type:'cmd', cmd, id: `${rcCmdBase}-${++rcCmdSeq}`});
}

document.querySelectorAll('.rc-btn[data-rc]').forEach(btn => {
  btn.addEventListener('click', () => {
    // The click that ends a long press has had its say (a time, not a flag:
    // a hold that slid off the button sends no click, and a flag left set
    // would eat the next press, from the keyboard too).
    if (Date.now() - (+btn.dataset.heldAt || 0) < 600) { delete btn.dataset.heldAt; return; }
    haptic(); sendCmd(btn.dataset.rc);
  });
});
// Bell, held for a second: three rings of a theater bell instead. The release that ends
// the hold then doesn't ring the bell as well.
const HOLD_MS = 1000;
{
  const bell = document.querySelector('.rc-btn[data-rc="bell"]');
  let tid = null, rang = false;
  const cancel = () => { clearTimeout(tid); tid = null; };
  bell.addEventListener('pointerdown', () => {
    cancel(); rang = false;
    tid = setTimeout(() => {
      tid = null; rang = true;
      try { navigator.vibrate?.([60, 40, 60]); } catch {}
      sendCmd(oldKiosk(model) ? 'bell' : 'callbells'); // a kiosk before 0.4.2 has only the bell
    }, HOLD_MS);
  });
  // Let go after the theater bells: the click that comes with this release is not
  // a press. Marked with the time of release, which the click checks.
  bell.addEventListener('pointerup', () => { if (rang) bell.dataset.heldAt = String(Date.now()); rang = false; });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) bell.addEventListener(ev, cancel);
  // A held finger on a phone would otherwise open the page's context menu.
  bell.addEventListener('contextmenu', e => e.preventDefault());
}

// The queue box follows the kiosk's queue until someone starts editing it;
// Set sends it back, and an empty box clears the queue.
const rcQueueSend = $('rc-queue-send'), rcQueueInput = $('rc-queue-input');
let rcQueueDirty = false;
rcQueueInput.addEventListener('input', () => { rcQueueDirty = true; });
const sendQueue = () => {
  const text = rcQueueInput.value.trim();
  haptic(); sendCmd('setQueue:' + (noWarnKiosk(model) ? queueStr(parseQueue(text), false) : text));
  rcQueueDirty = false; rcQueueInput.blur();
};
rcQueueSend.addEventListener('click', sendQueue);
// Queue: the queue window, as on the kiosk, with the current session's name
// and length. It is moved into the pad, so it shows over it at the pad's size.
$('remote-pad').append($('next-modal'));
$('rc-queue-open').addEventListener('click', () => {
  haptic();
  const len = model.untilTarget ? `[${String(model.untilLabel ?? '').replace(/^\u25B6\s*/, '')}]` : String(toMins(model.totalSecs / 60) || '');
  // A kiosk from before 0.4.2 takes only the queue: the current session's
  // row is shown but can't be changed.
  const noWarn = noWarnKiosk(model);
  openQueueWindow({label: model.customLabel || '', len, warn: warnStr(model.sessionWarn, ', '), fixed: oldKiosk(model), noWarn},
    model.nextQueue ?? [], ({label, len, warn, queue}) => {
    // Only what was edited (the rest is null): the kiosk may have moved on
    // while the window was open, and mustn't be put back as it was.
    if (noWarn) warn = null;
    if (label !== null || len !== null || warn !== null) sendCmd('setCurrent:' + JSON.stringify({label, len, warn}));
    if (queue) { sendCmd('setQueue:' + queueStr(queue, !noWarn)); rcQueueDirty = false; }
  });
});
rcQueueInput.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); sendQueue(); } });

// Operator message: typed here, shown on the kiosk for the presenter.
const rcMsgInput = $('rc-msg-input');
const rcMsgSend = $('rc-msg-send'), rcMsgPreview = $('rc-msg-preview');
const sendMsg = text => { haptic(); link?.send({type:'opMsg', text}); };
// One button. It hides the message when the kiosk already shows what is in
// the box, or the box is empty and a message is up; it sends, in the message
// band's orange, when the box holds something else; with neither it does
// nothing. The box keeps its text either way, to send again.
const shownMsg = () => rcMsgPreview.hidden ? '' : rcMsgPreview.textContent;
const msgAction = () => {
  const typed = rcMsgInput.value.trim(), shown = shownMsg();
  return shown && (!typed || typed === shown) ? 'clear' : typed ? 'send' : '';
};
const msgButtons = () => {
  const act = msgAction();
  rcMsgSend.textContent = act === 'clear' ? 'Hide' : 'Send';
  rcMsgSend.disabled = !act;
  rcMsgSend.classList.toggle('hi-warn', act === 'send');
};
// The message as the kiosk shows it, until it is cleared there. The kiosk
// says when it puts one up (to every pad, so all of them see it), and its
// state carries it, for a pad that joins later.
function previewMsg(text) {
  if (text === shownMsg()) return;
  rcMsgPreview.textContent = text; rcMsgPreview.hidden = !text;
  msgButtons();
}
rcMsgInput.addEventListener('input', msgButtons);
rcMsgSend.addEventListener('click', () => {
  const act = msgAction();
  // The box keeps what was sent, so the button turns to Hide once it shows.
  if (act === 'send') sendMsg(rcMsgInput.value.trim());
  if (act === 'clear') sendMsg('');
  msgButtons();
});
msgButtons();
rcMsgInput.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); rcMsgSend.click(); } });

// The code field: shows this pad's code; Enter on another code switches to
// that timer (a fresh page, so nothing of the old connection lingers).
const codeInput = $('rc-code-input');
codeInput.value = CODE;
codeInput.addEventListener('input', () => {
  codeInput.value = codeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  codeInput.classList.toggle('bad', codeInput.value.length === 6 && !CODE_RE.test(codeInput.value));
});
codeInput.addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  const code = codeInput.value.trim().toUpperCase();
  if (!CODE_RE.test(code)) { codeInput.classList.add('bad'); return; }
  if (code !== CODE) { carryOut(); go(remoteUrl(code)); }
});

// Another kiosk: a link and QR code that open one more screen for this
// timer. It follows the kiosk that is there, or takes over from one that is
// lost and carries on with the timer this pad hands it.
const newKioskUrl = kioskUrl(CODE);
$('rc-new-kiosk').disabled = !CODE;
if (CODE) { const mini = qrSvg(newKioskUrl); if (mini) $('rc-new-kiosk').append(mini); }
$('rc-new-kiosk').addEventListener('click', () => {
  haptic();
  const svg = qrSvg(newKioskUrl);
  $('rc-kiosk-qr').replaceChildren(...(svg ? [svg] : []));
  $('rc-kiosk-url').textContent = newKioskUrl; // shown with the QR, for copying by eye
  openModal('rc-kiosk-modal');
});
wireBtn('rc-kiosk-close', () => closeModal('rc-kiosk-modal'));
wireBtn('rc-kiosk-open', () => window.open(newKioskUrl, '_blank'));
// The device's share window, as the timer's own share does; a copy without one.
wireBtn('rc-kiosk-share', () => shareOrCopy(newKioskUrl, 'Acari kiosk'));
backdropClose('rc-kiosk-modal', () => closeModal('rc-kiosk-modal'));
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeModal('rc-kiosk-modal'); closeModal('rc-who-modal'); closeModal('next-modal'); } });

// ── The pad's copy of the timer ──────────────────────────────────
// The last state the kiosk sent (model) and when (modelAt); a running count
// moves on from there by the clock. While the kiosk answers, it is a view
// of the kiosk. While the kiosk is lost, it is the timer: it keeps counting,
// the buttons act on it, and when the kiosk answers again it is sent over
// and wins — the kiosk was the one out of touch. Except when this pad knows
// it was itself offline: then the kiosk's timer wins, and the pad adopts it.
let model, modelAt = 0, lastHeardAt = 0, padWasOffline = false, rcHeard = false;
// Before any kiosk has answered (or with no code at all), the pad is a
// timer of its own, as a new kiosk would start: ten minutes, its warnings
// at 2 and 1 minutes, nothing queued. Once used (touched), it goes to the
// kiosk when one answers, as a copy kept while a kiosk was lost does; left
// as it was, the kiosk's own timer is shown instead.
const PAD_MINS = 10;
model = {type: 'state', fresh: true, touched: false, uiState: 'idle', running: false,
  remaining: PAD_MINS * 60, totalSecs: PAD_MINS * 60, customLabel: '', nextQueue: [],
  untilTarget: null, untilLabel: '', untilLen: null, prevCount: 0,
  warnBase: [null, 60], sessionWarn: null, // as a new kiosk's: no first warning set, the second at 1 minute
  black: false, watch: false, msg: '', theme: 'dark', started: false, full: true,
  remotes: 1, kiosks: 1, elapsed: null, planEnd: null, drift: null,
  // Dark only as a default to draw the picture with: handed to a kiosk, it
  // mustn't turn that screen's own theme dark (rcOnState leaves it out).
  themeUnset: true};
// Its warnings worked out as the kiosk would (2 and 1 minutes for these 10).
[model.warn1, model.warn2] = warnPoints(null, model.warnBase, PAD_MINS * 60);
modelAt = Date.now();

// A pad's own timer, once used, survives the reload a typed code makes
// (go): carried in this tab's sessionStorage for a minute, read once, and
// checked field by field like anything that comes back from storage.
const CARRY = 'acari_pad_carry', CARRY_MS = 60_000;
function carryOut() {
  if (!model.touched) return;
  rebase();
  try { sessionStorage.setItem(CARRY, JSON.stringify({at: Date.now(), m: model})); } catch {}
}
function carryIn() {
  let c = null;
  try { c = JSON.parse(sessionStorage.getItem(CARRY) ?? 'null'); sessionStorage.removeItem(CARRY); } catch {}
  const m = c?.m, age = Date.now() - c?.at;
  if (!m || typeof m !== 'object' || !(age >= 0 && age < CARRY_MS)) return;
  const num = (v, lo, hi) => Number.isFinite(v) && v >= lo && v <= hi ? v : null;
  const total = num(m.totalSecs, 60, 999 * 60), rem = num(m.remaining, -(99 * 60 + 59), 999 * 60);
  if (total === null || rem === null) return;
  const until = num(m.untilTarget, 0, Infinity), running = m.running === true;
  // The seconds the reload took, on a running count (a countdown to a time
  // keeps its own).
  const moved = running && until === null ? Math.floor(age / 1000) : 0;
  const elapsed = num(m.elapsed, 0, Infinity);
  Object.assign(model, {
    totalSecs: total, remaining: rem - moved, running, untilTarget: until, untilLabel: until ? str(m.untilLabel, 12) : '',
    customLabel: str(m.customLabel, 32),
    nextQueue: Array.isArray(m.nextQueue) ? m.nextQueue.map(toEntry).filter(Boolean) : [],
    elapsed: elapsed === null ? null : elapsed + Math.floor(age / 1000), planEnd: num(m.planEnd, 0, Infinity),
    sessionWarn: toWarnPair(m.sessionWarn), warn1: num(m.warn1, 0, 7200) ?? model.warn1, warn2: num(m.warn2, 0, 7200) ?? model.warn2,
    theme: m.theme === 'light' ? 'light' : 'dark', themeUnset: m.themeUnset === true,
    black: m.black === true, watch: m.watch === true,
    touched: true, fresh: false,
  });
}
// When the session on the pad's copy ends: fixed while it runs (from when
// the kiosk's figure came), so the lateness doesn't wobble by a second.
const modelEnd = () => model.untilTarget
  ?? (model.running ? Math.max(Date.now(), modelAt + model.remaining * 1000) : null);
// Lost, or never heard: either way the pad's copy is the timer.
const kioskLost = () => !rcHeard || Date.now() - lastHeardAt >= LOST_MS;
const modelRemaining = () => model.untilTarget ? Math.round((model.untilTarget - Date.now()) / 1000)
  : model.running ? model.remaining - Math.floor((Date.now() - modelAt) / 1000)
  : model.remaining;
const rebase = () => {
  const moved = Math.floor((Date.now() - modelAt) / 1000);
  model = {...model, remaining: modelRemaining(), elapsed: Number.isFinite(model.elapsed) ? model.elapsed + moved : model.elapsed};
  modelAt = Date.now();
};
// What the kiosk would say of the copy, worked out here while it can't.
const localUi = rem => model.untilTarget ? (rem < 0 ? 'ot' : 'until')
  : rem < 0 ? 'ot'
  : !model.running ? (rem === model.totalSecs ? 'idle' : 'pause')
  : (model.warn2 > 0 && rem <= model.warn2) ? 'warn2'
  : (model.warn1 > 0 && rem <= model.warn1) ? 'warn' : 'run';
const localFlags = rem => ({
  started: !!model.running || Number.isFinite(model.elapsed) || !!model.untilTarget,
  full: !model.running && !model.untilTarget && rem === model.totalSecs,
});
// The next session taken into the pad's copy, as the kiosk would load it,
// its own warnings with it (only known for a kiosk that sends warnBase).
const loadLocal = (m, e) => {
  const [h, mm] = (e.at ?? '').split(':').map(Number);
  if (Array.isArray(m.warnBase)) {
    const len = e.at ? Math.round((nextUntilMs(h, mm) - Date.now()) / 1000) : e.mins * 60;
    [m.warn1, m.warn2] = warnPoints(e.warn, m.warnBase, len);
    m.sessionWarn = e.warn ?? null;
  }
  return e.at
    ? Object.assign(m, {customLabel: e.label || '', untilTarget: nextUntilMs(h, mm), untilLabel: '▶ ' + e.at, running: true})
    : Object.assign(m, {customLabel: e.label || '', totalSecs: e.mins*60, remaining: e.mins*60, untilTarget: null, untilLabel: ''});
};
function localCmd(cmd) {
  rebase();
  if (!rcHeard) Object.assign(model, {touched: true, fresh: false});
  const m = model, untilOn = !!m.untilTarget;
  // The drift before this command: an edit to the queue or the current
  // session moves the plan with it, as on the kiosk.
  const endNow = () => scheduleEnd(Date.now(), m.remaining, m.untilTarget, m.nextQueue ?? []);
  const drift0 = Number.isFinite(m.planEnd) ? endNow() - m.planEnd : null;
  if (cmd === 'toggle' || cmd === 'start' || cmd === 'pause') {
    if (!untilOn) m.running = cmd === 'start' ? true : cmd === 'pause' ? false : !m.running;
    // A first start begins the session, and plans the schedule.
    if (m.running && !Number.isFinite(m.elapsed)) { m.elapsed = 0; m.planEnd = endNow(); }
  } else if (cmd.startsWith('adj:')) {
    const n = parseInt(cmd.slice(4), 10);
    if (!Number.isFinite(n) || untilOn) { /* nothing to move */ }
    else if (m.running) m.remaining = Math.max(-(99*60+59), m.remaining + n*60);
    // Not started: the buttons change the length, as they do on the kiosk.
    else if (m.remaining === m.totalSecs) m.remaining = m.totalSecs = Math.min(999, Math.max(1, Math.round(m.totalSecs/60) + n)) * 60;
  } else if (cmd === 'reset') {
    Object.assign(m, {running: false, remaining: m.totalSecs, untilTarget: null, untilLabel: '', elapsed: null, planEnd: null});
  } else if (cmd === 'next' && m.nextQueue?.length) {
    const [e, ...rest] = m.nextQueue;
    Object.assign(m, {nextQueue: rest, running: false, uiState: 'next'});
    loadLocal(m, e);
  } else if (cmd.startsWith('setQueue:')) {
    m.nextQueue = parseQueue(cmd.slice(9));
  } else if (cmd === 'watch') {
    m.watch = !m.watch;
  } else if (cmd === 'theme') {
    m.theme = m.theme === 'light' ? 'dark' : 'light'; m.themeUnset = false;
  } else if (cmd.startsWith('setCurrent:')) {
    // As the kiosk would take it, worked out on the pad's copy.
    let c = null; try { c = JSON.parse(cmd.slice(11)); } catch {}
    if (c && typeof c.label === 'string') m.customLabel = c.label.slice(0, 32);
    const L = c && typeof c.len === 'string' ? parseLength(c.len) : null;
    if (L?.at) {
      const [h, mm] = L.at.split(':').map(Number);
      Object.assign(m, {untilTarget: nextUntilMs(h, mm), untilLabel: '▶ ' + L.at, running: true});
    } else if (L?.mins) {
      Object.assign(m, {untilTarget: null, untilLabel: '', totalSecs: L.mins*60, remaining: L.mins*60});
    } else if (c?.len === '' && m.untilTarget) {
      // An emptied length ends a countdown to a time, as on the kiosk.
      Object.assign(m, {untilTarget: null, untilLabel: '', running: false, remaining: m.totalSecs});
    }
    // Its own warnings, and the points they make with the new length.
    if (Array.isArray(m.warnBase)) {
      const w = typeof c?.warn === 'string' ? parseWarn(c.warn) : undefined;
      if (w !== undefined) m.sessionWarn = w;
      const len = m.untilTarget ? Math.round((m.untilTarget - Date.now()) / 1000) : m.totalSecs;
      [m.warn1, m.warn2] = warnPoints(m.sessionWarn, m.warnBase, len);
    }
  } else if (cmd === 'black') {
    m.black = !m.black; // takes effect on the kiosk with the sync when it's back
  }
  if (drift0 !== null && (cmd.startsWith('setQueue:') || cmd.startsWith('setCurrent:'))) m.planEnd = endNow() - drift0;
  rcRender();
}
// Drawn from the copy four times a second, so the count runs smoothly and
// carries on by itself when the kiosk stops answering.
function rcRender() {
  let rem = modelRemaining();
  const lost = kioskLost();
  if (lost && model.running && !model.untilTarget && rem < 0 && model.nextQueue?.length) {
    // Time ran out with the kiosk away: hand over to the next session here,
    // as the kiosk would have.
    const [e, ...rest] = model.nextQueue;
    model = loadLocal({...model, nextQueue: rest}, e);
    modelAt = Date.now(); rem = modelRemaining();
  }
  setTitle(titleState(model.running, rem), 'Remote');
  rcApplyState({...model, remaining: rem, ...(lost ? {uiState: localUi(rem), ...localFlags(rem)} : {})});
  // How far the schedule runs late or early, by the kiosk's plan (a kiosk
  // from before 0.5.0 sends none); only for a queue, as on the kiosk.
  const d = Number.isFinite(model.planEnd) && (model.nextQueue?.length || model.prevCount)
    ? driftOf(model.planEnd, Date.now(), rem, modelEnd(), model.nextQueue) : null;
  // Centred over the preview, in the status bar; on a phone, whose status
  // bar has no room in the middle, in the preview's top line instead,
  // between the time since start and the clock, where the kiosk shows it.
  const driftHome = narrowPad.matches ? topBar : $('rc-top');
  if ($('rc-drift').parentElement !== driftHome) driftHome.append($('rc-drift'));
  // The minutes, then the word: a phone has room for the minutes only.
  const driftEl = $('rc-drift'), parts = d === null ? null : driftParts(d), text = parts?.join('') ?? '';
  if (driftEl.title !== text) {
    driftEl.replaceChildren(...(parts ? [parts[0], Object.assign(document.createElement('span'), {className: 'd-word', textContent: parts[1]})] : []));
    driftEl.className = parts ? driftClass(d) : ''; driftEl.title = text;
  }
  driftEl.hidden = !text;
  // Elapsed time since the session started, moved on by the clock like the count.
  sessionEl.textContent = Number.isFinite(model.elapsed) ? fmt(model.elapsed + Math.floor((Date.now() - modelAt) / 1000)) : '00:00';
}
setInterval(rcRender, 250);

function rcOnState(msg) {
  // A pad used before any kiosk answered hands its timer only to a kiosk
  // with none of its own to offer (fresh: one that took the code from a
  // #kiosk link and found nobody). Any other kiosk was there first, with a
  // session or a queue set up; a tap while connecting mustn't replace them,
  // so the pad shows that kiosk's timer instead. (Fresh again too, so a
  // kiosk taking over later isn't handed it either.)
  const declined = model.touched && !msg.fresh;
  if (declined) Object.assign(model, {touched: false, fresh: true});
  // Lost after being heard. (A pad used on its own, never heard, is handed
  // over by the fresh case below: being used made it not fresh, and only a
  // fresh kiosk can still be answering it here.)
  // Not a pad just declined above: heard only by its link opening, a slow
  // first state would otherwise read as lost and hand the timer over anyway.
  const wasLost = !declined && rcHeard && kioskLost();
  // Hand our copy over instead of taking the kiosk's: to a new kiosk taking
  // over (fresh), to a kiosk that was lost while this pad stayed online, or
  // to the first one to answer a pad that was used on its own.
  if ((msg.fresh && !model.fresh) || (wasLost && !padWasOffline)) {
    rebase();
    model.touched = false; rcHeard = true;
    // The lateness as this pad sees it: its plan is in its own clock, which
    // the kiosk's may not match (see below).
    const d = Number.isFinite(model.planEnd) ? driftOf(model.planEnd, Date.now(), model.remaining, modelEnd(), model.nextQueue ?? []) : null;
    // A theme nobody picked on this pad stays out: the kiosk keeps its own.
    const {themeUnset, ...snap} = model;
    if (themeUnset) delete snap.theme;
    link?.send({type:'sync', snap: {...snap, drift: d}});
    lastHeardAt = Date.now(); padWasOffline = false;
    rcSetStatus('conn', 'Connected'); rcRender();
    return; // the kiosk answers with its new state, which is ours
  }
  padWasOffline = false;
  model = msg; modelAt = lastHeardAt = Date.now();
  // The kiosk's plan is a time by its clock, and a device's clock can be
  // seconds away from another's: taken as it is, the difference read as
  // lateness. So the plan is made again here, by this clock, from the
  // lateness the kiosk sends.
  if (Number.isFinite(msg.drift)) model.planEnd = scheduleEnd(Date.now(), msg.remaining, modelEnd(), msg.nextQueue ?? []) - msg.drift * 1000;
  rcHeard = true; rcSetStatus('conn', 'Connected'); rcRender();
}
// This pad's own connection. Offline, it says so; whatever it does then is
// overruled by the kiosk once both can talk again.
window.addEventListener('offline', () => { padWasOffline = true; rcSetStatus('err', '⚠️ Offline'); });
let oldKioskMsgTid = null;
function rcOnMessage(msg) {
  if (msg.type === 'state') rcOnState(msg);
  if (msg.type === 'show') {
    previewMsg(typeof msg.text === 'string' ? msg.text.slice(0, 40) : '');
    // A kiosk from before 0.4.2 (an old copy cached on that screen) sends no
    // msg in its state and takes a message down after 6 s by itself: follow it.
    clearTimeout(oldKioskMsgTid);
    if (msg.text && !('msg' in model)) oldKioskMsgTid = setTimeout(() => previewMsg(''), 6000);
  }
  // Asked for from a pad's list, to find this one among the others.
  if (msg.type === 'flash' && msg.id === link?.cid) flashScreen();
  if (msg.type === '_peerOpen') { lastHeardAt = Date.now(); rcHeard = true; rcSetStatus('conn', 'Connected'); }
}
setInterval(() => {
  if (!rcHeard || !kioskLost()) return; // never heard: the status says so already
  rcSetStatus('err', padWasOffline ? '⚠️ Offline' : '⚠️ Disconnected');
  link?.reconnect();
}, 1000);

// A remote in the hand shouldn't go dark mid-session. The lock is dropped by
// the browser whenever the page is hidden, so it is asked for again each time
// the page comes back, and on a first touch where a gesture is needed.
let wakeLock = null;
const keepAwake = () => {
  if (wakeLock || document.hidden) return;
  navigator.wakeLock?.request('screen').then(wl => { wakeLock = wl; wl.addEventListener('release', () => { wakeLock = null; }); }).catch(() => {});
};
keepAwake();
document.addEventListener('visibilitychange', keepAwake);
document.addEventListener('pointerdown', keepAwake, {passive: true});

if (CODE) {
  rcSetStatus('', 'connecting…');
  // WebRTC failed: BroadcastChannel only, so only this browser's tabs.
  link = clientLink(CODE, 'pad', rcOnMessage, () => { if (!rcHeard) rcSetStatus('', 'This browser only'); });
  setTimeout(() => { if (!rcHeard) rcSetStatus('err', '⚠️ No connection'); }, 8000);
} else {
  rcSetStatus('', 'Enter a code'); codeInput.focus();
}
// A used timer carried over a typed code, then the pad's own timer on
// screen at once, before any kiosk answers.
carryIn();
rcRender();
