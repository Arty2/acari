// The one part of Acari that runs on a server (a Vercel function, outside
// app/): it hands a browser short-lived login details for Cloudflare's TURN
// relay, which carries a remote session between devices that can't reach
// each other directly (mobile data, venue and office networks). The API
// token that makes them stays here, in Vercel's environment, never in a page.
//
//   CF_TURN_KEY_ID      the TURN key's ID       (Cloudflare dashboard,
//   CF_TURN_API_TOKEN   the TURN key's API token  Realtime → TURN)
//
// Without them it answers 204, no relay: the app connects as it did before,
// directly or not at all.

// How long the details work for. A page asks again before then (transport.js).
export const TTL = 24 * 3600;

// The relay's servers, as RTCPeerConnection takes them, or null when there
// is no relay to offer. fetchFn is passed in so it can be tested offline.
export async function turnServers(env, fetchFn = fetch) {
  const id = env.CF_TURN_KEY_ID, token = env.CF_TURN_API_TOKEN;
  if (!id || !token) return null;
  const r = await fetchFn(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(id)}/credentials/generate-ice-servers`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ttl: TTL }),
    signal: AbortSignal.timeout(5000),
  });
  // Refused (a bad or revoked key): no relay, as with none set. Down or
  // busy (5xx, 429): an error, so the page asks again soon instead of
  // keeping "no relay" for half a day (transport.js).
  if (r.status >= 500 || r.status === 429) throw new Error(`relay: ${r.status}`);
  if (!r.ok) return null;
  const { iceServers } = await r.json();
  return cleanServers(iceServers);
}

// Only well-formed entries, and none on port 53: browsers refuse it, and
// trying it only slows the connection down.
export function cleanServers(list) {
  if (!Array.isArray(list)) list = list ? [list] : [];
  const out = [];
  for (const s of list) {
    if (!s || typeof s !== 'object') continue;
    const urls = (Array.isArray(s.urls) ? s.urls : [s.urls])
      .filter(u => typeof u === 'string' && /^(stun|turns?):/.test(u) && !/:53(\?|$)/.test(u));
    if (!urls.length) continue;
    out.push({ urls, ...(typeof s.username === 'string' ? { username: s.username } : {}),
      ...(typeof s.credential === 'string' ? { credential: s.credential } : {}) });
  }
  return out.length ? out : null;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).end();
  // Only for the app's own pages: a browser marks a request another site
  // makes. (A script outside a browser can still ask; the relay's allowance
  // is what such a one would spend, and the details expire.) An address
  // typed into the browser ('none') is let through: README § Deployment
  // checks the relay that way.
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin' && site !== 'none') return res.status(403).end();
  try {
    const iceServers = await turnServers(process.env);
    if (!iceServers) return res.status(204).end();
    res.status(200).json({ iceServers });
  } catch {
    res.status(502).end(); // the app carries on without a relay
  }
}
