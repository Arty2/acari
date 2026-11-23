import { test, expect, open, menu } from './fixtures';

/*
 * The kiosk button with a second screen. No test machine has two, so the
 * Window Management API is stood in for: two screens side by side, and a
 * requestFullscreen that records which one it was asked for.
 */
async function twoScreens(page: import('@playwright/test').Page, opts: { refuse?: boolean } = {}) {
	await page.addInitScript((refuse) => {
		const here = { label: 'laptop', availLeft: 0, availTop: 0, availWidth: 1440, availHeight: 900 };
		const there = { label: 'projector', availLeft: 1440, availTop: 0, availWidth: 1920, availHeight: 1080 };
		Object.defineProperty(screen, 'isExtended', { configurable: true, value: true });
		const w = window as unknown as { getScreenDetails: () => Promise<unknown>; fsScreen?: string };
		w.getScreenDetails = async () => ({ currentScreen: here, screens: [here, there] });
		Element.prototype.requestFullscreen = function (o?: { screen?: { label: string } }) {
			if (refuse) return Promise.reject(new TypeError('no activation'));
			w.fsScreen = o?.screen?.label;
			return Promise.resolve();
		};
	}, !!opts.refuse);
}

test('with a second screen, kiosk goes fullscreen there and opens a remote pad here', async ({ page, context }) => {
	await twoScreens(page);
	await open(page, '#mins=20');
	await menu(page);
	const [remote] = await Promise.all([context.waitForEvent('page'), page.locator('#btn-fullscreen').click()]);
	expect(await page.evaluate(() => (window as unknown as { fsScreen?: string }).fsScreen)).toBe('projector');
	await expect(page.locator('body')).toHaveClass(/kiosk/);
	expect(remote.url()).toMatch(/#remote=[A-HJ-NP-Z2-9]{6}$/); // a session started for it
});

test('when fullscreen is refused (the first press went to the question), kiosk asks for another press', async ({ page }) => {
	await twoScreens(page, { refuse: true });
	await open(page, '#mins=20');
	await menu(page);
	await page.locator('#btn-fullscreen').click();
	await expect(page.locator('#status-hint')).toHaveText('kiosk again for the other screen');
	await expect(page.locator('body')).not.toHaveClass(/kiosk/);
});

test('with one screen, kiosk is as it was', async ({ page }) => {
	await open(page, '#mins=20');
	await menu(page);
	await page.locator('#btn-fullscreen').click();
	await expect(page.locator('body')).toHaveClass(/kiosk/);
	expect(page.context().pages()).toHaveLength(1); // no remote window
});
