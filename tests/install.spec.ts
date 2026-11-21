import { readFileSync, readdirSync } from 'node:fs';
import { test, expect, open, visit, menu, freezeAt } from './fixtures';

// An installable web app: a manifest a browser accepts, icons it can use, and
// a service worker that lets the app open with no network.

test('the manifest names the app, starts at its own folder, and its icons are there', async ({ page }) => {
	await open(page);
	const href = await page.locator('link[rel="manifest"]').getAttribute('href');
	const res = await page.request.get('/' + href);
	expect(res.headers()['content-type']).toContain('application/manifest+json');
	const m = await res.json();
	expect(m.name).toBe('Acari');
	expect(m.display).toBe('standalone');
	expect(m.start_url).toBe('./');
	// What a browser asks for before it offers to install: a 192 and a 512 px icon.
	expect(m.icons.map((i: { sizes: string }) => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
	for (const icon of m.icons) {
		const got = await page.request.get('/' + icon.src);
		expect(got.status(), icon.src).toBe(200);
		expect(got.headers()['content-type'], icon.src).toContain(icon.type);
	}
	const png = readFileSync('app/icons/icon-512.png');
	expect(png.readUInt32BE(16)).toBe(512); // the PNG is the size it says
	expect(png.readUInt32BE(20)).toBe(512);
});

test('the last row is install in a group of its own, then share, remote and kiosk, only as wide as they need', async ({ page }) => {
	await open(page);
	await menu(page);
	await expect(page.locator('.tb-last .tb-btn')).toHaveText(['share', 'remote', 'kiosk']);
	const [group, last, install, share, kiosk, sound] = await Promise.all(
		['#tb-install', '.tb-last', '#btn-install', '#btn-share', '#btn-fullscreen', '.tb-group:has(#btn-sound)'].map(async (s) => (await page.locator(s).boundingBox())!)
	);
	expect(Math.abs(group.y - last.y)).toBeLessThan(1); // one line
	expect(group.y).toBeGreaterThan(sound.y); // below the rows above
	expect(group.x + group.width).toBeLessThan(last.x); // install apart, on the left
	expect(install.x).toBeGreaterThanOrEqual(group.x);
	expect(share.x - last.x).toBeLessThan(12); // share first in its group
	expect(last.width).toBeLessThan(400); // not stretched across the menu
	expect(Math.abs(last.x + last.width - (sound.x + sound.width))).toBeLessThan(1); // right edges line up with the row above
	expect(kiosk.x + kiosk.width).toBeLessThanOrEqual(last.x + last.width);
	const help = (await page.locator('#btn-tick').boundingBox())!;
	expect(group.x).toBeGreaterThan(help.x + help.width); // clear of the ? button
});

test("where the browser has no install window to open, Install says where the browser's own is", async ({ page }) => {
	await open(page);
	await menu(page);
	await page.locator('#btn-install').click();
	await expect(page.locator('#status-hint')).toHaveText(/install from the browser menu/i);
});

test('Install opens the browser’s install window when it has offered one', async ({ page }) => {
	await open(page);
	await page.evaluate(() => {
		const e = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
			prompt: () => { (window as unknown as { prompted: boolean }).prompted = true; }
		});
		window.dispatchEvent(e);
	});
	await menu(page);
	await page.locator('#btn-install').click();
	expect(await page.evaluate(() => (window as unknown as { prompted?: boolean }).prompted)).toBe(true);
	await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
	await expect(page.locator('#btn-install')).toBeHidden(); // nothing left to install
	await expect(page.locator('#tb-install')).toBeHidden(); // nor an empty box for it
});

test('the service worker lists every file of the app', () => {
	// The gates check this too; here it fails beside the offline test it explains.
	const listed = [...readFileSync('app/sw.js', 'utf8').match(/const FILES = \[([^\]]*)\]/)![1].matchAll(/'([^']+)'/g)].map((m) => m[1]).sort();
	const shipped = (readdirSync('app', { recursive: true, withFileTypes: true }) as import('node:fs').Dirent[])
		.filter((d) => d.isFile() && d.name !== 'sw.js' && !d.name.endsWith('.LICENSE'))
		.map((d) => (d.parentPath + '/' + d.name).replace(/^app\//, '').replace(/^index\.html$/, './'))
		.sort();
	expect(listed).toEqual(shipped);
});

test.describe('with the service worker on', () => {
	test.use({ serviceWorkers: 'allow' });

	test('once visited, the app opens with no network: the timer, and a remote pad', async ({ page, context }) => {
		await freezeAt(page, '2026-11-14T10:12:00');
		await visit(page, '/#mins=7');
		// The worker has taken its copy and taken charge of the page.
		await page.evaluate(() => navigator.serviceWorker.ready.then(() => new Promise<void>((done) => {
			if (navigator.serviceWorker.controller) return done();
			navigator.serviceWorker.addEventListener('controllerchange', () => done(), { once: true });
		})));
		// Every file sw.js lists (the test above checks that list is the whole app).
		const files = readFileSync('app/sw.js', 'utf8').match(/const FILES = \[([^\]]*)\]/)![1].match(/'[^']+'/g)!.length;
		const cached = await page.evaluate(async () => (await (await caches.open((await caches.keys())[0])).keys()).length);
		expect(cached).toBe(files);

		await context.setOffline(true);
		await visit(page, '/#mins=25&label=Offline');
		await expect(page.locator('#timer-display')).toHaveText('25:00');
		await expect(page.locator('#session-label')).toHaveText('Offline');
		await page.keyboard.press('Space');
		await expect(page.locator('#timer-display')).toHaveClass(/s-run/);

		// The pad's module was never fetched by this page; it comes from the copy.
		await visit(page, '/#remote=ABCDEF');
		await expect(page.locator('#remote-pad')).toBeVisible();
		await expect(page.locator('#rc-code-input')).toHaveValue('ABCDEF');
	});
});

test.describe('a new version', () => {
	test.use({ serviceWorkers: 'allow' });

	test('waits while the timer is running, and is taken once it is idle, keeping the length on screen', async ({ page, context }) => {
		await freezeAt(page, '2026-11-14T10:12:00');
		await visit(page, '/#mins=7');
		await page.evaluate(() => navigator.serviceWorker.ready.then(() => new Promise<void>((done) => {
			if (navigator.serviceWorker.controller) return done();
			navigator.serviceWorker.addEventListener('controllerchange', () => done(), { once: true });
		})));
		// Publish a "new version": the test server serves the same worker under
		// another version number to a context with this cookie.
		await context.addCookies([{ name: 'sw-version', value: '9.9.9', url: page.url() }]);

		await page.keyboard.press('1');
		await page.keyboard.press('2');
		await page.keyboard.press('Enter'); // a length set by hand: 12:00, saved nowhere
		await page.keyboard.press('Space'); // running
		await page.evaluate(() => { (window as unknown as { same: boolean }).same = true; });
		await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r!.update()));
		await expect.poll(() => page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => !!r?.waiting))).toBe(true);
		await page.clock.runFor(5_000);
		expect(await page.evaluate(() => (window as unknown as { same?: boolean }).same)).toBe(true); // not reloaded mid-session
		const meta = await page.locator('meta[name="version"]').getAttribute('content');
		await expect(page.locator('#app-version')).toHaveText(`v${meta} > 9.9.9`); // the top line says one is waiting

		await page.keyboard.press('Space'); // paused: still a session under way
		await page.clock.runFor(5_000);
		expect(await page.evaluate(() => (window as unknown as { same?: boolean }).same)).toBe(true);

		await page.keyboard.press('End'); // reset: nothing under way
		await page.keyboard.press('1');
		await page.keyboard.press('2');
		await page.keyboard.press('Enter');
		await Promise.all([page.waitForEvent('load'), page.clock.runFor(5_000)]);
		await page.waitForFunction(() => 'ready' in document.documentElement.dataset);
		expect(await page.evaluate(() => (window as unknown as { same?: boolean }).same)).toBeUndefined(); // reloaded
		expect(await page.evaluate(() => caches.keys())).toEqual(['tick-9.9.9']);
		await expect(page.locator('#timer-display')).toHaveText('12:00'); // the length came along
	});

	// A page with a controller, and a new version waiting for it.
	async function withUpdateWaiting(page: import('@playwright/test').Page, context: import('@playwright/test').BrowserContext, path: string) {
		await freezeAt(page, '2026-11-14T10:12:00');
		await visit(page, path);
		await page.evaluate(() => navigator.serviceWorker.ready.then(() => new Promise<void>((done) => {
			if (navigator.serviceWorker.controller) return done();
			navigator.serviceWorker.addEventListener('controllerchange', () => done(), { once: true });
		})));
		await context.addCookies([{ name: 'sw-version', value: '9.9.9', url: page.url() }]);
		await page.evaluate(() => { (window as unknown as { same: boolean }).same = true; });
		await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r!.update()));
		await expect.poll(() => page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => !!r?.waiting))).toBe(true);
	}
	const same = (page: import('@playwright/test').Page) => page.evaluate(() => (window as unknown as { same?: boolean }).same);

	test('waits while a window is open, and during a remote session', async ({ page, context }) => {
		await withUpdateWaiting(page, context, '/#mins=7');
		await page.keyboard.press('n'); // the queue window
		await page.clock.runFor(5_000);
		expect(await same(page)).toBe(true);
		await page.locator('#next-cancel').click();
		await menu(page);
		await page.locator('#btn-remote').click(); // a remote session starts
		await page.locator('#remote-modal-close').click();
		await page.keyboard.press('Escape'); // the menu too
		await page.clock.runFor(5_000);
		expect(await same(page)).toBe(true); // a code is out there; a reload would drop it
	});

	test('the top line pulses ">" while a new version downloads, then names it', async ({ page, context }) => {
		await freezeAt(page, '2026-11-14T10:12:00');
		await visit(page, '/#mins=7');
		await page.evaluate(() => navigator.serviceWorker.ready.then(() => new Promise<void>((done) => {
			if (navigator.serviceWorker.controller) return done();
			navigator.serviceWorker.addEventListener('controllerchange', () => done(), { once: true });
		})));
		await page.keyboard.press('Space'); // running, so it isn't taken at once
		await context.addCookies([
			{ name: 'sw-version', value: '9.9.9', url: page.url() },
			{ name: 'sw-slow', value: '800', url: page.url() }, // its files come slowly
		]);
		const meta = await page.locator('meta[name="version"]').getAttribute('content');
		await page.evaluate(() => { navigator.serviceWorker.getRegistration().then((r) => r!.update()); });
		const arrow = page.locator('#app-version .ver-arrow');
		await expect(arrow).toHaveClass(/loading/); // downloading: the number isn't known yet
		await expect(page.locator('#app-version')).toHaveText(`v${meta} >`);
		await expect(arrow).toHaveCSS('animation-name', 'ver-pulse');
		await expect(page.locator('#app-version')).toHaveText(`v${meta} > 9.9.9`, { timeout: 15_000 }); // downloaded
		await expect(arrow).not.toHaveClass(/loading/);
	});

	test('over a version from before 0.4.2, whose pages can\'t ask, a new one takes over at once', async ({ page, context }) => {
		await freezeAt(page, '2026-11-14T10:12:00');
		await visit(page, '/#mins=7');
		await page.evaluate(() => navigator.serviceWorker.ready.then(() => new Promise<void>((done) => {
			if (navigator.serviceWorker.controller) return done();
			navigator.serviceWorker.addEventListener('controllerchange', () => done(), { once: true });
		})));
		await page.evaluate(() => caches.open('tick-0.4.1')); // as an old version leaves it
		await context.addCookies([{ name: 'sw-version', value: '9.9.9', url: page.url() }]);
		await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r!.update()));
		await expect.poll(() => page.evaluate(() => caches.keys())).toEqual(['tick-9.9.9']); // active, the old copies gone
		expect(await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => !!r?.waiting))).toBe(false);
	});

	test('a remote pad waiting for a code doesn\'t reload while one is being typed', async ({ page, context }) => {
		await withUpdateWaiting(page, context, '/#remote');
		await page.locator('#rc-code-input').fill('AB');
		await page.clock.runFor(5_000);
		expect(await same(page)).toBe(true);
	});

	test('a remote pad with a timer to control waits too', async ({ page, context }) => {
		await withUpdateWaiting(page, context, '/#remote=ABCDEF');
		await page.clock.runFor(5_000);
		expect(await same(page)).toBe(true);
	});

});
