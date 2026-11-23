import { test, expect, open, reopen, digits, letStorageSettle, menu, settled, shareLink } from './fixtures';

// How a screen shows the timer: the counter's size, the parts around it, and
// an overlay for streaming software. Set from a link for one visit, or in the
// Display window (D), which saves them. Each screen's own.
const fontSize = (page: import('@playwright/test').Page) => digits(page).evaluate((d) => parseFloat(getComputedStyle(d).fontSize));

test('a link sets the size of the time and hides parts, for that visit only', async ({ page }) => {
	await open(page, '#mins=25&label=Talk&next=Break>5');
	await settled(page);
	const normal = await fontSize(page);
	await open(page, '#mins=25&label=Talk&next=Break>5&size=50&hide=top,queue,bogus');
	await settled(page);
	expect(await fontSize(page)).toBeCloseTo(normal / 2, 0);
	await expect(page.locator('#top-bar')).toBeHidden();
	await expect(page.locator('#session-queue')).toBeHidden();
	await expect(page.locator('#session-label')).toHaveText('Talk'); // not hidden
	await letStorageSettle(page);
	expect(await page.evaluate(() => JSON.parse(localStorage.getItem('tick_prefs') ?? '{}').display)).toBeUndefined();
});

test('the share window shows changes as they are made; Cancel puts them back, Apply keeps them', async ({ page }) => {
	await open(page, '#mins=25&label=Talk&next=Break>5');
	await page.keyboard.press('d');
	await expect(page.locator('#share-modal')).toHaveClass(/open/);
	await page.locator('#share-modal [data-part="queue"]').uncheck();
	await expect(page.locator('#session-queue')).toBeHidden(); // at once
	await page.locator('#share-cancel').click();
	await expect(page.locator('#session-queue')).toBeVisible();
	await menu(page);
	await page.locator('#btn-share').click();
	await page.locator('#share-modal [data-part="status"]').uncheck();
	await page.locator('#share-modal [data-part="name"]').uncheck();
	await page.locator('#display-size').fill('80');
	await expect(page.locator('#display-size-out')).toHaveText('80%');
	await page.locator('#share-apply').click();
	await expect(page.locator('#label-wrap')).toBeHidden();
	await letStorageSettle(page);
	await reopen(page);
	await expect(page.locator('#session-label')).toBeHidden();
	await expect(page.locator('#label-wrap')).toBeHidden();
	await expect(page.locator('#session-queue')).toBeVisible();
	await page.keyboard.press('d');
	await expect(page.locator('#display-size')).toHaveValue('80');
});

test('the share window picks the theme too: shown at once, put back by Cancel, kept by Apply', async ({ page }) => {
	await open(page, '#mins=25');
	const light = () => page.evaluate(() => document.body.classList.contains('light'));
	expect(await light()).toBe(false);
	await page.keyboard.press('d');
	await page.locator('#share-modal input[value="light"]').check();
	expect(await light()).toBe(true); // at once
	await page.keyboard.press('Escape');
	expect(await light()).toBe(false);
	await page.keyboard.press('d');
	await page.locator('#share-modal input[value="light"]').check();
	await page.locator('#share-apply').click();
	await expect(page.locator('#share-modal')).not.toHaveClass(/open/);
	await letStorageSettle(page);
	await reopen(page);
	expect(await light()).toBe(true);
});

test('Escape always undoes the preview, wherever the focus is in the window', async ({ page }) => {
	await open(page, '#mins=25');
	await page.keyboard.press('d');
	await page.locator('#share-modal input[value="light"]').check();
	await page.locator('#share-modal .modal-title').click(); // focus leaves the window's fields
	await page.keyboard.press('Escape');
	await expect(page.locator('#share-modal')).not.toHaveClass(/open/);
	expect(await page.evaluate(() => document.body.classList.contains('light'))).toBe(false);
});

test("Open and Share send the link as picked, and leave the window open for Apply or Cancel", async ({ page, context }) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	await open(page, '#mins=25&label=Talk');
	await page.keyboard.press('d');
	await page.locator('#display-size').fill('150');
	await page.locator('#share-modal [data-part="top"]').uncheck();
	await page.locator('#share-overlay').check();
	await page.locator('#share-send').click();
	const url = await page.evaluate(() => navigator.clipboard.readText());
	const p = new URLSearchParams(new URL(url).hash.slice(1));
	expect([p.get('size'), p.get('hide'), p.get('overlay'), p.get('label')]).toEqual(['150', 'top', '1', 'Talk']);
	await expect(page.locator('#share-modal')).toHaveClass(/open/);
	const [tab] = await Promise.all([context.waitForEvent('page'), page.locator('#share-open').click()]);
	expect(new URLSearchParams(new URL(tab.url()).hash.slice(1)).get('size')).toBe('150');
	await tab.close();
	await expect(page.locator('#share-modal')).toHaveClass(/open/);
	await page.locator('#share-cancel').click(); // the link went out; this screen stays as it was
	await expect(page.locator('#top-bar')).toBeVisible();
});

for (const width of [1280, 390, 320]) {
	test(`the share window's four buttons fit on one line at ${width} px, in order`, async ({ page }) => {
		await page.setViewportSize({ width, height: 800 });
		await open(page, '#mins=25');
		await page.keyboard.press('d');
		const btns = page.locator('#share-modal .modal-actions .modal-btn');
		await expect(btns).toHaveText(['Cancel', 'Open', 'Apply', 'Share']);
		const bad = await btns.evaluateAll((bs) => bs.filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent));
		expect(bad).toEqual([]);
		const ys = await btns.evaluateAll((bs) => bs.map((b) => Math.round(b.getBoundingClientRect().top)));
		expect(new Set(ys).size).toBe(1);
		// And inside the window, the last one too.
		const [last, box] = await Promise.all([btns.last().boundingBox(), page.locator('#share-modal .modal-box').boundingBox()]);
		expect(last!.x + last!.width).toBeLessThanOrEqual(box!.x + box!.width - 8);
	});
}

test('a hidden PAUSED line still shows while the name is being typed', async ({ page }) => {
	await open(page, '#mins=25&hide=status');
	await page.keyboard.press('Delete');
	await expect(page.locator('#label-wrap')).toBeVisible();
	await page.keyboard.type('Panel');
	await page.keyboard.press('Enter');
	await expect(page.locator('#label-wrap')).toBeHidden();
	await expect(page.locator('#session-label')).toHaveText('Panel');
});

test('an overlay has no background, no corner buttons, no menu and no hint; Black hides the time', async ({ page }) => {
	await open(page, '#mins=25&overlay=1');
	for (const el of ['html', 'body']) await expect(page.locator(el)).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
	await expect(page.locator('#btn-menu')).toBeHidden();
	await expect(page.locator('#btn-tick')).toBeHidden();
	await expect(page.locator('#toolbar')).not.toHaveClass(/visible/);
	await expect(page.locator('#label-text')).toHaveText(''); // no "click to start" on a stream
	await page.keyboard.press('Space');
	await expect(digits(page)).toHaveClass(/s-run/);
	await page.keyboard.press('Tab'); // the menu, from the keyboard
	await page.locator('#btn-black').click();
	await expect(digits(page)).toBeHidden();
	await page.keyboard.press('Escape'); // the menu closes first
	await page.keyboard.press('Escape'); // then the cover lifts
	await expect(digits(page)).toBeVisible();
});

test('an overlay doesn\'t show the audience how late the queue runs', async ({ page }) => {
	await open(page, '#mins=5&next=B>5&overlay=1');
	await page.keyboard.press('Space');
	await page.keyboard.press('Space'); // paused two minutes
	await page.clock.fastForward(120_000);
	await page.clock.runFor(1_100);
	await expect(page.locator('#drift')).toHaveText('+2 min late');
	await expect(page.locator('#drift')).toBeHidden();
});

test('share carries the size, the hidden parts and the overlay', async ({ page, context }) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	await open(page, '#mins=25&size=120&hide=top&overlay=1');
	await page.keyboard.press('Tab');
	await shareLink(page);
	const url = await page.evaluate(() => navigator.clipboard.readText());
	const p = new URLSearchParams(new URL(url).hash.slice(1));
	expect([p.get('size'), p.get('hide'), p.get('overlay')]).toEqual(['120', 'top', '1']);
	await open(page, '#mins=25');
	await menu(page);
	await shareLink(page);
	const plain = new URLSearchParams(new URL(await page.evaluate(() => navigator.clipboard.readText())).hash.slice(1));
	expect([plain.has('size'), plain.has('hide'), plain.has('overlay')]).toEqual([false, false, false]);
});

for (const [width, height] of [[1280, 720], [390, 844]] as const) {
	test(`at twice the size the time still fits across a ${width}×${height} screen, hours too`, async ({ page }) => {
		await page.setViewportSize({ width, height });
		await open(page, '#mins=999&size=200&hide=top,status,name,queue');
		await settled(page);
		const box = (await digits(page).boundingBox())!;
		expect(box.x).toBeGreaterThanOrEqual(0);
		expect(box.x + box.width).toBeLessThanOrEqual(width);
		expect(await digits(page).evaluate((d) => d.scrollWidth <= d.clientWidth + 1)).toBe(true);
	});
}
