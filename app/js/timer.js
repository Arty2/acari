// The timer: the countdown and its face, the menu and its windows, and the
// input that drives them. Loaded by main.js on every page that isn't a remote
// pad. Its state is in state.js; the bells are in sound.js; the kiosk's side
// of the remote control is in remote.js.
import { $, pad, absSec, fmt, nextUntilMs, copyText, openModal, closeModal, isAnyModalOpen, wireBtn, backdropClose,
  setTitle, titleState } from './util.js';
import { toMins, parseLength, parseWarn, warnStr, toWarnPair, queueStr, entryTime, toEntry, queueRows, tickQueueRows,
  driftText, driftClass } from './queue.js';
import { openQueueWindow } from './queuewin.js';
import { getCtx, resumeAudio, playDampBell, playOTBell, playPing, playCallBells } from './sound.js';
import { S, DEFAULT_MINS, setPrefOwn, savePrefs, hardReset, fromUrl, readOnly, stateFor,
  isFull, isStarted, currentSession, isLight, projectedEnd, drift, showsDrift, replan,
  HIDEABLE, URL_OVERLAY, toSize } from './state.js';
import { initRemote, broadcastState, broadcastChanges, openRemoteModal, remoteSession, leaveMirror, remoteTick, hideMessage, joinFromLink, unlockKiosk,
  renderRemoteStatus } from './remote.js';

// ── DOM refs ──────────────────────────────────────────
const app          = $('app'),
      display      = $('timer-display'),
      labelWrap    = $('label-wrap'),
      labelEl      = $('label-text'),
      labelSub     = $('label-sub'),
      sessionQueue = $('session-queue'),
      sessionLabelEl = $('session-label'),
      wallClock    = $('wall-clock'),
      toolbar      = $('toolbar'),
      manual       = $('manual'),
      statusHint   = $('status-hint'),
      sessionEl    = $('session-timer'),
      driftEl      = $('drift'),
      keyBufEl     = $('key-buffer'),
      swipeEl      = $('swipe-hint'),
      btnSound     = $('btn-sound'),
      btnStart     = $('btn-start'),
      btnCW        = $('btn-clock-watch');

// ── Black ─────────────────────────────────────────────
// Blackout covers the screen (in the theme's background colour) without
// touching the timer, so changes made from the remote don't show until it lifts.
// local: covered from this kiosk's own menu. Then the menu button (and the
// menu) stay above the cover, so it can be taken off the same way; from a
// pad, the cover hides everything, the menu button included.
function setBlackout(on, local = false) {
  S.blackout = !!on; $('blackout').hidden = !S.blackout;
  document.body.classList.toggle('black-local', S.blackout && local);
  renderBlackBtn();
}
// The menu's button: "black", or "white" in the light theme (the cover is
// the page's background colour), lit while the screen is covered.
function renderBlackBtn() {
  const b = $('btn-black'); if (!b) return;
  b.querySelector('.lbl').textContent = isLight() ? 'white' : 'black';
  b.classList.toggle('lit', S.blackout); b.setAttribute('aria-pressed', String(S.blackout));
}
// Lifted on the kiosk itself (Esc, double tap, double click): tell the remote.
function liftBlackout() { if (readOnly()) return; setBlackout(false); broadcastState(); }

// Five taps, clicks or presses of Escape in a row unlock a kiosk a remote has
// locked (remote.js), each within UNLOCK_GAP_MS of the one before. Counted
// down on screen, so whoever is trying knows it is working.
const UNLOCK_PRESSES = 5, UNLOCK_GAP_MS = 1000;
let unlockCount = 0, unlockAt = 0;
function unlockPress() {
  const now = Date.now();
  unlockCount = now - unlockAt < UNLOCK_GAP_MS ? unlockCount + 1 : 1;
  unlockAt = now;
  if (unlockCount >= UNLOCK_PRESSES) { unlockCount = 0; unlockKiosk(); lockHint('unlocked'); return; }
  if (unlockCount >= 2) lockHint(`locked by the remote: ${UNLOCK_PRESSES - unlockCount} more to unlock`);
}
// Kiosk mode hides hints (the audience is watching); these show all the
// same, to whoever is tapping, for as long as a hint shows.
let lockHintTid = null;
function lockHint(msg) {
  document.body.classList.add('lock-hint'); showHint(msg);
  clearTimeout(lockHintTid); lockHintTid = setTimeout(() => document.body.classList.remove('lock-hint'), 2200);
}
let lastCoverTap = 0;

// What only this screen's input and menu keep.
let editingLabel = false, activePresetIdx = -1;
let isTouching = false, hasTouched = false;
let touchX0 = 0, touchY0 = 0, touchT0 = 0, lastTapT = 0;
let longPressTid = null, wakeLock = null;

// ── Utilities ─────────────────────────────────────────
const COLON_RE = /:/g;
const withColons = s => s.replace(COLON_RE, '<span class="colon">:</span>');
const isTouchDev = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
// A kiosk run from a remote is started from the remote: no hint to click.
// Nor on an overlay: whoever starts it isn't looking at the stream.
const startHint  = () => S.kioskByRemote || S.role === 'mirror' || URL_OVERLAY ? '' : (isTouchDev || hasTouched) ? 'tap to start' : 'click or enter to start';

// ── UI state machine ──────────────────────────────────
function applyState(s, transientMs) {
  S.uiState = s;
  renderTbButtons();
  // In clock mode the face belongs to the clock; toggleWatchMode() applies
  // the recorded state when it hands the face back.
  if (S.watchMode) return;
  labelWrap.className = 's-' + s + (editingLabel ? ' editing' : '');
  display.className   = 's-' + s;
  // Clear flash classes so they re-sync on next tick (not left over from previous state)
  display.classList.remove('flash-dim', 'flash-dim2');
  labelWrap.classList.remove('flash-off');
  if (!editingLabel) {
    labelSub.textContent = '';
    switch(s) {
      case 'idle': case 'reset': labelEl.textContent = startHint(); break;
      case 'run':  case 'warn': case 'warn2': labelEl.textContent = ''; break;
      case 'pause': labelEl.textContent = 'PAUSED'; break;
      case 'ot':    labelEl.textContent = 'OVERTIME'; break;
      // Not the length: the time under it, not yet started, already shows it.
      case 'next':  labelEl.textContent = '\u25B6 NEXT'; labelSub.textContent = startHint(); break;
      case 'until': labelEl.textContent = S.untilLabel; labelSub.textContent = startHint(); break;
      case 'watch': labelEl.textContent = ''; break;
    }
  }
  if (transientMs) setTimeout(() => { if (S.uiState === s) applyState('idle'); }, transientMs);
  sessionLabelEl.textContent = (s !== 'watch') ? S.customLabel : '';
}

function renderSessionQueue() {
  if (S.watchMode) { sessionQueue.innerHTML = ''; return; }
  sessionQueue.innerHTML = '';
  // Queued items — grouped block, left-aligned within a centred container
  if (S.nextQueue.length) {
    // "NEXT" header row — clickable, opens queue modal
    const header = document.createElement('div');
    header.className = 'sq-item sq-next-header';
    header.textContent = 'NEXT';
    header.addEventListener('click', e => { e.stopPropagation(); openNextModal(); });
    const block = document.createElement('div');
    block.id = 'sq-queue-block';
    block.appendChild(header); // in the block, so it starts where the icons do
    queueRows(S.nextQueue, 'sq-item sq-queued', 'sq-item sq-more').forEach(row => {
      row.addEventListener('click', e => { e.stopPropagation(); openNextModal(); });
      block.appendChild(row);
    });
    block.addEventListener('click', e => { e.stopPropagation(); openNextModal(); });
    sessionQueue.appendChild(block);
  }
  // Just "queue": the screen already lists what is in it.
  renderTbButtons();
}

// The menu's start, prev and next follow the timer: start says what a press
// will do, pause is greyed out in overtime (the count past the end must go
// on), and prev and next are greyed out when there is nowhere to go.
function renderTbButtons() {
  btnStart.querySelector('.ico').className = 'ico ' + (S.running ? 'ico-pause' : 'ico-play');
  btnStart.querySelector('.lbl').textContent = S.running ? 'pause' : 'start';
  // Green for start, the pause orange for pause, as on the remote pad.
  btnStart.classList.toggle('go', !S.running);
  btnStart.classList.toggle('hold', S.running);
  // In clock mode the timer isn't on screen: reset and start wait for it.
  btnStart.disabled = S.watchMode || (S.running && S.uiState === 'ot');
  $('btn-reset').disabled = S.watchMode;
  $('btn-q-prev').disabled = !S.prevSessions.length;
  $('btn-q-next').disabled = !S.nextQueue.length;
}

function renderPresets() {
  const c = $('preset-buttons'); c.innerHTML = '';
  S.presets.forEach((p, i) => {
    const btn = document.createElement('button');
    btn.className = 'tb-btn preset-btn' + (p.mins > 0 ? ' filled dim' : '');
    btn.textContent = p.mins > 0 ? (p.label || p.mins+'m') : '+';
    if (i === activePresetIdx) btn.style.borderColor = 'var(--fg)';
    const onLoad = e => {
      e.stopPropagation();
      if (p.mins > 0) {
        activePresetIdx = i; S.sessionWarn = null; exitUntilMode(); exitWatchMode(); fullReset(p.mins);
        if (p.label) { S.customLabel = p.label; applyState(S.uiState); }
        renderPresets();
      } else openPresetModal(i);
    };
    btn.addEventListener('click', onLoad);
    btn.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); openPresetModal(i); });
    btn.addEventListener('touchstart', e => {
      e.stopPropagation();
      longPressTid = setTimeout(() => { longPressTid = null; openPresetModal(i); }, 500);
    }, {passive:true});
    btn.addEventListener('touchend', e => {
      e.stopPropagation();
      if (longPressTid !== null) { clearTimeout(longPressTid); longPressTid = null; e.preventDefault(); onLoad(e); }
    }, {passive:false});
    btn.addEventListener('touchmove', () => { clearTimeout(longPressTid); longPressTid = null; }, {passive:true});
    c.appendChild(btn);
  });
}

// How far the schedule runs late or early, in the middle of the top line
// where the version was. Not in kiosk mode (see tick.css): that is the
// audience's screen.
let lastDrift = '';
function renderDrift() {
  // The version in the top line fades once a session is under way.
  document.body.classList.toggle('started', isStarted());
  const d = showsDrift() ? drift() : null;
  const key = d === null ? '' : driftText(d); // '' under a minute: nothing shown
  if (key === lastDrift) return;
  lastDrift = key; driftEl.textContent = key; driftEl.hidden = !key;
  driftEl.className = d === null ? '' : driftClass(d);
}

// ── RAF loop ──────────────────────────────────────────
let lastSessionSec = -1, lastWallSec = -1, lastWatchMin = '', lastColonBit = -1;
;(function loop() {
  const now = absSec();

  // Session timer — write textContent only when the second changes (was: every frame)
  if (S.T0_ABSSEC !== null && now !== lastSessionSec) {
    lastSessionSec = now;
    sessionEl.textContent = fmt(now - S.T0_ABSSEC);
  }

  // Wall clock — shares Date-based clock with absSec(), ticks in sync
  if (now !== lastWallSec) {
    lastWallSec = now;
    const d = new Date(), ks = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    wallClock.textContent = ks;
    tickQueueRows(sessionQueue); // the time left to a queued time of day
    renderDrift();
  }

  // Clock mode only changes what the face shows. The countdown below runs
  // either way — bells, queue hand-over and remote updates included; it once
  // stopped here and caught up only when clock mode was left.
  if (S.watchMode) {
    // Clock face — only rebuild innerHTML when the displayed minute changes
    const d = new Date();
    const watchMin = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    if (watchMin !== lastWatchMin) {
      lastWatchMin = watchMin;
      display.innerHTML = withColons(watchMin);
    }
    // Colon blink — CSS class toggle instead of querySelectorAll + style writes
    const bit = now % 2;
    if (bit !== lastColonBit) {
      lastColonBit = bit;
      display.classList.toggle('colon-off', bit !== 0);
    }
    display.style.color = 'var(--c-watch)'; display.style.opacity = '';
  }

  stepCount(now);
  requestAnimationFrame(loop);
})();

// One step of the count: called by every frame, and by a timer as well. A
// browser stops a hidden tab's frames, and a kiosk in a tab behind another
// (or under another window) then stood still: its state told the remote pads
// the same second again and again, so their count jumped back to it each
// time, and the queue didn't hand over until the tab was shown.
function stepCount(now) {
  if (!S.running) return;
  const rem = S.untilTarget ? Math.round((S.untilTarget - Date.now())/1000) : S.resumeVal - (now - S.resumeAbsSec);
  if (rem === S.lastRenderedSec) return;
  S.lastRenderedSec = rem; S.remaining = rem;
  const st = stateFor(rem); if (st !== S.uiState) {
    applyState(st);
    // On first OT transition, auto-advance to next queued session.
    // loadNextTimer() stops the clock, so startTimer() starts the new slot from now.
    if (st === 'ot' && S.nextQueue.length) { loadNextTimer(); startTimer(); return; }
  }
  // No renderSessionQueue() here: the queue doesn't change with the
  // second, and rebuilding it every tick swapped rows out from under a
  // click, which then fell through to the stage and paused the timer.
  checkAutoSound(); renderDigits(rem);
  if (S.watchMode) return;
  // Sync flash to countdown second — toggled on each tick so perfectly aligned
  const bit = Math.abs(rem) % 2;
  if (S.uiState === 'ot')    { labelWrap.classList.toggle('flash-off',  bit === 1); }
  if (S.uiState === 'warn2') { display.classList.toggle('flash-dim2', bit === 1); }
  if (S.uiState === 'warn')  { display.classList.toggle('flash-dim',  bit === 1); }
}
setInterval(() => stepCount(absSec()), 1000);
// The same tick from a worker, which a long-hidden tab doesn't slow down; the
// remote control keeps its heartbeat by it too.
try {
  new Worker('js/clock-worker.js').onmessage = () => { stepCount(absSec()); remoteTick(); };
} catch {}

let renderDigits = rem => {
  if (S.watchMode) return;
  const sign = rem < 0 ? '+' : '', abs = Math.abs(rem);
  const h = Math.floor(abs/3600), m = Math.floor((abs%3600)/60), s = abs%60;
  if (h > 0) {
    display.innerHTML = // safe-markup: sign, h, m and s are numbers
      `<span class="disp-h">${sign}${h}<span class="disp-h-suf">H</span></span>` +
      `<span class="disp-ms">${withColons(pad(m)+':'+pad(s))}</span>`;
  } else {
    display.innerHTML = withColons(fmt(rem));
  }
};

function checkAutoSound() {
  if (S.soundMode && S.remaining <= 0 && S.bellRecord === null) { playOTBell(); S.bellRecord = 0; }
}

// When the session started, for the time since start: absSec, or null for
// not yet (adopted from another screen, so it counts on from there).
function setStart(t0) {
  S.T0_ABSSEC = t0;
  if (t0 === null) sessionEl.textContent = '00:00'; else lastSessionSec = -1;
}
// The session's name under the time; none under the clock.
const showName = () => { sessionLabelEl.textContent = S.watchMode ? '' : S.customLabel; };

// ── Timer controls ────────────────────────────────────
function startTimer() {
  if (S.running) return; S.running = true;
  const first = S.T0_ABSSEC === null;
  if (first) S.T0_ABSSEC = absSec();
  S.resumeAbsSec = absSec(); S.resumeVal = S.remaining; S.lastRenderedSec = null;
  // The first start plans the schedule: this session, then the queue.
  if (first) { S.planEnd = projectedEnd(); renderDrift(); }
  applyState(stateFor(S.remaining)); renderSessionQueue(); renderDigits(S.remaining); hideToolbar();
}
function pauseTimer() {
  if (!S.running) return; S.running = false; S.preWatchRunning = false;
  if (!S.untilTarget) { S.remaining = S.resumeVal - (absSec() - S.resumeAbsSec); S.resumeVal = S.remaining; }
  S.lastRenderedSec = null;
  applyState('pause'); renderDigits(S.remaining); renderSessionQueue();
}

let tbTid;
const btnMenu     = $('btn-menu');
const btnTick     = $('btn-tick');
const menuBackdrop= $('menu-backdrop');

const hideToolbar = () => {
  clearTimeout(tbTid);
  toolbar.classList.remove('visible');
  menuBackdrop.classList.remove('open');
  btnMenu.style.display = '';
};
const showToolbar = () => {
  toolbar.classList.add('visible');
  menuBackdrop.classList.add('open');
  btnMenu.style.display = 'none';
  clearTimeout(tbTid);
  tbTid = setTimeout(hideToolbar, 5000);
};
const toggleMenu = () => toolbar.classList.contains('visible') ? hideToolbar() : showToolbar();

btnMenu.addEventListener('click', e => { e.stopPropagation(); if (S.locked) { unlockPress(); return; } toggleMenu(); });
menuBackdrop.addEventListener('click', () => hideToolbar());
btnTick.addEventListener('click', e => { e.stopPropagation(); if (S.locked) { unlockPress(); return; } isManualOpen() ? closeManual() : openManual(); });

// Reset hide timer whenever pointer moves within the toolbar
toolbar.addEventListener('pointermove', () => { clearTimeout(tbTid); tbTid = setTimeout(hideToolbar, 5000); });

// Sessions that have handed over go to S.prevSessions, so Prev can step
// back. A countdown to a time of day isn't a session the queue could hold,
// so it isn't kept.
const PREV_MAX = 50;

function loadNextTimer(silent) {
  if (!S.nextQueue.length) return false;
  S.preWatchRunning = false; // another session: leaving clock mode mustn't start it
  if (!S.untilTarget && currentSession().mins) S.prevSessions = [...S.prevSessions, currentSession()].slice(-PREV_MAX);
  // A loaded slot waits in 'next' until started; callers that want it running
  // call startTimer(), which would be a no-op if the old timer still ran.
  S.running = false; S.lastRenderedSec = null;
  exitUntilMode(); const entry = S.nextQueue.shift();
  S.sessionWarn = entry.warn ?? null; // its own warnings, or the ones set with W
  S.customLabel = entry.label || '';
  if (entry.at) {
    // "[HH:MM]": a countdown to that time of day, which runs from the start.
    const [h, m] = entry.at.split(':').map(Number);
    savePrefs(); enterUntilMode(nextUntilMs(h, m), '\u25B6 ' + entry.at);
    renderSessionQueue(); if (!silent) playPing();
    return true;
  }
  S.totalSecs = entry.mins*60; S.remaining = S.resumeVal = S.totalSecs; S.bellRecord = null;
  savePrefs();
  applyState('next'); renderSessionQueue(); renderDigits(S.remaining);
  if (!silent) playPing();
  return true;
}

// Back to the session before: it loads ready to start, as Next does, and the
// current session goes back to the front of the queue, so Next undoes Prev.
function loadPrevTimer() {
  if (!S.prevSessions.length) return false;
  S.preWatchRunning = false;
  // Going back corrects the schedule; it isn't running late: the drift stays.
  const d = drift();
  const entry = S.prevSessions.at(-1);
  S.prevSessions = S.prevSessions.slice(0, -1);
  // The current session goes back with its own warnings, before it takes the earlier one's.
  if (!S.untilTarget && currentSession().mins) S.nextQueue = [currentSession(), ...S.nextQueue];
  S.sessionWarn = entry.warn ?? null;
  S.running = false; S.lastRenderedSec = null;
  exitUntilMode();
  S.totalSecs = entry.mins*60; S.remaining = S.resumeVal = S.totalSecs; S.bellRecord = null;
  S.customLabel = entry.label || ''; savePrefs();
  replan(d);
  applyState('next'); renderSessionQueue(); renderDigits(S.remaining); playPing();
  return true;
}

function fullReset(mins) {
  S.running = false; S.lastRenderedSec = null; S.preWatchRunning = false;
  exitUntilMode();
  S.totalSecs = (mins||DEFAULT_MINS)*60; S.remaining = S.resumeVal = S.totalSecs;
  S.resumeAbsSec = 0; S.bellRecord = null; // the label is the user's; Enter/End/reset keep it
  S.T0_ABSSEC = null; sessionEl.textContent = '00:00'; S.planEnd = null; renderDrift();
  applyState('reset', 700); renderSessionQueue(); renderDigits(S.remaining);
}

function adjustMinutes(delta) {
  if (!S.running || S.untilTarget) return;
  S.remaining = Math.max(-(99*60+59), S.remaining + delta*60);
  S.resumeVal = S.remaining; S.resumeAbsSec = absSec(); S.lastRenderedSec = null;
  const d = stateFor(S.remaining);
  // The loop only hands over to the queue on a state change, and this sets
  // the state itself, so an adjustment past zero has to hand over here.
  if (d === 'ot' && S.nextQueue.length) { loadNextTimer(); startTimer(); showHint((delta>0?'+':'')+delta+' min'); return; }
  if (d !== S.uiState) applyState(d);
  if (S.remaining >= 0) S.bellRecord = null;
  renderDigits(S.remaining); showHint((delta>0?'+':'')+delta+' min');
}

// The same buttons before the start change the length itself: there is no
// running count to move, so they set what it will count down from.
function adjustLength(delta) {
  if (!isFull()) return;
  S.totalSecs = Math.min(999, Math.max(1, Math.round(S.totalSecs/60) + delta)) * 60;
  S.remaining = S.resumeVal = S.totalSecs; S.lastRenderedSec = null; S.bellRecord = null;
  renderDigits(S.remaining); showHint((delta>0?'+':'')+delta+' min');
}

// ── Until mode ────────────────────────────────────────
function enterUntilMode(targetMs, label) {
  S.untilTarget = targetMs; S.untilLabel = label; S.running = false; S.lastRenderedSec = null;
  S.remaining = S.resumeVal = S.untilLenSecs = Math.round((targetMs - Date.now())/1000); S.bellRecord = null;
  applyState('until'); renderSessionQueue(); renderDigits(S.remaining); startTimer();
}
function exitUntilMode() {
  if (!S.untilTarget) return; S.untilTarget = null; S.untilLabel = ''; S.preWatchRunning = false;
}

// ── Watch mode ────────────────────────────────────────
function toggleWatchMode() {
  S.watchMode = !S.watchMode;
  document.body.classList.toggle('watch', S.watchMode);
  btnCW.classList.toggle('watch-on', S.watchMode);
  // The button names the face on screen, with its icon: a stopwatch for the
  // timer, a clock for the clock. A press switches to the other.
  btnCW.querySelector('.lbl').textContent = S.watchMode ? 'clock' : 'timer';
  btnCW.querySelector('.ico').className = 'ico ' + (S.watchMode ? 'ico-clock' : 'ico-timer');
  renderTbButtons();
  // The clock is the whole face: no session name under it (a name like
  // "10 min" read as a length there). applyState() puts it back after.
  sessionLabelEl.textContent = S.watchMode ? '' : S.customLabel;
  if (S.watchMode) {
    S.preWatchRunning = S.running;
    display.style.color = 'var(--c-watch)'; display.className = 's-watch';
    sessionQueue.innerHTML = ''; labelEl.textContent = ''; labelSub.textContent = '';
    lastWatchMin = ''; lastColonBit = -1;
    const d = new Date(); display.innerHTML = withColons(`${pad(d.getHours())}:${pad(d.getMinutes())}`);
  } else {
    display.style.color = '';
    display.classList.remove('colon-off');
    display.className = 's-' + S.uiState;
    renderDigits(S.remaining); applyState(S.uiState); renderSessionQueue();
    // Restore running state — don't touch the queue or start anything new
    if (S.preWatchRunning && !S.running) startTimer();
  }
}
function exitWatchMode() {
  if (!S.watchMode) return;
  toggleWatchMode(); // does all the cleanup, and resumes the timer as it was
}

// ── Preset cycling ────────────────────────────────────
function loadPresetByDirection(dir) {
  const filled = S.presets.map((p,i) => ({...p,idx:i})).filter(p => p.mins>0);
  if (!filled.length) return;
  const cur = filled.findIndex(p => p.idx === activePresetIdx);
  const p = filled[(cur + dir + filled.length) % filled.length];
  activePresetIdx = p.idx; S.sessionWarn = null; exitUntilMode(); exitWatchMode(); fullReset(p.mins);
  if (p.label) { S.customLabel = p.label; applyState(S.uiState); }
  renderPresets(); showHint(p.label || p.mins+' min');
}

// ── Main action ───────────────────────────────────────
function doMainAction() {
  if (S.watchMode) { toggleWatchMode(); return; }
  if (S.uiState === 'next' || (S.uiState === 'until' && !S.running)) { startTimer(); return; }
  if (S.uiState === 'ot' || (S.remaining < 0 && !S.running)) {
    if (S.nextQueue.length) { loadNextTimer(); startTimer(); } else { fullReset(); }
    return;
  }
  S.running ? pauseTimer() : startTimer();
}

// ── Label edit ────────────────────────────────────────
function startLabelEdit() {
  if (editingLabel) return;
  editingLabel = true; labelWrap.classList.add('editing');
  labelEl.contentEditable = 'true'; labelEl.textContent = S.customLabel; labelEl.focus();
  try { const sel = getSelection(), r = document.createRange(); r.selectNodeContents(labelEl); sel.removeAllRanges(); sel.addRange(r); } catch {}
}
function endLabelEdit() {
  if (!editingLabel) return; editingLabel = false; labelWrap.classList.remove('editing');
  labelEl.contentEditable = 'false'; S.customLabel = labelEl.textContent.trim().slice(0, 32); setPrefOwn('customLabel');
  sessionLabelEl.textContent = S.watchMode ? '' : S.customLabel; // no name under the clock
  savePrefs(); applyState(S.uiState);
}

// ── Keyboard digit buffer ─────────────────────────────
let keyBuf = '', keyBufTid = null;
const clearKeyBuf = () => { keyBuf = ''; keyBufEl.textContent = ''; keyBufEl.classList.remove('show'); clearTimeout(keyBufTid); };
function kbPushDigit(d) {
  keyBuf = (keyBuf + d).slice(-3);
  keyBufEl.textContent = keyBuf + '\u00a0min'; keyBufEl.classList.add('show');
  clearTimeout(keyBufTid); keyBufTid = setTimeout(clearKeyBuf, 2500);
}
function kbCommit() {
  const mins = parseInt(keyBuf, 10); clearKeyBuf(); if (isNaN(mins)||mins<=0) return;
  const d = drift(); setLength(Math.min(999, mins)); replan(d);
}
// A new length: the count starts over from it, running if it was.
function setLength(mins) {
  const was = S.running; if (S.running) pauseTimer(); exitUntilMode();
  S.totalSecs = mins*60; S.remaining = S.resumeVal = S.totalSecs; S.bellRecord = null; S.lastRenderedSec = null;
  renderDigits(S.remaining); if (was) startTimer();
}

// ── Share ─────────────────────────────────────────────
// The device's own share sheet where there is one; elsewhere the link is
// copied, as before.
// The link that sets up this timer on another screen: its length, name,
// queue and sound, and how it shows, as picked in the Share window (o).
function shareUrl(o) {
  const p = new URLSearchParams();
  p.set('mins', Math.max(1, Math.round(S.totalSecs/60)));
  if (S.customLabel) p.set('label', S.customLabel);
  if (S.nextQueue.length) p.set('next', queueStr(S.nextQueue));
  p.set('theme', o.theme);
  p.set('sound', S.soundMode);
  // How it shows, where that isn't as designed.
  if (o.size !== 100) p.set('size', o.size);
  if (o.hide.length) p.set('hide', o.hide.join(','));
  if (o.overlay) p.set('overlay', 1);
  // After "#": the link's settings never reach the server that serves the page.
  return `${location.origin}${location.pathname}#${p}`;
}
// The device's share sheet, or a copy where there is none.
function shareLink(url) {
  const copy = () => copyText(url).then(() => showHint('link copied'));
  if (!navigator.share) return copy();
  // Closing the sheet without choosing (AbortError) is an answer, not a failure.
  navigator.share({title: 'Acari', url}).catch(e => { if (e?.name !== 'AbortError') copy(); });
}

// ── Modals ────────────────────────────────────────────
// ── Queue window ──────────────────────────────────────
// The current session and the queue, in one window (queuewin.js). A length
// written as "[14:30]" on the current session counts down to that time: this
// is what was the target window.
const curLenStr = () => S.untilTarget ? `[${S.untilLabel.replace(/^\u25B6\s*/, '')}]` : String(toMins(S.totalSecs / 60) || '');
const openNextModal = () => {
  if (readOnly()) return;
  openQueueWindow({label: S.customLabel, len: curLenStr(), warn: warnStr(S.sessionWarn, ', ')}, S.nextQueue, ({label, len, warn, queue}) => {
    // Only what was edited: the timer may have moved on while it was open.
    const d = drift();
    // The queue first: a time of day set on a session not yet started starts
    // it, and that first start plans the schedule from the queue as it is.
    if (queue) S.nextQueue = queue;
    setCurrent(label, len, warn);
    replan(d);
    // Only an edited field becomes the user's own: a share link's name and
    // queue, left alone, aren't saved over the ones stored on this device.
    if (label !== null) setPrefOwn('customLabel');
    if (queue) setPrefOwn('nextQueue');
    savePrefs(); renderSessionQueue(); applyState(S.uiState);
    showHint(S.customLabel || (S.nextQueue.length ? `next: ${S.nextQueue.map(e=>e.label||entryTime(e)).join(', ')}` : 'queue set'));
  });
};
// The current session's name, its length and its own warnings, each null
// for "as it is". A time of day starts a countdown to it; minutes set the
// length, and a running count carries on from the new one; an empty box
// ends a countdown to a time, back to the length it had before. Warnings
// that can't be read change nothing; none written: the ones set with W.
function setCurrent(label, len, warn = null) {
  if (typeof label === 'string') S.customLabel = label.slice(0, 32); // null: as it is
  if (typeof warn === 'string') { const w = parseWarn(warn); if (w !== undefined) S.sessionWarn = w; }
  if (len === null || len === undefined) return;
  const L = String(len).trim() ? parseLength(String(len)) : null;
  if (L?.at) {
    const [h, m] = L.at.split(':').map(Number);
    enterUntilMode(nextUntilMs(h, m), '\u25B6 ' + L.at);
  } else if (L?.mins) {
    setLength(L.mins);
  } else if (S.untilTarget && !String(len).trim()) { // a length that can't be read changes nothing
    exitUntilMode(); S.running = false; S.remaining = S.resumeVal = S.totalSecs; S.lastRenderedSec = null;
    applyState('idle'); renderDigits(S.remaining);
  }
}

// ── Preset modal ──────────────────────────────────────
let presetEditIdx = -1;
function openPresetModal(idx) {
  presetEditIdx = idx;
  $('preset-label-input').value = S.presets[idx].label ?? '';
  $('preset-mins-input').value  = S.presets[idx].mins || '';
  openModal('preset-modal'); $('preset-label-input').focus();
}
const closePresetModal = () => { closeModal('preset-modal'); presetEditIdx = -1; };
function presetSave() {
  const label=$('preset-label-input').value.trim(), typed=parseInt($('preset-mins-input').value,10);
  if (isNaN(typed)||typed<=0) { closePresetModal(); return; }
  const mins = Math.min(999, typed); // max="999" doesn't stop typing 1200
  S.presets[presetEditIdx]={label,mins}; closePresetModal(); savePrefs(); renderPresets(); showHint('preset saved');
}
function presetDelete() {
  S.presets[presetEditIdx]={label:'',mins:0};
  if (activePresetIdx===presetEditIdx) activePresetIdx=-1;
  closePresetModal(); savePrefs(); renderPresets(); showHint('preset deleted');
}
wireBtn('preset-save', presetSave); wireBtn('preset-cancel', closePresetModal); wireBtn('preset-delete', presetDelete);
backdropClose('preset-modal', closePresetModal);
$('preset-label-input').addEventListener('keydown', e => {
  if (e.key==='Enter')  { e.preventDefault(); $('preset-mins-input').focus(); }
  if (e.key==='Escape') { e.preventDefault(); closePresetModal(); }
});
$('preset-mins-input').addEventListener('keydown', e => {
  if (e.key==='Enter')  { e.preventDefault(); presetSave(); }
  if (e.key==='Escape') { e.preventDefault(); closePresetModal(); }
});

// ── Manual ────────────────────────────────────────────
const openManual   = () => { manual.classList.add('open'); manual.scrollTop=0; };
const closeManual  = () => manual.classList.remove('open');
const isManualOpen = () => manual.classList.contains('open');

// ── Kiosk / Fullscreen ────────────────────────────────
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1);
const fsEl    = () => document.fullscreenElement ?? document.webkitFullscreenElement ?? null;
const fsEnter = el => (el.requestFullscreen ?? el.webkitRequestFullscreen)?.call(el)?.catch(()=>{});
const fsLeave = ()  => fsEl() && (document.exitFullscreen ?? document.webkitExitFullscreen)?.call(document)?.catch(()=>{});

const onFsChange = () => {
  if (fsEl()) navigator.wakeLock?.request('screen').then(wl => { wakeLock=wl; }).catch(()=>{});
  else { wakeLock?.release(); wakeLock=null; }
};
document.addEventListener('fullscreenchange',       onFsChange);
document.addEventListener('webkitfullscreenchange', onFsChange);

// fullscreen: false when the page is already fullscreen on the screen it
// should be on (kioskButton).
function enterKiosk(fullscreen = true) {
  S.kioskMode = true;
  // Kiosk hides the menu anyway; closing it too means the first Escape
  // leaves kiosk mode instead of closing a menu nobody can see.
  hideToolbar();
  document.body.classList.add('kiosk');
  if (!isIOS && fullscreen) fsEnter(document.documentElement);
  // Fullscreen needs a click, so a kiosk entered because a remote connected
  // doesn't get it, nor the wake lock that comes with it. Ask for that here.
  if (!wakeLock) navigator.wakeLock?.request('screen').then(wl => { wakeLock = wl; }).catch(() => {});
  $('btn-fullscreen').textContent = 'exit';
}
function exitKiosk() {
  S.kioskMode = false;
  document.body.classList.remove('kiosk');
  if (fsEl()) fsLeave();
  wakeLock?.release(); wakeLock = null;
  $('btn-fullscreen').textContent = 'kiosk';
}
const toggleKiosk = () => S.kioskMode ? exitKiosk() : enterKiosk();

// The menu's kiosk, with a second screen (a projector, a stage monitor):
// the timer goes fullscreen on that screen, and a remote pad opens in a
// window on this one, for whoever runs it from here. This needs the
// Window Management API (Chrome and Edge) and the user's leave, asked the
// first time; anywhere else, or refused, kiosk does what it always did.
async function kioskButton() {
  if (S.kioskMode || readOnly() || !window.screen.isExtended || !('getScreenDetails' in window)) return toggleKiosk();
  let screens;
  try { screens = await window.getScreenDetails(); } catch { return toggleKiosk(); }
  const here = screens.currentScreen, there = screens.screens.find(s => s !== here);
  if (!there) return toggleKiosk();
  // The first time, the browser's question about screens can use up the
  // click that fullscreen needs: then a second press does it.
  try { await document.documentElement.requestFullscreen({screen: there}); }
  catch { showHint('kiosk again for the other screen'); return; }
  enterKiosk(false);
  // With that leave, the same click may open a window beside a fullscreen
  // one: the remote pad, on this screen, the height of it.
  const w = Math.min(480, here.availWidth);
  const remoteWin = window.open(remoteSession(), 'acari-remote',
    `popup,left=${here.availLeft + here.availWidth - w},top=${here.availTop},width=${w},height=${here.availHeight}`);
  // Kiosk mode hides hints; this one shows anyway. It shows on the timer,
  // now on the other screen, the only one this page has; the operator sees
  // no remote window appear, and the menu's remote still opens one.
  if (!remoteWin) lockHint('remote window blocked: remote in the menu');
}
const toggleFullscreen = () => fsEl() ? fsLeave() : (!isIOS && fsEnter(document.documentElement));

// ── Theme & Sound ─────────────────────────────────────
// A theme only previewed in the Share window is put back first: otherwise
// this change would be saved and sent as the old one, and Cancel undo it.
const toggleTheme = () => { closeShareModal(false); document.body.classList.toggle('light'); setPrefOwn('theme'); savePrefs(); showHint(isLight() ? 'light' : 'dark'); renderBlackBtn(); broadcastState(); };

// The bell icon carries the state: struck through when off.
const updateSoundBtn = () => {
  btnSound.classList.toggle('sound-on', S.soundMode > 0);
  btnSound.querySelector('.ico').className = 'ico ' + (S.soundMode ? 'ico-bell' : 'ico-bell-off');
  btnSound.setAttribute('aria-pressed', String(S.soundMode > 0));
};
updateSoundBtn();
function cycleSoundMode() {
  S.soundMode = S.soundMode ? 0 : 1; updateSoundBtn(); setPrefOwn('sound'); savePrefs();
  showHint(S.soundMode ? 'SOUND: ON' : 'SOUND: OFF');
  const preview = S.soundMode ? playOTBell : playDampBell;
  const ctx = getCtx(), fire = () => { try { preview(); } catch {} };
  ctx.state==='running' ? fire() : ctx.resume().then(fire).catch(()=>{});
}

// ── UI helpers ────────────────────────────────────────
let hintTid, swipeTid;
const showHint  = msg => { statusHint.textContent=msg; statusHint.classList.add('show'); clearTimeout(hintTid); hintTid=setTimeout(()=>statusHint.classList.remove('show'),1800); };
const showSwipe = icon => { swipeEl.textContent=icon; swipeEl.classList.add('show'); clearTimeout(swipeTid); swipeTid=setTimeout(()=>swipeEl.classList.remove('show'),700); };

// ── Touch ─────────────────────────────────────────────
const isUIChrome = el => !!(el.closest('#blackout')||el.closest('#session-queue')||el.closest('#toolbar')||el.closest('#top-bar')||el.closest('#manual')||el.closest('.modal-overlay')||el.closest('#btn-menu')||el.closest('#btn-tick')||el.closest('#menu-backdrop'));

document.addEventListener('touchstart', e => {
  if (readOnly()) return;
  isTouching = true;
  if (!hasTouched) { hasTouched=true; if (['idle','reset'].includes(S.uiState)) applyState(S.uiState); }
  resumeAudio();
  if (isUIChrome(e.target)) return;
  touchX0=e.touches[0].clientX; touchY0=e.touches[0].clientY; touchT0=Date.now();
  if (toolbar.classList.contains('visible')) { hideToolbar(); return; }
}, {passive:true});

document.addEventListener('touchend', e => {
  // A read-only kiosk takes one gesture: a double tap fills the screen. A
  // locked one counts taps towards unlocking, and takes nothing else.
  if (readOnly()) {
    if (isUIChrome(e.target) && !e.target.closest('#blackout')) return;
    e.preventDefault();
    if (S.locked) { unlockPress(); return; }
    const now = Date.now();
    if (now - lastTapT < 380) { lastTapT = 0; toggleFullscreen(); } else lastTapT = now;
    return;
  }
  // Reset isTouching after the synthetic mouse-click window (~300 ms) so real
  // mouse users on hybrid devices aren't locked out permanently.
  setTimeout(() => { isTouching = false; }, 400);
  // On the cover, taps reach nothing underneath; a double tap lifts it, for a
  // kiosk with no keyboard whose remote is gone.
  if (e.target.closest('#blackout')) {
    e.preventDefault();
    const now = Date.now();
    if (now - lastCoverTap < 380) { lastCoverTap = 0; liftBlackout(); } else lastCoverTap = now;
    return;
  }
  if (isUIChrome(e.target)) return;
  e.preventDefault();
  const x=e.changedTouches[0].clientX, y=e.changedTouches[0].clientY;
  const dx=x-touchX0, dy=y-touchY0, dt=Date.now()-touchT0;
  if (Math.abs(dx)<22 && Math.abs(dy)<22 && dt<450) {
    const now=Date.now();
    if (now-lastTapT<380) { lastTapT=0; toggleKiosk(); return; }
    lastTapT=now; setTimeout(()=>{ if(lastTapT!==now) return; doMainAction(); }, 280);
    return;
  }
  if (!S.running||dt>700||S.untilTarget) return;
  const ax=Math.abs(dx), ay=Math.abs(dy);
  if (ay>ax&&ay>30)      dy<0 ? (adjustMinutes(10),showSwipe('\uD83D\uDC46')) : (adjustMinutes(-5),showSwipe('\uD83D\uDC47'));
  else if (ax>ay&&ax>30) dx<0 ? (adjustMinutes(1), showSwipe('\uD83D\uDC48')) : (adjustMinutes(-1),showSwipe('\uD83D\uDC49'));
}, {passive:false});

// ── Mouse ─────────────────────────────────────────────
// A locked kiosk's mouse: clicks count towards unlocking (a touch is counted
// at touchend, whose preventDefault keeps it from clicking too).
document.addEventListener('click', e => { if (S.locked && !isTouching && !e.target.closest('#btn-menu, #btn-tick')) unlockPress(); });
const isStageTarget = e => !readOnly() && !isTouching && !editingLabel && !isUIChrome(e.target);
let clickTid=null;
app.addEventListener('click', e => {
  if (!isStageTarget(e)) return;
  if (toolbar.classList.contains('visible')) { hideToolbar(); return; }
  clearTimeout(clickTid);
  S.running ? (clickTid=setTimeout(doMainAction,160)) : doMainAction();
});
document.addEventListener('wheel', e => {
  // Only the stage turns the wheel into minutes; the manual, a long queue
  // and the remote pad still need to scroll.
  if (isUIChrome(e.target)) return;
  e.preventDefault(); if (readOnly()||!S.running||S.untilTarget) return; adjustMinutes(e.deltaY<0?1:-1); }, {passive:false});

// ── Keyboard ──────────────────────────────────────────
document.addEventListener('keydown', e => {
  // A modal field that handled the key (Enter to save, Escape to cancel)
  // closes its modal first, so without this the same press reached the
  // shortcuts below too: Enter in any modal restarted the timer.
  if (e.defaultPrevented) return;
  // A read-only kiosk follows another screen; the one key it takes is Escape,
  // which stops following and makes it an ordinary timer again.
  // A locked kiosk counts Escape towards unlocking, and takes no other key.
  // A held key repeats: only separate presses count.
  if (S.locked) { if (e.key === 'Escape') { e.preventDefault(); if (!e.repeat) unlockPress(); } return; }
  if (readOnly()) { if (e.key === 'Escape') { e.preventDefault(); leaveMirror(); } return; }
  // The share window puts back what it showed, wherever the focus was.
  if (isAnyModalOpen()) { if (e.key==='Escape') { e.preventDefault(); closeShareModal(false); document.querySelectorAll('.modal-overlay.open').forEach(m=>closeModal(m.id)); } return; }
  if (editingLabel) { if (e.key==='Enter'||e.key==='Escape') { e.preventDefault(); endLabelEdit(); } return; }
  if (isManualOpen()) { if (e.key==='Escape') { e.preventDefault(); closeManual(); } return; }
  if (e.target instanceof Element && e.target.matches('input, textarea, select')) return;
  if (e.ctrlKey||e.metaKey) {
    if (e.key==='Enter')                         { e.preventDefault(); if(S.nextQueue.length){S.running=false;loadNextTimer();} return; }
    if (e.key==='ArrowUp')                       { e.preventDefault(); loadPresetByDirection(-1); return; }
    if (e.key==='ArrowDown'||e.key==='PageDown') { e.preventDefault(); loadPresetByDirection(1);  return; }
    return;
  }
  if (/^[nN]$/.test(e.key)&&!e.altKey) { e.preventDefault(); openNextModal();  return; }
  if (/^[wW]$/.test(e.key)&&!e.altKey) { e.preventDefault(); openWarnModal();  return; }
  if (/^[dD]$/.test(e.key)&&!e.altKey) { e.preventDefault(); openShareModal(); return; }
  if (/^[0-9]$/.test(e.key)&&!e.altKey){ e.preventDefault(); kbPushDigit(e.key); return; }
  switch(e.key) {
    case 'Enter':     e.preventDefault(); keyBuf ? kbCommit() : (fullReset(DEFAULT_MINS),startTimer()); break;
    case ' ':         e.preventDefault(); clearKeyBuf(); S.remaining<0 ? (S.nextQueue.length ? loadNextTimer() : fullReset(DEFAULT_MINS), startTimer()) : S.running ? pauseTimer() : startTimer(); break;
    case 'Escape':    clearKeyBuf();
      // The menu closes first, as the manual says.
      if (toolbar.classList.contains('visible')) { hideToolbar(); break; }
      // Then a blackout lifts, so a kiosk can't be left covered if its remote is gone.
      if (S.blackout) { liftBlackout(); break; }
      // So does a message: a pad that is gone can't hide it.
      if (hideMessage()) break;
      // A countdown to a time stops, back to the session's length, as an
      // emptied length in the queue window does.
      if (S.untilTarget) { setCurrent(null, ''); broadcastState(); break; }
      S.watchMode ? exitWatchMode() : S.kioskMode ? exitKiosk() : fsEl()&&fsLeave(); break;
    case 'ArrowUp':   e.preventDefault(); adjustMinutes(10);  break;
    case 'ArrowDown': e.preventDefault(); adjustMinutes(-5);  break;
    case 'ArrowLeft': e.preventDefault(); adjustMinutes(1);   break;
    case 'ArrowRight':e.preventDefault(); adjustMinutes(-1);  break;
    case 'PageUp':    e.preventDefault(); toggleKiosk(); break;
    case 'PageDown':  e.preventDefault(); toggleTheme();      break;
    case 'End':       e.preventDefault(); clearKeyBuf(); fullReset(); break;
    case 'Insert':    e.preventDefault(); cycleSoundMode(); break;
    case '`':         e.preventDefault(); playOTBell(); break;
    case 'Delete': case 'Backspace': e.preventDefault(); clearKeyBuf(); startLabelEdit(); break;
    case 'Tab':       e.preventDefault(); btnMenu.focus(); showToolbar(); break;
    case 'Home':      e.preventDefault(); clearKeyBuf(); isManualOpen() ? closeManual() : openManual(); break;
  }
});

// ── Toolbar buttons ───────────────────────────────────
function tbBtn(id, fn, longFn) {
  const el=$(id); if (!el) return;
  el.addEventListener('touchstart', e=>e.stopPropagation(), {passive:true});
  el.addEventListener('click', e => { e.stopPropagation(); fn(); });
  if (!longFn) return;
  let tid=null, fired=false;
  const start  = () => { fired=false; tid=setTimeout(()=>{tid=null;fired=true;longFn();},800); };
  const cancel = () => { clearTimeout(tid); tid=null; };
  el.addEventListener('mousedown',  start); el.addEventListener('mouseup',    cancel);
  el.addEventListener('mouseleave', cancel); el.addEventListener('touchstart', start, {passive:true});
  el.addEventListener('touchend',   cancel, {passive:true});
  el.addEventListener('click', e => { if(fired){fired=false;e.stopImmediatePropagation();} }, true);
}

tbBtn('btn-next',         openNextModal);
tbBtn('btn-start',        () => S.running ? pauseTimer() : doMainAction());
tbBtn('btn-q-prev',       () => loadPrevTimer());
tbBtn('btn-q-next',       () => { if (S.nextQueue.length) { S.running = false; loadNextTimer(); } });
tbBtn('btn-reset',        ()=>fullReset(), ()=>{ showHint('full reset'); setTimeout(hardReset,600); });
tbBtn('btn-share',        () => openShareModal());
tbBtn('btn-fullscreen',   () => { kioskButton(); });
tbBtn('btn-theme',        toggleTheme);
tbBtn('btn-black',        () => { setBlackout(!S.blackout, true); broadcastState(); });
tbBtn('btn-warn',         openWarnModal);
tbBtn('btn-sound',        cycleSoundMode);
tbBtn('btn-clock-watch',  toggleWatchMode);

// Double-click on app also toggles kiosk (mouse equivalent of double-tap)
app.addEventListener('dblclick', e => { if (!isUIChrome(e.target) && !S.locked) readOnly() ? toggleFullscreen() : toggleKiosk(); });

;(()=>{
  // Held for a second: the theater bells, as from the pad's Bell; the
  // setting is left as it was.
  const el=$('btn-sound'); let tid=null, fired=false;
  const start  = ()=>{fired=false;tid=setTimeout(()=>{tid=null;fired=true;playCallBells();},1000);};
  const cancel = ()=>{clearTimeout(tid);tid=null;};
  el.addEventListener('touchstart',start,{passive:true}); el.addEventListener('mousedown',start);
  el.addEventListener('touchend',cancel,{passive:true});  el.addEventListener('mouseup',cancel);
  el.addEventListener('mouseleave',cancel);
  el.addEventListener('click',e=>{if(fired){fired=false;e.stopImmediatePropagation();}},true);
})();

toolbar.addEventListener('click',      e=>e.stopPropagation());
toolbar.addEventListener('touchstart', e=>e.stopPropagation(), {passive:true});

// btn-tick wired in showToolbar section above
tbBtn('btn-remote', openRemoteModal);
tbBtn('btn-install', installApp);
$('manual-close').addEventListener('click', closeManual);
$('manual-close').addEventListener('touchend', e=>{e.preventDefault();closeManual();}, {passive:false});
$('manual-close-float').addEventListener('click', e=>{e.stopPropagation();closeManual();});
manual.addEventListener('click', e=>{ if(e.target===manual) closeManual(); });

// ── Warn modal ────────────────────────────────────────
function openWarnModal() {
  $('warn1-input').value = S.warnSecs1 ?? ''; // empty shows "auto"
  $('warn2-input').value = S.warnSecs2 || ''; // off: empty, so the box says "off"
  openModal('warn-modal');
  $('warn1-input').focus();
}
function saveWarnModal() {
  const v1 = parseInt($('warn1-input').value);
  const v2 = parseInt($('warn2-input').value) || 0;
  S.warnSecs1 = isNaN(v1) ? null : Math.max(0, Math.min(7200, v1)); // empty: automatic
  S.warnSecs2 = Math.max(0, Math.min(7200, v2));
  savePrefs();
  closeModal('warn-modal');
  showHint('WARN SAVED');
}
wireBtn('warn-save',   saveWarnModal);
wireBtn('warn-cancel', () => closeModal('warn-modal'));
backdropClose('warn-modal', () => closeModal('warn-modal'));
['warn1-input','warn2-input'].forEach(id => {
  $(id).addEventListener('keydown', e => {
    if (e.key === 'Enter')  { e.preventDefault(); saveWarnModal(); }
    if (e.key === 'Escape') { e.preventDefault(); closeModal('warn-modal'); }
  });
});

// ── Display window ────────────────────────────────────
// The counter's size and the parts around it, for this screen. Shown as
// they change, so the effect can be judged on the screen itself; Cancel puts
// back what was there.
function applyDisplay() {
  document.documentElement.style.setProperty('--size', String(S.size / 100));
  for (const part of HIDEABLE) document.body.classList.toggle('hide-' + part, S.hide.includes(part));
}
// ── Share window ──────────────────────────────────
// How this screen shows the timer, and the link that carries it. Changes
// show at once; Cancel puts them back, Apply keeps them. Open and Share
// send the link as picked and leave the window open for either.
const displayInputs = () => [...document.querySelectorAll('#share-modal [data-part]')];
const themeInputs = () => [...document.querySelectorAll('#share-modal [name="share-theme"]')];
let shareBefore = null;
function openShareModal() {
  if (readOnly()) return;
  hideToolbar();
  shareBefore = {size: S.size, hide: S.hide, light: isLight()};
  S.themeHeld = shareBefore.light; // a theme only previewed isn't saved or sent
  $('display-size').value = S.size; $('display-size-out').textContent = S.size + '%';
  for (const box of displayInputs()) box.checked = !S.hide.includes(box.dataset.part);
  for (const r of themeInputs()) r.checked = r.value === (isLight() ? 'light' : 'dark');
  $('share-overlay').checked = URL_OVERLAY; // a screen opened as one shares as one
  openModal('share-modal'); $('display-size').focus();
}
function readShare() {
  S.size = toSize($('display-size').value) ?? 100;
  S.hide = displayInputs().filter(b => !b.checked).map(b => b.dataset.part);
  $('display-size-out').textContent = S.size + '%';
  applyDisplay();
  const light = themeInputs().find(r => r.checked)?.value === 'light';
  if (light !== isLight()) { document.body.classList.toggle('light', light); renderBlackBtn(); }
}
const picked = () => ({size: S.size, hide: S.hide, theme: isLight() ? 'light' : 'dark', overlay: $('share-overlay').checked});
function closeShareModal(keep) {
  if (!shareBefore) return;
  S.themeHeld = null;
  if (keep) {
    readShare(); setPrefOwn('display');
    // A theme changed here is this screen's own, as the menu's theme makes it.
    if (isLight() !== shareBefore.light) { setPrefOwn('theme'); broadcastState(); }
    savePrefs(); showHint('applied');
  } else {
    ({size: S.size, hide: S.hide} = shareBefore); applyDisplay();
    document.body.classList.toggle('light', shareBefore.light); renderBlackBtn();
  }
  shareBefore = null; closeModal('share-modal');
}
$('share-modal').addEventListener('input', readShare);
wireBtn('share-cancel', () => closeShareModal(false));
wireBtn('share-open',   () => window.open(shareUrl(picked()), '_blank'));
wireBtn('share-apply',  () => closeShareModal(true));
wireBtn('share-send',   () => shareLink(shareUrl(picked())));
backdropClose('share-modal', () => closeShareModal(false));
$('share-modal').addEventListener('keydown', e => {
  // Enter on a button is that button's press; elsewhere it applies.
  if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); closeShareModal(true); }
  if (e.key === 'Escape') { e.preventDefault(); closeShareModal(false); }
});

// ── Install ───────────────────────────────────────────
// Browsers that can install the app say so with beforeinstallprompt; the
// button then opens their own install window. Elsewhere (Safari, Firefox)
// installing is in the browser's menu, and the button says where.
let installPrompt = null;
const btnInstall = $('btn-install');
const isInstalled = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
// Its group goes with it: an empty box would be left otherwise.
const hideInstall = () => { btnInstall.hidden = $('tb-install').hidden = true; };
if (isInstalled()) hideInstall();
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; });
window.addEventListener('appinstalled', () => { installPrompt = null; hideInstall(); });
function installApp() {
  if (installPrompt) { installPrompt.prompt(); installPrompt = null; return; }
  showHint(isIOS ? 'Share → Add to Home Screen' : 'Install from the browser menu');
}
// Whatever changed the digits (a key, a swipe, a warning reached) reaches
// the other devices within half a second; the count running on alone
// doesn't, as they keep time themselves (remote.js, broadcastChanges).
const _origRenderDigits = renderDigits;
renderDigits = rem => {
  _origRenderDigits(rem);
  setTitle(titleState(S.running, rem), 'Timer');
  if (!renderDigits._throttle) {
    renderDigits._throttle = setTimeout(() => { renderDigits._throttle = null; broadcastChanges(); }, 500);
  }
};

$('blackout').addEventListener('dblclick', () => { if (!S.locked) readOnly() ? toggleFullscreen() : liftBlackout(); });

// ── Updating to a new version ──────────────────────────────────────
// main.js reloads into a new version only when this says it's a good moment:
// nothing under way that a reload would end. Not while a session is running,
// paused or counting to a time; nor in clock mode, kiosk mode or under Black;
// nor with a window, the menu or the manual open, or something being typed;
// nor during a remote session of any kind.
export const canUpdate = () => !isStarted() && !S.watchMode && !S.kioskMode && !S.blackout && S.role === 'solo'
  && !isAnyModalOpen() && !isManualOpen() && !editingLabel && !keyBuf && !toolbar.classList.contains('visible');
// What a reload would otherwise lose, kept for the reloaded page in this tab:
// the length on screen and its own warnings (not saved anywhere), and the
// name, queue, theme and sound as they are (a link's own, in the address,
// would come back instead).
const RESUME_KEY = 'tick_resume';
export function beforeUpdate() {
  try {
    sessionStorage.setItem(RESUME_KEY, JSON.stringify({
      mins: toMins(S.totalSecs / 60), label: S.customLabel, warn: S.sessionWarn, queue: S.nextQueue, sound: S.soundMode,
      theme: isLight() ? 'light' : 'dark', fromUrl: {...fromUrl},
    }));
  } catch {}
}
function resumeAfterUpdate() {
  let r = null;
  try { r = JSON.parse(sessionStorage.getItem(RESUME_KEY) ?? 'null'); sessionStorage.removeItem(RESUME_KEY); } catch {}
  if (!r || typeof r !== 'object') return;
  const mins = toMins(r.mins); if (mins) S.totalSecs = S.remaining = S.resumeVal = mins * 60;
  if (typeof r.label === 'string') S.customLabel = r.label.slice(0, 32);
  S.sessionWarn = toWarnPair(r.warn);
  if (Array.isArray(r.queue)) S.nextQueue = r.queue.map(toEntry).filter(Boolean);
  if (r.sound === 0 || r.sound === 1) S.soundMode = r.sound;
  if (r.theme === 'light' || r.theme === 'dark') document.body.classList.toggle('light', r.theme === 'light');
  if (r.fromUrl && typeof r.fromUrl === 'object') for (const k in fromUrl) if (typeof r.fromUrl[k] === 'boolean') fromUrl[k] = r.fromUrl[k];
  updateSoundBtn(); // drawn before this ran, from the link's sound
}
resumeAfterUpdate();

// ── Init ──────────────────────────────────────────────
// What the remote control needs of the timer.
// Locking the kiosk (remote.js) puts away whatever was open on it: a window,
// the manual or a label being typed would otherwise still take input.
const closeWindows = () => {
  endLabelEdit(); closeShareModal(false); closeManual();
  document.querySelectorAll('.modal-overlay.open').forEach(m => closeModal(m.id));
};
initRemote({ applyState, renderDigits: rem => renderDigits(rem), renderSessionQueue, startTimer, pauseTimer,
  doMainAction, fullReset, loadNextTimer, loadPrevTimer, adjustMinutes, adjustLength, setCurrent,
  enterUntilMode, exitUntilMode, toggleWatchMode, toggleTheme, enterKiosk, exitKiosk, hideToolbar,
  showHint, setBlackout, renderBlackBtn, setStart, showName, closeWindows,
  cancelShare: () => closeShareModal(false) });
sessionQueue.addEventListener('click', e => { e.stopPropagation(); openNextModal(); });
document.documentElement.classList.toggle('overlay', URL_OVERLAY);
applyDisplay();
// The menu shows itself at first, to say it is there; not on a stream.
renderPresets(); renderSessionQueue(); renderBlackBtn(); applyState('idle'); if (!URL_OVERLAY) showToolbar(); renderDigits(S.remaining);
renderRemoteStatus();

// A kiosk opened for a code: it follows the kiosk that holds it, or holds it.
joinFromLink();