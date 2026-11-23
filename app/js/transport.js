// ── Remote control: how the screens talk ──────────────
// One kiosk holds the timer. Remote pads and read-only kiosks are its
// clients. Two transports, used together:
//   BroadcastChannel — tabs of one browser; needs no network
//   WebRTC (PeerJS)  — other devices; needs the internet to be introduced
// A message may arrive both ways; the kiosk runs each command once (by id).
//
// Both expose:  .send(msg)  .onmessage = fn(msg)  .close()

export const HEARTBEAT_MS = 2000;
// Three missed heartbeats: the other side is gone.
export const LOST_MS = 6000;

export function bcTransport(code) {
  const ch = new BroadcastChannel('tick-rc-' + code);
  const t = { onmessage: null,
    send(msg) { try { ch.postMessage(msg); } catch {} },
    close() { ch.close(); }
  };
  ch.onmessage = e => t.onmessage?.(e.data);
  return t;
}

// PeerJS ships with the app (vendor/), so the only thing asked of the network
// is the introduction. It is loaded the first time a remote session starts.
let peerLib = null;
const loadPeer = () => peerLib ??= new Promise((resolve, reject) => {
  const script = document.createElement('script');
  script.src = 'vendor/peerjs.min.js';
  script.onload = resolve;
  script.onerror = () => { peerLib = null; reject(new Error('PeerJS load failed')); };
  document.head.appendChild(script);
});

// A TURN relay (Metered's or Cloudflare's), for devices that can't reach
// each other directly (mobile data, venue and office networks): its login
// details come from this site's own api/turn, which holds the key. None
// there (no key set, or offline, or slow): an empty list, and the devices
// connect as they can.
// Asked once a page, and again once the details are half way to expiring.
// An answer that didn't come (offline, slow, a server error) isn't kept:
// a session asks again a minute later, and so does the next one, rather
// than going without for half a day.
const RELAY_WAIT_MS = 3000, RELAY_KEEP_MS = 12 * 3600_000, RELAY_RETRY_MS = 60_000;
// A refresh that fails keeps the last list it had: those logins are only
// half way to expiring, and dropping them would leave the next minute's
// connections without a relay.
let relay = null, relayAt = 0, relayLast = [];
const relayServers = () => {
  if (relay && Date.now() - relayAt < RELAY_KEEP_MS) return relay;
  relayAt = Date.now();
  const forget = () => { relay = null; return relayLast; };
  return relay = fetch('api/turn', {cache: 'no-store', signal: AbortSignal.timeout(RELAY_WAIT_MS)})
    // 4xx: no relay here (a host without api/turn, say), kept as 204 is;
    // only a server that is down or busy is asked again a minute later.
    .then(r => r.status === 200 ? r.json() : r.status >= 500 || r.status === 429 ? forget() : null)
    .then(j => relayLast = Array.isArray(j) ? j : Array.isArray(j?.iceServers) ? j.iceServers : [])
    .catch(forget);
};
const STUN = [{urls:'stun:stun.l.google.com:19302'},{urls:'stun:stun1.l.google.com:19302'}];

// The kiosk registers as "tick-CODE"; clients get an id of their own and dial
// that one. onFail gets the error's type ("unavailable-id" when another
// kiosk already holds the code).
export function peerTransport(code, isClient, onReady, onFail) {
  Promise.all([loadPeer(), relayServers()]).then(([, turn]) => {
    const peer = new window.Peer(isClient ? undefined : 'tick-' + code, {
      config: { iceServers: [...STUN, ...turn] }
    });
    // A page left in a session for days outlives the relay's logins (a day,
    // api/turn.js): new ones as the old pass half way, which PeerJS reads
    // for every connection made from then on. (A minute over: the stored
    // ones are kept for exactly RELAY_KEEP_MS.) After an answer that didn't
    // come, a minute instead (above).
    let refresh = null;
    const later = () => { refresh = setTimeout(() => relayServers().then(turn => {
      if (peer.destroyed) return;
      peer.options.config = {...peer.options.config, iceServers: [...STUN, ...turn]};
      later();
    }), relay ? RELAY_KEEP_MS + 60_000 : RELAY_RETRY_MS); };
    later();
    let conns = [];
    const t = { connected: false, onmessage: null,
      send(msg) { conns.forEach(c => { try { c.send(msg); } catch {} }); },
      close() { clearTimeout(refresh); window.removeEventListener('online', rejoin); peer.destroy(); }
    };
    const wireConn = conn => {
      conn.on('open', () => { conns.push(conn); t.connected = true; t.onmessage?.({type:'_peerOpen'}); });
      // With the connection it came on, so the kiosk can say where a device is.
      conn.on('data', msg => { t.onmessage?.(msg, conn); });
      conn.on('close', () => { conns = conns.filter(c => c !== conn); t.connected = conns.length > 0; });
    };
    if (isClient) {
      // A client dials the kiosk; if the kiosk is lost it dials again, which
      // reaches a kiosk that has taken over the same code.
      t.reconnect = () => { if (!conns.length && peer.open) wireConn(peer.connect('tick-' + code, {reliable:true})); };
      peer.on('open', () => t.reconnect());
    } else {
      peer.on('connection', wireConn);
    }
    // The connection's own address pair, for the list of who is there.
    t.peerAddr = () => peerAddr(conns[0]);
    peer.on('error', e => { if (!t.connected) onFail(e?.type ?? String(e)); });
    // Back online after a drop: rejoin the broker, so the other side can
    // be reached again without reloading either page.
    const rejoin = () => { if (peer.disconnected && !peer.destroyed) peer.reconnect(); };
    window.addEventListener('online', rejoin);
    peer.on('open', () => onReady(t));
  }).catch(e => onFail(String(e)));
}

// Where the other end of a WebRTC connection is, as its chosen candidate
// pair says: {addr, net}. addr is an IP address, or '' where the browser
// hides it (a name ending .local); net is 'lan' for a device on this network,
// 'net' across the internet, 'relay' through a relay server.
export async function peerAddr(conn) {
  const pc = conn?.peerConnection;
  if (!pc?.getStats) return null;
  try {
    const stats = await pc.getStats();
    let pair = null;
    stats.forEach(r => { if (r.type === 'transport' && r.selectedCandidatePairId) pair = stats.get(r.selectedCandidatePairId); });
    if (!pair) stats.forEach(r => { if (!pair && r.type === 'candidate-pair' && r.state === 'succeeded' && r.nominated) pair = r; });
    const rc = pair && stats.get(pair.remoteCandidateId);
    if (!rc) return null;
    const a = String(rc.address ?? rc.ip ?? '');
    return {
      addr: /^[0-9a-f.:]+$/i.test(a) ? a.slice(0, 45) : '',
      net: rc.candidateType === 'relay' ? 'relay' : rc.candidateType === 'host' ? 'lan' : 'net',
    };
  } catch { return null; }
}

// What this device is, in two words, for the list of who is there:
// "iPhone · Safari". From the user agent, which says no more than that here.
export function deviceName() {
  const ua = navigator.userAgent;
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'iPad'
    : /Android/.test(ua) ? 'Android' : /CrOS/.test(ua) ? 'ChromeOS' : /Mac OS X|Macintosh/.test(ua) ? 'Mac'
    : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '';
  const br = /Edg\//.test(ua) ? 'Edge' : /Firefox\/|FxiOS/.test(ua) ? 'Firefox' : /OPR\//.test(ua) ? 'Opera'
    : /Chrome\/|CriOS/.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
  return [os, br].filter(Boolean).join(' · ') || 'Browser';
}

// A client's link to the kiosk — a remote pad's, or a read-only kiosk's. It
// says hello (with its role and an id, so the kiosk can count who is there),
// keeps saying it is alive, and says goodbye when the page goes.
export function clientLink(code, role, onMessage, onPeerFail = () => {}) {
  const cid = Math.random().toString(36).slice(2, 10);
  const bc = bcTransport(code);
  let peer = null, closed = false;
  const link = {
    cid,
    send(msg) { bc.send(msg); peer?.send(msg); },
    reconnect() { peer?.reconnect?.(); },
    // Where the kiosk is, over WebRTC; null over BroadcastChannel alone.
    peerAddr() { return peer?.connected ? peer.peerAddr() : Promise.resolve(null); },
    close() {
      if (closed) return; closed = true;
      link.send({type:'bye', cid});
      clearTimeout(helloTid); clearInterval(pingTid);
      window.removeEventListener('pagehide', link.close);
      window.removeEventListener('online', link.reconnect);
      bc.close(); peer?.close();
    },
  };
  const dev = deviceName();
  const hello = () => link.send({type:'hello', role, cid, dev});
  const receive = msg => {
    if (closed || !msg || typeof msg !== 'object') return;
    // A kiosk that has just arrived, or a WebRTC link that has just opened.
    if (msg.type === 'hostHello' || msg.type === '_peerOpen') hello();
    onMessage(msg);
  };
  bc.onmessage = receive;
  const helloTid = setTimeout(hello, 100);
  let lastPingAt = 0;
  const ping = () => { lastPingAt = Date.now(); link.send({type:'ping', role, cid, dev}); };
  const pingTid = setInterval(ping, HEARTBEAT_MS);
  // Called by a page with a steadier clock (a worker's) than its own timers,
  // which a hidden tab has slowed: a ping, if one is due.
  link.tick = () => { if (!closed && Date.now() - lastPingAt >= HEARTBEAT_MS) ping(); };
  peerTransport(code, true,
    t => { if (closed) { t.close(); return; } peer = t; t.onmessage = receive; },
    onPeerFail);
  window.addEventListener('pagehide', link.close);
  window.addEventListener('online', link.reconnect);
  return link;
}
