// The one part of Acari that runs on a server (a Vercel function, outside
// app/): it hands a browser login details for a TURN relay, which carries a
// remote session between devices that can't reach each other directly
// (mobile data, venue and office networks). The key that gets them stays
// here, in Vercel's environment, never in a page.
//
// The relay is chosen by TURN_PROVIDER, so it can be changed back and forth
// in Vercel's settings without touching the code:
//
//   TURN_PROVIDER       metered (the default) or cloudflare
//
//   Metered Open Relay (metered.ca):
//   METERED_DOMAIN      the app's domain, as "acari.metered.live" or "acari"
//   METERED_API_KEY     the TURN credential's API key (Get credential, then
//                       Show API Key, in the Metered dashboard)
//
//   Cloudflare (Realtime, then TURN, in its dashboard):
//   CF_TURN_KEY_ID      the TURN key's ID
//   CF_TURN_API_TOKEN   the TURN key's API token
//
// Without the chosen provider's keys it answers 204, no relay: the app
// connects as it did before, directly or not at all.

// How long Cloudflare's details work for. (Metered's last as long as the
// credential.) A page asks again before then (transport.js).
export const TTL = 24 * 3600;
// Under the page's own wait for this function (RELAY_WAIT_MS, 3 s, in
// transport.js): an answer that comes later than that is thrown away there.
const WAIT_MS = 2500;

// The relay's servers, as RTCPeerConnection takes them, or null when there
// is no relay to offer. fetchFn is passed in so it can be tested offline.
export async function turnServers(env, fetchFn = fetch) {
  const provider = (env.TURN_PROVIDER || 'metered').trim().toLowerCase();
  if (provider === 'cloudflare') return cloudflare(env, fetchFn);
  if (provider === 'metered') return metered(env, fetchFn);
  return null; // a name it doesn't know: no relay, rather than a guess
}

async function metered(env, fetchFn) {
  const key = env.METERED_API_KEY;
  let domain = (env.METERED_DOMAIN || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (domain && !domain.includes('.')) domain += '.metered.live'; // the app's name alone
  // Only a Metered address: the variable can't send the key anywhere else.
  if (!key || !/^[a-z0-9-]+\.metered\.live$/.test(domain)) return null;
  const r = await fetchFn(`https://${domain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(key)}`,
    { signal: AbortSignal.timeout(WAIT_MS) });
  return answer(r, list => list);
}

async function cloudflare(env, fetchFn) {
  const id = env.CF_TURN_KEY_ID, token = env.CF_TURN_API_TOKEN;
  if (!id || !token) return null;
  const r = await fetchFn(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(id)}/credentials/generate-ice-servers`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ttl: TTL }),
    signal: AbortSignal.timeout(WAIT_MS),
  });
  return answer(r, j => j?.iceServers);
}

// Refused (a bad or revoked key): no relay, as with none set. Down or busy
// (5xx, 429): an error, so the page asks again soon instead of keeping
// "no relay" for half a day (transport.js).
async function answer(r, pick) {
  if (r.status >= 500 || r.status === 429) throw new Error(`relay: ${r.status}`);
  if (!r.ok) return null;
  return cleanServers(pick(await r.json()));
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
