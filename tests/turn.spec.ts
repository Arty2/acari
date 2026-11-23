import { test, expect, open, menu } from './fixtures';
import handler, { turnServers, cleanServers, TTL } from '../api/turn.js';

/*
 * The relay: api/turn.js asks the provider TURN_PROVIDER names (Metered by
 * default, or Cloudflare) for login details with the key in Vercel's
 * environment; the app asks api/turn for them when a remote session starts.
 * Neither is called here: their answers are fixed samples, in the shapes
 * their endpoints give.
 */
const meteredSample = [
	{ urls: 'stun:stun.relay.metered.ca:80' },
	{ urls: 'turn:global.relay.metered.ca:80', username: 'u', credential: 'c' },
	{ urls: 'turn:global.relay.metered.ca:80?transport=tcp', username: 'u', credential: 'c' },
	{ urls: 'turns:global.relay.metered.ca:443?transport=tcp', username: 'u', credential: 'c' }
];

test('by default the function asks Metered with the key, for the app named', async () => {
	const urls: string[] = [];
	const fake = (async (url: string) => { urls.push(url); return new Response(JSON.stringify(meteredSample)); }) as unknown as typeof fetch;
	for (const domain of ['acari', 'acari.metered.live', 'https://acari.metered.live/']) {
		const servers = await turnServers({ METERED_DOMAIN: domain, METERED_API_KEY: 'k&y' }, fake);
		expect(servers).toEqual(meteredSample.map((s) => ({ ...s, urls: [s.urls] })));
	}
	expect(new Set(urls)).toEqual(new Set(['https://acari.metered.live/api/v1/turn/credentials?apiKey=k%26y']));
});

test('Metered: no key, or a domain that is not Metered\'s, means no relay, and nothing asked', async () => {
	let called = false;
	const fake = (async () => { called = true; return new Response('[]'); }) as unknown as typeof fetch;
	expect(await turnServers({ METERED_DOMAIN: 'acari' }, fake)).toBeNull();
	expect(await turnServers({ METERED_DOMAIN: 'evil.example.com', METERED_API_KEY: 'k' }, fake)).toBeNull();
	expect(await turnServers({ TURN_PROVIDER: 'nobody', METERED_DOMAIN: 'acari', METERED_API_KEY: 'k' }, fake)).toBeNull();
	expect(called).toBe(false);
	const down = (async () => new Response('', { status: 503 })) as unknown as typeof fetch;
	await expect(turnServers({ METERED_DOMAIN: 'acari', METERED_API_KEY: 'k' }, down)).rejects.toThrow();
});
const sample = {
	iceServers: [
		{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.cloudflare.com:53'] },
		{
			urls: ['turn:turn.cloudflare.com:3478?transport=udp', 'turn:turn.cloudflare.com:53?transport=udp',
				'turn:turn.cloudflare.com:3478?transport=tcp', 'turns:turn.cloudflare.com:443?transport=tcp'],
			username: 'user', credential: 'secret'
		}
	]
};

test('with TURN_PROVIDER=cloudflare it asks Cloudflare with the key, and drops port 53', async () => {
	const calls: { url: string; init: RequestInit }[] = [];
	const fake = async (url: string, init: RequestInit) => {
		calls.push({ url, init });
		return new Response(JSON.stringify(sample), { status: 201 });
	};
	const servers = await turnServers({ TURN_PROVIDER: 'cloudflare', CF_TURN_KEY_ID: 'kid', CF_TURN_API_TOKEN: 'tok' }, fake as typeof fetch);
	expect(calls).toHaveLength(1);
	expect(calls[0].url).toBe('https://rtc.live.cloudflare.com/v1/turn/keys/kid/credentials/generate-ice-servers');
	expect(calls[0].init.method).toBe('POST');
	expect((calls[0].init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
	expect(JSON.parse(String(calls[0].init.body))).toEqual({ ttl: TTL });
	expect(servers).toEqual([
		{ urls: ['stun:stun.cloudflare.com:3478'] },
		{ urls: ['turn:turn.cloudflare.com:3478?transport=udp', 'turn:turn.cloudflare.com:3478?transport=tcp',
			'turns:turn.cloudflare.com:443?transport=tcp'], username: 'user', credential: 'secret' }
	]);
});

test('without a key, or when Cloudflare refuses, the function offers no relay', async () => {
	let called = false;
	const fake = (async () => { called = true; return new Response('', { status: 401 }); }) as unknown as typeof fetch;
	expect(await turnServers({ TURN_PROVIDER: 'cloudflare' }, fake)).toBeNull();
	expect(called).toBe(false); // nothing asked without a key
	expect(await turnServers({ TURN_PROVIDER: 'cloudflare', CF_TURN_KEY_ID: 'kid', CF_TURN_API_TOKEN: 'bad' }, fake)).toBeNull();
	// Down or busy is an error (502 to the page), not "no relay": the page
	// keeps a "no relay" for half a day, and an error not at all.
	const down = (async () => new Response('', { status: 503 })) as unknown as typeof fetch;
	await expect(turnServers({ TURN_PROVIDER: 'Cloudflare ', CF_TURN_KEY_ID: 'kid', CF_TURN_API_TOKEN: 'tok' }, down)).rejects.toThrow();
	expect(cleanServers('junk')).toBeNull();
	expect(cleanServers([{ urls: 'http://example.com' }, null, { urls: 'turn:x:53' }])).toBeNull();
	// The older endpoint's single object is taken too.
	expect(cleanServers({ urls: 'turn:t:3478', username: 'u', credential: 'c' })).toEqual([{ urls: ['turn:t:3478'], username: 'u', credential: 'c' }]);
});

test('the function answers only GET from this site, never cached, and 204 without a key', async () => {
	const call = async (method: string, site?: string) => {
		const res = { code: 0, headers: {} as Record<string, string>,
			setHeader(k: string, v: string) { this.headers[k] = v; },
			status(c: number) { this.code = c; return this; }, end() { return this; }, json() { return this; } };
		await handler({ method, headers: site ? { 'sec-fetch-site': site } : {} }, res);
		return res;
	};
	const names = ['TURN_PROVIDER', 'METERED_DOMAIN', 'METERED_API_KEY', 'CF_TURN_KEY_ID', 'CF_TURN_API_TOKEN'];
	const saved = Object.fromEntries(names.map((n) => [n, process.env[n]]));
	for (const n of names) delete process.env[n];
	try {
		expect((await call('POST')).code).toBe(405);
		expect((await call('GET', 'cross-site')).code).toBe(403); // another site's page
		expect((await call('GET', 'none')).code).toBe(204); // the address typed in, as README § Deployment checks it
		const ok = await call('GET', 'same-origin');
		expect(ok.code).toBe(204);
		expect(ok.headers['Cache-Control']).toBe('no-store');
	} finally {
		for (const n of names) if (saved[n] !== undefined) process.env[n] = saved[n];
	}
});

// PeerJS replaced by a stand-in that records what it is given, so the
// settings a session starts with can be read without any network.
async function recordPeer(page: import('@playwright/test').Page) {
	await page.route('**/vendor/peerjs.min.js', (r) => r.fulfill({
		contentType: 'text/javascript',
		body: 'window.Peer = class { constructor(id, o) { this.options = o; (window.peerOpts ??= []).push(o); } on() {} destroy() {} };'
	}));
}
const opts = (page: import('@playwright/test').Page) =>
	page.evaluate(() => (window as unknown as { peerOpts?: { config: { iceServers: { urls: string | string[] }[] } }[] }).peerOpts ?? []);

test('a session takes the relay api/turn offers', async ({ page }) => {
	await recordPeer(page);
	await page.route('**/api/turn', (r) => r.fulfill({ json: { iceServers: sample.iceServers.slice(1) } }));
	await open(page, '#mins=20');
	await menu(page);
	await page.locator('#btn-remote').click();
	await expect.poll(async () => (await opts(page)).length).toBe(1);
	const urls = (await opts(page))[0].config.iceServers.flatMap((s) => s.urls);
	expect(urls).toContain('stun:stun.l.google.com:19302'); // the direct route first, as before
	expect(urls).toContain('turns:turn.cloudflare.com:443?transport=tcp');
});

test('with no relay offered, a session starts as before', async ({ page }) => {
	await recordPeer(page);
	await open(page, '#mins=20');
	await menu(page);
	await page.locator('#btn-remote').click(); // the test server answers 204, as Vercel does without a key
	await expect.poll(async () => (await opts(page)).length).toBe(1);
	expect((await opts(page))[0].config.iceServers).toEqual([
		{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }
	]);
});

test('a relay answer that failed is asked for again at the next session', async ({ page, errors }) => {
	await recordPeer(page);
	let calls = 0;
	await page.route('**/api/turn', (r) => (++calls === 1 ? r.fulfill({ status: 502, body: '' }) : r.fulfill({ json: { iceServers: sample.iceServers.slice(1) } })));
	await open(page, '#mins=20');
	await menu(page);
	await page.locator('#btn-remote').click();
	await expect.poll(async () => (await opts(page)).length).toBe(1);
	await page.locator('#remote-stop').click(); // the session ends
	await menu(page);
	await page.locator('#btn-remote').click(); // and a new one starts
	await expect.poll(async () => (await opts(page)).length).toBe(2);
	const urls = (await opts(page))[1].config.iceServers.flatMap((s) => s.urls);
	expect(urls).toContain('turns:turn.cloudflare.com:443?transport=tcp');
	expect(calls).toBe(2);
	// The failed answer the browser logs is the point here; nothing else.
	expect(errors).toHaveLength(1);
	expect(errors[0]).toMatch(/502/);
	errors.length = 0;
});

test('a relay answer that failed is asked for again a minute later, within the same session', async ({ page, errors }) => {
	await recordPeer(page);
	let calls = 0;
	await page.route('**/api/turn', (r) => (++calls === 1 ? r.fulfill({ status: 502, body: '' }) : r.fulfill({ json: { iceServers: sample.iceServers.slice(1) } })));
	await open(page, '#mins=20');
	await menu(page);
	await page.locator('#btn-remote').click();
	await expect.poll(async () => (await opts(page)).length).toBe(1);
	const urls = async () => (await opts(page))[0].config.iceServers.flatMap((s) => s.urls);
	expect(await urls()).not.toContain('turns:turn.cloudflare.com:443?transport=tcp');
	await page.clock.runFor(61_000);
	await expect.poll(urls).toContain('turns:turn.cloudflare.com:443?transport=tcp'); // for connections from now on
	expect(errors).toHaveLength(1); // the 502, which is the point here
	errors.length = 0;
});

test('a site without api/turn (404) is not asked again every minute', async ({ page, errors }) => {
	await recordPeer(page);
	let calls = 0;
	await page.route('**/api/turn', (r) => { calls++; return r.fulfill({ status: 404, body: '' }); });
	await open(page, '#mins=20');
	await menu(page);
	await page.locator('#btn-remote').click();
	await expect.poll(async () => (await opts(page)).length).toBe(1);
	await page.clock.runFor(61_000); // past the minute a failure would wait
	expect(calls).toBe(1); // kept as "no relay here", as a 204 is
	expect(errors).toHaveLength(1); // the 404 the browser logs, once
	errors.length = 0;
});
