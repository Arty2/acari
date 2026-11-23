// The kiosk's side of the remote control. A session has a six-letter code
// and one kiosk that holds the timer (the host). Any number of remote pads
// send it commands, and any number of other kiosks follow it read-only; the
// host tells them all its state. transport.js has the wiring; pad.js is the
// remote pad. The timer's own functions come in through initRemote(), so
// that this module never imports timer.js.
//
//   #remote=CODE  opens a remote pad (main.js loads pad.js instead of timer.js)
//   #kiosk=CODE   opens a kiosk for that code: read-only while another kiosk
//                 holds the timer, and the host itself when none does
import { $, absSec, codeParam, makeCode, remoteUrl, kioskUrl, go, shareOrCopy, loadPrefs, flashScreen,
  openModal, closeModal, wireBtn, backdropClose, CODE_RE } from './util.js';
import { toMins, parseQueue, toEntry, toWarnPair } from './queue.js';
import { bcTransport, peerTransport, clientLink, peerAddr, deviceName, HEARTBEAT_MS, LOST_MS } from './transport.js';
import { qrSvg } from './qr.js';
import { playOTBell, playCallBells } from './sound.js';
import { S, URL_THEME, fromUrl, setPrefOwn, savePrefs, readOnly, warnings, stateFor, ownLight,
  liveRemaining, isFull, isStarted, drift, replan } from './state.js';

const T = {};
export const initRemote = api => { Object.assign(T, api); };

const HID = Math.random().toString(36).slice(2, 10); // this kiosk, among others
let remoteTransport = null;   // the host's transports, while hosting
let rcHostCode = '';          // the session's code
let hostSince = 0;            // when this page became the host
// A kiosk that became host with no timer of its own to offer: a pad that
// kept the timer hands it over.
let awaitingRestore = false;
let rcGeneration = 0, rcHeartbeat = null;
// Who is there: every pad and read-only kiosk says hello with an id, and then
// that it is alive. Silence for LOST_MS takes it off the list.
// Each also says what device it is, and the kiosk notes how it reached it
// (this browser, or WebRTC and from where), for a pad's list of who is there.
const clients = new Map(); // id → {role, seen, dev, via, addr, net, conn}
const countRole = r => [...clients.values()].filter(c => c.role === r).length;
// Devices that were here and have gone, for the pads' list: the last
// GONE_MAX, each for GONE_MS, or until it comes back. Kept in memory only,
// for this session; nothing is written down.
const GONE_MAX = 8, GONE_MS = 10 * 60_000;
const gone = new Map(); // id → {role, dev, via, addr, net, at}
// Ids that said goodbye: their links are closed for good, and a message
// still on its way by the other transport mustn't bring them back. Kept
// apart from the list shown, which forgets after GONE_MS or GONE_MAX; ids
// are one per page load, so this stays small (and is capped anyway).
const SAID_BYE_MAX = 256;
const saidBye = new Set();
function forget(cid, bye = false) {
  if (bye) { saidBye.add(cid); if (saidBye.size > SAID_BYE_MAX) saidBye.delete(saidBye.values().next().value); }
  const c = clients.get(cid);
  if (!c) return false;
  clients.delete(cid);
  gone.delete(cid); gone.set(cid, {role: c.role, dev: c.dev, via: c.via, addr: c.addr, net: c.net, at: Date.now()});
  while (gone.size > GONE_MAX) gone.delete(gone.keys().next().value);
  return true;
}
// A device back under a new id (its page was reloaded) replaces its old
// entry, where its address says it is the same one.
function dropGhosts(c) {
  if (!c.addr) return;
  for (const [id, g] of gone) if (g.role === c.role && g.dev === c.dev && g.addr === c.addr) gone.delete(id);
}
let everRemote = false;

// ── The lock ──────────────────────────────────────────────────────
// While a remote pad drives this kiosk, the kiosk itself takes no input: a
// presenter brushing the screen or a stray key mustn't move the timer the
// operator is running. It locks when a remote connects to a kiosk that had
// none, and unlocks when none has been there for UNLOCK_AFTER_MS, when the
// session ends, or by hand: five taps, clicks or presses of Escape in a row,
// for a kiosk whose remote is gone and won't come back.
const UNLOCK_AFTER_MS = 3 * 60_000;
let padsGoneAt = 0;
function setLocked(on) {
  if (S.locked === on) return;
  S.locked = on;
  // Counted afresh from the next heartbeat with no remote: a time left from
  // before would unlock at once a kiosk whose remote left that soon.
  padsGoneAt = 0;
  if (on) T.closeWindows();
  T.hideToolbar(); T.applyState(S.uiState);
}
export const unlockKiosk = () => setLocked(false);
function checkLock() {
  if (countRole('pad')) { padsGoneAt = 0; return; }
  padsGoneAt ||= Date.now();
  if (S.locked && Date.now() - padsGoneAt >= UNLOCK_AFTER_MS) setLocked(false);
}

// ── State snapshot sent host→clients ──────────────────────────────
function stateSnap() {
  return { type:'state', hid: HID, since: hostSince, uiState: S.uiState, remaining: liveRemaining(), totalSecs: S.totalSecs,
    customLabel: S.customLabel, running: S.running, nextQueue: S.nextQueue.slice(),
    untilTarget: S.untilTarget, untilLabel: S.untilLabel, untilLen: S.untilLenSecs, fresh: awaitingRestore, prevCount: S.prevSessions.length,
    warn1: warnings()[0], warn2: warnings()[1], sessionWarn: S.sessionWarn, warnBase: [S.warnSecs1, S.warnSecs2],
    black: S.blackout, watch: S.watchMode, msg: opMsgText,
    theme: ownLight() ? 'light' : 'dark', // not one the Share window is only previewing
    started: isStarted(), full: isFull(), remotes: countRole('pad'), kiosks: 1 + countRole('mirror'),
    elapsed: S.T0_ABSSEC === null ? null : absSec() - S.T0_ABSSEC, planEnd: S.planEnd,
    // planEnd is a time by this device's clock, which another device's may
    // not match: it makes the plan again by its own, from this.
    drift: drift(), who: whoList() };
}
// Who is there, for a pad's list: this kiosk first, then the others.
const MY_DEV = deviceName();
const whoList = () => [{id: 'host', role: 'host', dev: MY_DEV},
  ...[...clients].map(([id, c]) => ({id, role: c.role, dev: c.dev, via: c.via, addr: c.addr, net: c.net})),
  ...[...gone].map(([id, g]) => ({id, role: g.role, dev: g.dev, via: g.via, addr: g.addr, net: g.net, gone: true}))];
// Every update goes to every device, through the relay too when one is in
// use: so only on the heartbeat, on a command, and when something changed
// that a device can't work out for itself. A running count isn't such a
// change: each device counts by its own clock between updates. So a state
// is compared with the count as the second it ends at, and the time since
// the start as the second it began; lateness, which moves with the clock
// past the end, waits for the heartbeat.
let lastSig = '';
const sigOf = s => JSON.stringify({...s, drift: 0,
  remaining: !s.running ? s.remaining : s.untilTarget ? 0 : absSec() + s.remaining,
  elapsed: s.elapsed === null ? null : absSec() - s.elapsed});
export function broadcastState() {
  if (!remoteTransport) return;
  const s = stateSnap(); lastSig = sigOf(s); remoteTransport.send(s);
}
export function broadcastChanges() {
  if (!remoteTransport) return;
  const s = stateSnap(), sig = sigOf(s);
  if (sig !== lastSig) { lastSig = sig; remoteTransport.send(s); }
}

// ── The remote window ─────────────────────────────────────────────
const btnRemote = $('btn-remote');
// The menu button says whether a session is on, and whether a remote is there.
export function renderRemoteStatus() {
  const pads = countRole('pad'), mirrors = countRole('mirror');
  const st = S.role !== 'host' ? '' : pads ? 'connected' : 'waiting';
  btnRemote.textContent = st ? 'remote: ' + st : 'remote';
  btnRemote.classList.toggle('remote-on', st === 'connected');
  const el = $('remote-status');
  el.className = pads ? 'connected' : '';
  el.textContent = (pads ? `✓ ${pads > 1 ? pads + ' remotes' : 'remote'} connected` : 'waiting for remote…')
    + (mirrors ? ` · ${mirrors + 1} kiosks` : '');
}

function showRemoteView(view) {
  $('remote-share-view').hidden = view !== 'share';
  $('remote-join-view').hidden  = view !== 'join';
}
// A session for this timer, started if there is none: the remote's link.
export function remoteSession() {
  if (S.role !== 'host') { rcHostCode = makeCode(); startHosting(false); }
  return remoteUrl(rcHostCode);
}
export function openRemoteModal() {
  if (readOnly()) return;
  showRemoteView('share');
  const url = remoteSession();
  $('remote-code-display').value = rcHostCode; $('remote-code-display').classList.remove('bad');
  // Too long for a code (it can't be, at this length): the link as text.
  const svg = qrSvg(url);
  $('remote-qr').replaceChildren(...(svg ? [svg] : []));
  $('remote-url-text').textContent = url; $('remote-url-text').hidden = !!svg;
  renderRemoteStatus();
  openModal('remote-modal');
}

// ── HOST SIDE ──────────────────────────────────────────────────────
function startHosting(fresh) {
  if (remoteTransport) return; // already running
  S.role = 'host'; hostSince = Date.now(); awaitingRestore = fresh;
  const gen = ++rcGeneration, code = rcHostCode;

  // BroadcastChannel — assigned at once, so a hello is answered.
  const bc = bcTransport(code);
  bc.onmessage = msg => handleHostMessage(msg, null);
  remoteTransport = { send(m){bc.send(m);}, close(){bc.close();} };
  // Announce, for clients already waiting on this code, and keep a
  // heartbeat: a client that hears nothing for a while says the kiosk is
  // gone, which it can't learn any other way over BroadcastChannel.
  bc.send({type:'hostHello'});
  clearInterval(rcHeartbeat);
  rcHeartbeat = setInterval(heartbeat, HEARTBEAT_MS);

  // WebRTC — other devices; joins the BroadcastChannel once the broker answers.
  peerTransport(code, false,
    t => {
      // Stopped (or restarted) while PeerJS was loading: this peer belongs
      // to a code nobody is using any more.
      if (gen !== rcGeneration) { t.close(); return; }
      t.onmessage = (msg, conn) => handleHostMessage(msg, conn);
      remoteTransport = {
        send(m) { bc.send(m); t.send(m); },
        close() { bc.close(); t.close(); },
      };
    },
    err => {
      // The code is taken: a kiosk on another device holds the timer. A page
      // that came to be a kiosk for this code follows that one instead.
      if (gen === rcGeneration && err === 'unavailable-id' && joinedByCode) startMirror(code, true);
    }
  );
  renderRemoteStatus();
}

let lastBeatAt = 0;
function heartbeat() { lastBeatAt = Date.now(); pruneClients(); checkLock(); broadcastState(); }
function stopHosting() {
  rcGeneration++; clearInterval(rcHeartbeat);
  showOpMsg(''); // a message from a pad goes with the session: no pad is left to hide it
  remoteTransport?.close(); remoteTransport = null;
  clients.clear(); gone.clear(); saidBye.clear(); everRemote = false; padsGoneAt = 0;
  setLocked(false);
  if (S.role === 'host') S.role = 'solo';
  renderRemoteStatus();
}
function stopRemote() { stopHosting(); rcHostCode = ''; closeModal('remote-modal'); }

function clientsChanged(newPad) {
  // A remote arriving where there was none locks the kiosk; one more beside
  // a remote already there leaves it as it is (unlocked by hand, it stays so).
  if (newPad && countRole('pad') === 1) setLocked(true);
  // The first remote to connect turns this screen into the kiosk. Losing
  // the remote later leaves it that way: the audience screen shouldn't
  // suddenly sprout buttons because a phone went to sleep.
  if (countRole('pad') && !everRemote) {
    everRemote = true;
    closeModal('remote-modal');
    if (!S.kioskMode) T.enterKiosk();
    S.kioskByRemote = true; T.applyState(S.uiState); // drop the "click to start" hint
  }
  renderRemoteStatus(); broadcastState();
}
// conn: the WebRTC connection the message came on; null for this browser's
// BroadcastChannel. A device heard both ways is in this browser.
function noteClient(msg, conn) {
  const cid = typeof msg.cid === 'string' ? msg.cid.slice(0, 16) : 'anon';
  // A device heard both ways says goodbye both ways, and a ping still on
  // its way by the other would bring it back (and lock the kiosk again).
  if (saidBye.has(cid)) return;
  const old = clients.get(cid);
  const c = {role: msg.role === 'mirror' ? 'mirror' : 'pad', seen: Date.now(),
    dev: typeof msg.dev === 'string' ? msg.dev.slice(0, 32) : old?.dev ?? '',
    via: !conn || old?.via === 'bc' ? 'bc' : 'p2p', addr: old?.addr ?? '', net: old?.net ?? '', conn: conn ?? old?.conn};
  clients.set(cid, c);
  gone.delete(cid);
  if (clients.size > 64) clients.delete(clients.keys().next().value);
  // Where it is, asked of the connection once it is known to be WebRTC.
  if (c.via === 'p2p' && conn && conn !== old?.conn) peerAddr(conn).then(a => {
    const cur = clients.get(cid);
    if (!a || cur?.conn !== conn) return; // gone, or come back another way
    cur.addr = a.addr; cur.net = a.net; dropGhosts(cur); broadcastState();
  });
  if (!old) clientsChanged(c.role === 'pad');
}
function pruneClients() {
  let lost = false;
  for (const [cid, c] of clients) if (Date.now() - c.seen >= LOST_MS) lost = forget(cid) || lost;
  for (const [id, g] of gone) if (Date.now() - g.at >= GONE_MS) gone.delete(id);
  if (lost) renderRemoteStatus();
}

const seenCmdIds = new Set();
function handleHostMessage(msg, conn) {
  if (!msg || typeof msg !== 'object' || S.role !== 'host') return;
  // Another kiosk says it holds this code (two tabs took it at once, or one
  // came back after being lost). The one that has held it longest keeps it;
  // the other follows.
  if (msg.type === 'state') {
    if (Number.isFinite(msg.since) && msg.hid !== HID &&
        (msg.since < hostSince || (msg.since === hostSince && String(msg.hid) < HID))) startMirror(rcHostCode);
    return;
  }
  if (msg.type === 'hello') { noteClient(msg, conn); broadcastState(); return; }
  if (msg.type === 'ping')  { noteClient(msg, conn); return; }
  if (msg.type === '_peerOpen') { broadcastState(); return; }
  // The id as noteClient keeps it, so a goodbye matches the pings it ends.
  if (msg.type === 'bye') {
    const cid = typeof msg.cid === 'string' ? msg.cid.slice(0, 16) : null;
    if (cid && forget(cid, true)) { renderRemoteStatus(); broadcastState(); }
    return;
  }
  // A pad asks a device to flash, to find which screen is which: this one,
  // or another, which the message is passed on to.
  if (msg.type === 'flash') {
    // Passed on once: another kiosk briefly holding the same code mustn't
    // pass it back, and the two bounce it between them.
    if (msg.id === 'host') flashScreen();
    else if (typeof msg.id === 'string' && !msg.fwd) remoteTransport?.send({type: 'flash', id: msg.id.slice(0, 16), fwd: true});
    return;
  }
  // A pad that kept the timer while it couldn't reach this kiosk (or that is
  // handing a new kiosk the timer) sends its version, and it wins.
  if (msg.type === 'sync') { applySync(msg.snap); broadcastState(); return; }
  if (msg.type === 'cmd') {
    if (typeof msg.cmd !== 'string') return;
    if (msg.id) {
      if (seenCmdIds.has(msg.id)) return;
      seenCmdIds.add(msg.id);
      if (seenCmdIds.size > 200) seenCmdIds.delete(seenCmdIds.values().next().value);
    }
    // Once a pad has driven this kiosk, a late hand-over would undo that.
    awaitingRestore = false;
    execRemoteCmd(msg.cmd);
    setTimeout(broadcastState, 50);
  }
  if (msg.type === 'opMsg') {
    const text = typeof msg.text === 'string' ? msg.text.slice(0, 40) : '';
    showOpMsg(text);
    remoteTransport?.send({type:'show', text}); // to the read-only kiosks
    broadcastState();
  }
}

// The timer as a pad holds it, adopted whole: after the kiosk was lost (the
// pad kept time meanwhile, so its version is the valid one), or by a new
// kiosk taking over. Checked like any other input from a pad.
function applySync(snap) {
  if (!snap || typeof snap !== 'object') return;
  const fresh = awaitingRestore; awaitingRestore = false;
  // Clock mode and the theme, as a pad set them on its copy while this kiosk
  // was out of reach. The theme is set quietly (no hint, no state sent half
  // way through). A kiosk taking over shows the old one's theme without
  // saving it, as a read-only kiosk does; one that was only out of reach
  // takes it as the pad's change, and saves it.
  if (typeof snap.watch === 'boolean' && snap.watch !== S.watchMode) T.toggleWatchMode();
  // Only a theme that differs: a sync that merely carries the one on screen
  // (a link's, or one adopted from a host) mustn't make it the device's own.
  // Against the screen's own theme, not one the Share window is previewing,
  // which is put back first so Cancel can't undo the pad's.
  if ((snap.theme === 'light' || snap.theme === 'dark') && (snap.theme === 'light') !== ownLight()) {
    T.cancelShare();
    document.body.classList.toggle('light', snap.theme === 'light');
    if (fresh) fromUrl.theme = true; else setPrefOwn('theme');
  }
  // The message only to a kiosk taking over: a pad can't change it while it
  // is out of reach, so its copy may be one another pad has since hidden.
  if (Array.isArray(snap.nextQueue)) S.nextQueue = snap.nextQueue.map(toEntry).filter(Boolean);
  if (typeof snap.customLabel === 'string') S.customLabel = snap.customLabel.slice(0, 32);
  // The session's own warnings, before the count below is coloured by them.
  if ('sessionWarn' in snap) S.sessionWarn = toWarnPair(snap.sessionWarn);
  if ('planEnd' in snap) S.planEnd = Number.isFinite(snap.planEnd) ? snap.planEnd : null;
  // A cover put on from this kiosk's menu stays this kiosk's (menu above it)
  // when a sync only carries it over unchanged.
  if (typeof snap.black === 'boolean') T.setBlackout(snap.black, snap.black === S.blackout && document.body.classList.contains('black-local'));
  if (fresh && typeof snap.msg === 'string') showOpMsg(snap.msg.slice(0, 40));
  // The session's elapsed time carries over too (a new kiosk counts on from it).
  if (Number.isFinite(snap.elapsed) && snap.elapsed >= 0) T.setStart(absSec() - Math.floor(snap.elapsed));
  if (typeof snap.untilTarget === 'number' && snap.untilTarget > Date.now()) {
    T.enterUntilMode(snap.untilTarget, String(snap.untilLabel ?? '').slice(0, 12));
  } else if (Number.isFinite(snap.remaining)) {
    S.running = false; T.exitUntilMode(); S.bellRecord = null;
    const total = toMins(snap.totalSecs / 60); if (total) S.totalSecs = total * 60;
    S.remaining = S.resumeVal = Math.max(-(99*60+59), Math.min(999*60, Math.round(snap.remaining)));
    S.lastRenderedSec = null; S.bellRecord = null;
    if (snap.running) T.startTimer();
    else { T.applyState(S.remaining === S.totalSecs ? 'idle' : 'pause'); T.renderDigits(S.remaining); }
  }
  S.preWatchRunning = false; // the pad's timer, running or not, as it is
  // The pad's plan, made again by this clock (see drift in stateSnap).
  if (Number.isFinite(snap.drift)) replan(snap.drift);
  T.renderBlackBtn(); // after any change of theme above
  savePrefs(); T.renderSessionQueue(); T.applyState(S.uiState);
}

function execRemoteCmd(cmd) {
  if (cmd === 'toggle') { S.running ? T.pauseTimer() : T.doMainAction(); return; }
  if (cmd === 'start') { if (!S.running) T.doMainAction(); return; }
  if (cmd === 'pause') { if (S.running) T.pauseTimer(); return; }
  if (cmd === 'reset') { T.fullReset(); return; }
  if (cmd === 'bell')  { playOTBell(); remoteTransport?.send({type:'ring'}); return; }
  if (cmd === 'callbells') { playCallBells(); remoteTransport?.send({type:'callbells'}); return; }
  if (cmd === 'black') { T.setBlackout(!S.blackout); return; }
  if (cmd === 'watch') { T.toggleWatchMode(); return; }
  if (cmd === 'theme') { T.toggleTheme(); return; }
  // The current session, from a pad's queue window: {label, len, warn}, len
  // and warn null for "as they are". Checked like any other input from a pad.
  if (cmd.startsWith('setCurrent:')) {
    let c = null; try { c = JSON.parse(cmd.slice(11)); } catch {}
    if (!c || typeof c !== 'object') return;
    const str = (v, n) => typeof v === 'string' ? v.slice(0, n) : null;
    const d = drift();
    T.setCurrent(str(c.label, 32), str(c.len, 12), str(c.warn, 16));
    replan(d);
    // Only a name the pad changed becomes the device's own: a link's, left
    // alone, isn't saved over the stored one.
    if (typeof c.label === 'string') setPrefOwn('customLabel');
    savePrefs(); T.renderSessionQueue(); T.applyState(S.uiState);
    return;
  }
  if (cmd === 'next')  { if (S.nextQueue.length) { S.running=false; T.loadNextTimer(); } return; }
  if (cmd === 'prev')  { T.loadPrevTimer(); return; }
  if (cmd.startsWith('adj:')) {
    const n = parseInt(cmd.slice(4), 10);
    // Running: the time left moves. Not started: the length does.
    if (Number.isFinite(n) && Math.abs(n) <= 999) S.running ? T.adjustMinutes(n) : T.adjustLength(n);
    return;
  }
  if (cmd.startsWith('setQueue:')) {
    setPrefOwn('nextQueue');
    const d = drift();
    S.nextQueue = parseQueue(cmd.slice(9));
    replan(d);
    savePrefs(); T.renderSessionQueue(); T.applyState(S.uiState);
    return;
  }
}

// ── A READ-ONLY KIOSK ──────────────────────────────────────────────
// A kiosk that joins a code another kiosk already holds follows it: it draws
// the host's timer, counts on by its own clock between updates, and takes no
// input. If the host goes quiet for good, it takes the code over and becomes
// the host — with the timer it was showing, or, if it never heard one, with
// whatever a remote pad hands it.
const joinedByCode = !!codeParam('kiosk');
let mirrorCheck = null, mirrorLink = null, mirrorTid = null, mirrorHeardAt = 0, mirrorSince = 0, mirrorPatience = 0;
let ownWarn = null, mirrorTicks = 0;
const FIRST_WAIT_MS = 600; // long enough for a kiosk in this browser to answer
function startMirror(code, peerTaken) {
  stopHosting(); leaveMirror(true);
  // Every window, the Share window too: a theme it previews would otherwise
  // stay this screen's own (ownLight), and its Cancel undo the host's. Before
  // the role changes: as a mirror, the save that puts back what the window
  // previewed would be skipped.
  T.closeWindows();
  S.role = 'mirror'; rcHostCode = code;
  // It warns when the host does (adoptSnap); its own, kept, come back if it stops following.
  ownWarn ??= [S.warnSecs1, S.warnSecs2, S.sessionWarn];
  S.sessionWarn = null;
  document.body.classList.add('mirror');
  $('kiosk-tag').textContent = 'read only';
  T.hideToolbar();
  if (!S.kioskMode) T.enterKiosk();
  T.applyState(S.uiState); // drop the "click to start" hint
  mirrorHeardAt = 0; mirrorSince = Date.now();
  // How long to wait in silence before taking the code. Short at first: a
  // kiosk in this browser answers at once. Longer when another device is
  // known to hold the code, and with a random part, so that two read-only
  // kiosks don't both step up in the same moment.
  mirrorPatience = peerTaken ? LOST_MS : FIRST_WAIT_MS;
  mirrorLink = clientLink(code, 'mirror', msg => {
    if (msg.type === 'state') adoptSnap(msg);
    if (msg.type === 'show') {
      showOpMsg(typeof msg.text === 'string' ? msg.text.slice(0, 40) : '');
      // A host from before 0.4.2 sends no msg in its state, and takes a
      // message down after 6 s by itself, telling nobody: follow it.
      clearTimeout(oldHostMsgTid);
      if (msg.text && !hostSendsMsg) oldHostMsgTid = setTimeout(() => showOpMsg(''), 6000);
    }
    if (msg.type === 'ring')  playOTBell();
    if (msg.type === 'callbells') playCallBells();
    if (msg.type === 'flash' && msg.id === mirrorLink?.cid) flashScreen();
  });
  mirrorCheck = () => {
    const quiet = Date.now() - (mirrorHeardAt || mirrorSince);
    if (quiet < mirrorPatience) {
      // Quiet for a while: dial the host again, now and then.
      if (quiet >= HEARTBEAT_MS * 1.5 && ++mirrorTicks % 4 === 0) mirrorLink.reconnect();
      return;
    }
    const heard = !!mirrorHeardAt;
    leaveMirror(true);
    S.kioskByRemote = true; rcHostCode = code;
    startHosting(!heard);
    T.applyState(S.uiState);
  };
  mirrorTid = setInterval(mirrorCheck, 500);
}
// keep: stay a kiosk (it is about to host, or to follow again). Otherwise the
// page goes back to being an ordinary timer, with what it was showing.
export function leaveMirror(keep) {
  if (S.role !== 'mirror') return;
  clearInterval(mirrorTid); mirrorCheck = null; mirrorLink?.close(); mirrorLink = null;
  S.role = 'solo';
  document.body.classList.remove('mirror');
  if (keep) return;
  rcHostCode = ''; showOpMsg('');
  document.body.classList.toggle('light', (URL_THEME || loadPrefs().theme) === 'light'); // its own theme again
  T.setBlackout(false); // after the theme, so the menu's button names its own colour
  if (ownWarn) { [S.warnSecs1, S.warnSecs2, S.sessionWarn] = ownWarn; ownWarn = null; }
  history.replaceState(null, '', location.pathname);
  T.exitKiosk(); T.applyState(S.uiState); renderRemoteStatus();
}

let hostSendsMsg = true, oldHostMsgTid = null;
function adoptSnap(s) {
  if (S.role !== 'mirror') return;
  hostSendsMsg = 'msg' in s;
  mirrorHeardAt = Date.now();
  mirrorPatience = LOST_MS + Math.random() * 2000;
  if (Array.isArray(s.nextQueue)) S.nextQueue = s.nextQueue.map(toEntry).filter(Boolean);
  if (typeof s.customLabel === 'string') S.customLabel = s.customLabel.slice(0, 32);
  // The host's plan, so that this screen, taking over, keeps to it.
  S.planEnd = Number.isFinite(s.planEnd) ? s.planEnd : null;
  T.setBlackout(!!s.black);
  // The host's theme, for this visit only: not saved over this screen's own.
  // Marked like a link's theme, so that if this kiosk takes over and saves,
  // it keeps the device's own theme in storage rather than the host's.
  if (s.theme === 'light' || s.theme === 'dark') { document.body.classList.toggle('light', s.theme === 'light'); fromUrl.theme = true; T.renderBlackBtn(); }
  if (typeof s.msg === 'string') showOpMsg(s.msg.slice(0, 40)); // for a kiosk that joined after it went up
  // The host's warnings as it holds them: those set with W, and the
  // session's own apart from them, so that this screen, taking over, doesn't
  // keep one session's own as its W for every session after. A host from
  // before 0.5.0 sends only the points in effect.
  if (Array.isArray(s.warnBase)) {
    const w = toWarnPair(s.warnBase);
    S.warnSecs1 = w?.[0] ?? null; S.warnSecs2 = w?.[1] ?? S.warnSecs2;
    S.sessionWarn = toWarnPair(s.sessionWarn);
  } else {
    if (Number.isFinite(s.warn1)) S.warnSecs1 = s.warn1;
    if (Number.isFinite(s.warn2)) S.warnSecs2 = s.warn2;
  }
  const total = toMins(s.totalSecs / 60); if (total) S.totalSecs = total * 60;
  if (Number.isFinite(s.elapsed) && s.elapsed >= 0) {
    const t0 = absSec() - Math.floor(s.elapsed);
    if (S.T0_ABSSEC === null || Math.abs(S.T0_ABSSEC - t0) > 1) T.setStart(t0);
  } else T.setStart(null);
  if (!!s.watch !== S.watchMode) T.toggleWatchMode();
  if (typeof s.untilTarget === 'number') {
    S.untilTarget = s.untilTarget; S.untilLabel = String(s.untilLabel ?? '').slice(0, 12);
    S.untilLenSecs = Number.isFinite(s.untilLen) ? s.untilLen : S.untilLenSecs;
  } else { S.untilTarget = null; S.untilLabel = ''; }
  if (!Number.isFinite(s.remaining)) return;
  const rem = Math.max(-(99*60+59), Math.min(999*60, Math.round(s.remaining)));
  if (s.running) {
    // Both screens count by their own clocks; the host's figure replaces this
    // one only when they disagree by more than the second a message can take.
    const mine = S.running ? (S.untilTarget ? Math.round((S.untilTarget - Date.now())/1000) : S.resumeVal - (absSec() - S.resumeAbsSec)) : NaN;
    if (!(Math.abs(mine - rem) <= 1)) {
      S.running = true; S.remaining = S.resumeVal = rem; S.resumeAbsSec = absSec(); S.lastRenderedSec = null; S.bellRecord = null;
      T.applyState(stateFor(rem)); T.renderDigits(rem);
    }
  } else {
    const ui = ['idle', 'reset', 'pause', 'next', 'until'].includes(s.uiState) ? s.uiState : 'pause';
    const changed = S.running || S.remaining !== rem || ui !== S.uiState;
    S.running = false; S.remaining = S.resumeVal = rem; S.lastRenderedSec = null;
    if (changed) { T.applyState(ui, ui === 'reset' ? 700 : 0); T.renderDigits(rem); }
  }
  // The host's plan, by this screen's clock (see drift in stateSnap).
  if (Number.isFinite(s.drift)) replan(s.drift);
  T.showName();
  T.renderSessionQueue();
}

// ── Operator message ───────────────────────────────────────────────
// It stays up until a pad clears it: a speaker who looked away mustn't miss it.
let opMsgText = '';
export function showOpMsg(text) {
  if (text === opMsgText) return; // the same one again, from a state update: no new flash
  opMsgText = text;
  document.body.classList.remove('op-msg-on');
  if (!text) return;
  $('op-msg').textContent = text;
  void document.body.offsetWidth; // restart the arrival flash for a new message
  document.body.classList.add('op-msg-on');
}

// ── The remote window's buttons ────────────────────────────────────
// Join: this device takes part in another timer's session, as its remote or
// as one more screen for it. The code is checked here, so a typo says so
// instead of opening a page that waits for nobody.
const joinCode = () => {
  const inp = $('remote-join-code'), code = inp.value.trim().toUpperCase();
  if (CODE_RE.test(code)) return code;
  inp.focus(); inp.select(); T.showHint('Not a timer code');
  return '';
};
const joinAs = url => { const code = joinCode(); if (code) { stopRemote(); go(url(code)); } };
wireBtn('remote-join', () => joinAs(remoteUrl));
wireBtn('remote-join-kiosk', () => joinAs(kioskUrl));
// To the join view: this device is about to join another timer, so it stops
// offering a code of its own — unless a remote is already connected to it.
wireBtn('remote-to-join', () => {
  if (!countRole('pad')) { stopHosting(); rcHostCode = ''; }
  showRemoteView('join'); $('remote-join-code').focus();
});
wireBtn('remote-to-share', () => openRemoteModal());
$('remote-join-code').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); joinAs(remoteUrl); } });
wireBtn('remote-stop',        stopRemote);
wireBtn('remote-modal-close', () => closeModal('remote-modal'));
wireBtn('remote-open-tab',    () => window.open(remoteUrl(rcHostCode), '_blank'));
// Share: the remote's link; a copy says so on the status line for a moment.
let copiedTid = null;
wireBtn('remote-share', () => {
  if (!rcHostCode) return;
  shareOrCopy(remoteUrl(rcHostCode), 'Acari remote', () => {
    const el = $('remote-status');
    el.textContent = '✓ link copied'; el.className = 'connected';
    clearTimeout(copiedTid); copiedTid = setTimeout(renderRemoteStatus, 1500);
  });
});
// The code box: another code and Enter make this screen a kiosk for it, by
// its link, as Join, Kiosk would. Its own code back leaves it as it is.
const codeBox = $('remote-code-display');
codeBox.addEventListener('input', () => {
  codeBox.value = codeBox.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  codeBox.classList.toggle('bad', codeBox.value.length === 6 && !CODE_RE.test(codeBox.value));
});
// An edit not confirmed with Enter goes back to this timer's code, so the
// window never shows a code that its QR code, Copy and Open don't use.
codeBox.addEventListener('blur', () => { codeBox.value = rcHostCode; codeBox.classList.remove('bad'); });
codeBox.addEventListener('keydown', e => {
  if (e.key === 'Escape') { e.preventDefault(); closeModal('remote-modal'); return; }
  if (e.key !== 'Enter') return;
  e.preventDefault();
  const code = codeBox.value.trim().toUpperCase();
  if (!CODE_RE.test(code)) { codeBox.classList.add('bad'); return; }
  if (code !== rcHostCode) { stopRemote(); go(kioskUrl(code)); }
});
backdropClose('remote-modal', () => closeModal('remote-modal'));

// The tick from the clock worker, which a hidden tab doesn't slow down: the
// host's heartbeat when its own timer is late, and a read-only kiosk's pings
// and its watch for a lost host.
export function remoteTick() {
  if (remoteTransport && S.role === 'host' && Date.now() - lastBeatAt >= HEARTBEAT_MS) heartbeat();
  if (S.role === 'mirror') { mirrorLink?.tick?.(); mirrorCheck?.(); }
}
// Escape on the kiosk takes a message down: a pad that is gone can't hide it.
export function hideMessage() {
  if (!opMsgText || readOnly()) return false;
  showOpMsg(''); remoteTransport?.send({type:'show', text:''}); broadcastState();
  return true;
}
// A kiosk opened for a code: it follows the kiosk that holds it, or holds it.
export function joinFromLink() { if (joinedByCode) startMirror(codeParam('kiosk')); }
