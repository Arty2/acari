import { test, expect, open, digits, menu, visit, ready, together } from './fixtures';

async function hostWithRemote(page: import('@playwright/test').Page, query = '#mins=20') {
	await open(page, query);
	await menu(page);
	await page.locator('#btn-remote').click();
	return (await page.locator('#remote-code-display').inputValue()).trim();
}

// Same-browser remote control runs over BroadcastChannel and needs no
// network. The cross-device path (PeerJS) is aborted by the fixture, which
// is also the honest test of "works offline in the same browser".
test('a remote pad in another tab starts, pauses and adjusts the host', async ({ page, context }) => {
	await open(page, '#mins=20');
	await menu(page);
	await page.locator('#btn-remote').click();
	const code = (await page.locator('#remote-code-display').inputValue()).trim();
	expect(code).toMatch(/^[A-Z2-9]{6}$/);

	const pad = await context.newPage();
	await visit(pad, '/#remote=' + code);
	await pad.clock.runFor(200); // the pad says hello after 100 ms
	await expect(pad.locator('#remote-status-bar')).toContainText(/connected/i);
	await expect(page.locator('#remote-status')).toContainText(/connected/i);

	await pad.locator('#rc-toggle').click();
	await expect(digits(page)).toHaveClass(/s-run/);
	await pad.locator('[data-rc="adj:10"]').click();
	await page.clock.runFor(100);
	await expect(digits(page)).toHaveText('30:00');
	await expect(pad.locator('#rc-toggle')).toHaveText('Pause'); // the start button became pause
	await pad.locator('#rc-toggle').click();
	await expect(page.locator('#label-text')).toHaveText('PAUSED');
	await page.clock.runFor(600); // the kiosk's next update
	await expect(pad.locator('#rc-toggle')).toHaveText('Start');
});

test('a command delivered twice (WebRTC and BroadcastChannel) runs once', async ({ page, context }) => {
	await open(page, '#mins=20');
	await menu(page);
	await page.locator('#btn-remote').click();
	const code = (await page.locator('#remote-code-display').inputValue()).trim();
	await page.keyboard.press('Space'); // the modal is open; start from the pad instead
	const pad = await context.newPage();
	await visit(pad, '/#remote=' + code);
	await pad.clock.runFor(200); // the pad says hello after 100 ms
	await pad.locator('#rc-toggle').click();
	await expect(digits(page)).toHaveClass(/s-run/);
	await pad.evaluate((code) => {
		const ch = new BroadcastChannel('tick-rc-' + code);
		const msg = { type: 'cmd', cmd: 'adj:10', id: 'same-id' };
		ch.postMessage(msg);
		ch.postMessage(msg);
	}, code);
	await page.clock.runFor(100);
	await expect(digits(page)).toHaveText('30:00');
});

test("the pad's queue field takes typing instead of treating it as shortcuts", async ({ page }) => {
	await visit(page, '/#remote=ABCDEF');
	await page.locator('#rc-queue-input').click();
	await page.keyboard.type('Talk>25, QA>10');
	await page.keyboard.press('Backspace');
	await expect(page.locator('#rc-queue-input')).toHaveValue('Talk>25, QA>1');
});

test('PeerJS ships with the app: it loads from this origin, with nothing fetched from a CDN', async ({ page, offsite }) => {
	await open(page);
	await menu(page);
	await page.locator('#btn-remote').click();
	await expect.poll(() => page.evaluate(() => typeof (window as unknown as { Peer?: unknown }).Peer)).toBe('function');
	expect(offsite.filter((u) => /\.js(\?|$)/.test(u))).toEqual([]);
});

test.describe('on a touch screen', () => {
	test.use({ hasTouch: true });
	test('tapping the pad sends the command', async ({ page, context }) => {
		const code = await hostWithRemote(page);
		const pad = await context.newPage();
		await visit(pad, '/#remote=' + code);
		await pad.clock.runFor(200); // the pad says hello after 100 ms
	await pad.clock.runFor(200); // the pad says hello after 100 ms
		await expect(pad.locator('#remote-status-bar')).toContainText(/connected/i);
		await pad.locator('#rc-toggle').tap();
		await expect(digits(page)).toHaveClass(/s-run/);
	});
});

test('a pad whose code nobody answers says so', async ({ page }) => {
	await open(page, '#remote=ZZZZZ2');
	await page.clock.runFor(8_500);
	await expect(page.locator('#remote-status-bar')).toContainText(/no connection/i);
});

test('reopening the remote while a pad is connected still says connected', async ({ page, context }) => {
	const code = await hostWithRemote(page);
	const pad = await context.newPage();
	await visit(pad, '/#remote=' + code);
	await pad.clock.runFor(200); // the pad says hello after 100 ms
	await expect(page.locator('#remote-status')).toContainText(/connected/i);
	// Connecting closed the window and turned on kiosk mode; leave it to reopen.
	await expect(page.locator('#remote-modal')).not.toHaveClass(/open/);
	await unlock(page); // a remote is connected: the kiosk is locked
	await page.keyboard.press('Escape');
	await menu(page);
	await page.locator('#btn-remote').click();
	await expect(page.locator('#remote-status')).toContainText(/connected/i);
});

test("the broker's WebSocket is blocked like any other off-site request", async ({ page, offsite }) => {
	await hostWithRemote(page);
	await expect.poll(() => offsite.some((u) => u.startsWith('wss://'))).toBe(true);
});

test('a malformed adjustment from a pad is ignored', async ({ page, context }) => {
	const code = await hostWithRemote(page);
	const pad = await context.newPage();
	await visit(pad, '/#remote=' + code);
	await pad.clock.runFor(200); // the pad says hello after 100 ms
	await pad.locator('#rc-toggle').click();
	await expect(digits(page)).toHaveClass(/s-run/);
	await pad.evaluate((code) => new BroadcastChannel('tick-rc-' + code).postMessage({ type: 'cmd', cmd: 'adj:x', id: 'bad' }), code);
	await page.clock.runFor(100);
	await expect(digits(page)).toHaveText('20:00');
});

test('the first remote to connect turns the timer into a kiosk, which stays after it leaves', async ({ page, context }) => {
	const code = await hostWithRemote(page);
	await expect(page.locator('body')).not.toHaveClass(/kiosk/);
	const pad = await context.newPage();
	await visit(pad, '/#remote=' + code);
	await pad.clock.runFor(200);
	await expect(page.locator('body')).toHaveClass(/kiosk/);
	await expect(page.locator('#remote-modal')).not.toHaveClass(/open/);
	await pad.close();
	await page.clock.runFor(10_000);
	await expect(page.locator('body')).toHaveClass(/kiosk/);
});

test('the pad says Connected, shows no state name, and has a purple reset', async ({ page, context }) => {
	const code = await hostWithRemote(page);
	const pad = await context.newPage();
	await visit(pad, '/#remote=' + code);
	await pad.clock.runFor(200);
	await pad.locator('#rc-toggle').click();
	await pad.clock.runFor(600);
	await expect(pad.locator('#remote-status-bar')).toHaveText('Connected');
	// Reset is the queue's purple.
	const [reset, red] = await pad.evaluate(() => [getComputedStyle(document.querySelector('[data-rc="reset"]')!).color, getComputedStyle(document.body).getPropertyValue('--c-next')]);
	expect(reset).toBe(await pad.evaluate((c) => { const d = document.createElement('div'); d.style.color = c; document.body.append(d); const v = getComputedStyle(d).color; d.remove(); return v; }, red.trim()));
	await expect(pad.locator('#remote-label-display')).toHaveText('');
});

test('an operator message typed on the pad shows on the kiosk, not the pad', async ({ page, context }) => {
	const code = await hostWithRemote(page);
	const pad = await context.newPage();
	await visit(pad, '/#remote=' + code);
	await pad.clock.runFor(200);
	await pad.locator('#rc-msg-input').fill('Two minutes');
	await pad.locator('#rc-msg-input').press('Enter');
	await expect(page.locator('#op-msg')).toBeVisible();
	await expect(page.locator('#op-msg')).toHaveText('Two minutes');
	await expect(pad.locator('#op-msg')).toBeHidden();
	await expect(page.locator('#op-msg-input')).toHaveCount(0); // no longer on the timer
	await expect(pad.locator('#rc-msg-send')).toHaveText('Hide'); // what the box holds is up
	await pad.locator('#rc-msg-send').click();
	await expect(page.locator('#op-msg')).toBeHidden();
	await expect(pad.locator('#rc-msg-input')).toHaveValue('Two minutes'); // kept, to send again
	await expect(pad.locator('#rc-msg-send')).toHaveText('Send');
});

test('a lost kiosk is reported, and a kiosk added from the pad takes over and carries on the timer', async ({ page, context }) => {
	const code = await hostWithRemote(page, '#mins=20&label=Keynote&next=QA>10');
	const pad = await context.newPage();
	await visit(pad, '/#remote=' + code);
	await pad.clock.runFor(200);
	await pad.locator('#rc-toggle').click();
	await pad.clock.runFor(3_000); // 19:57 left, and the pad has heard so
	await page.close();
	await pad.clock.runFor(7_000); // three heartbeats missed
	await expect(pad.locator('#remote-status-bar')).toHaveText('\u26A0\uFE0F Disconnected');

	await pad.locator('#rc-new-kiosk').click();
	await expect(pad.locator('#rc-kiosk-modal')).toHaveClass(/open/);
	const link = (await pad.locator('#rc-kiosk-url').textContent())!;
	expect(new URLSearchParams(new URL(link).hash.slice(1)).get('kiosk')).toBe(code);

	const kiosk = await context.newPage();
	await visit(kiosk, link);
	await kiosk.clock.runFor(1_500); // nobody holds the code: it takes it, and the pad hands over
	await expect(pad.locator('#remote-status-bar')).toContainText(/connected/i);
	await expect(kiosk.locator('body')).toHaveClass(/kiosk/);
	await expect(kiosk.locator('#session-label')).toHaveText('Keynote');
	await expect(kiosk.locator('#timer-display')).toHaveClass(/s-run/);
	// 20:00 started, 3 s before the old kiosk went, 7 s more until the new one.
	await expect(kiosk.locator('#timer-display')).toHaveText(/^19:5\d$/);
	await expect(kiosk.locator('.sq-queued')).toHaveText(['QA 10:00']);
});

for (const width of [320, 390]) {
	test.describe(`the pad on a ${width}px phone`, () => {
		test.use({ viewport: { width, height: 844 } });
		test('has buttons twice the old size, each label on one line and inside its button', async ({ page }) => {
			await visit(page, '/#remote=ABCDEF');
			const size = await page.locator('.rc-btn').first().evaluate((b) => parseFloat(getComputedStyle(b).fontSize));
			expect(size).toBeGreaterThanOrEqual(22); // was 12px at this width
			await page.locator('#rc-new-kiosk').click(); // its window's buttons too
			const bad = await page.locator('#remote-pad .rc-btn, #remote-pad .modal-btn').evaluateAll((bs) =>
				bs.filter((b) => {
					// Lines of text only: a drawn icon is a box of its own, not a line.
					const tops: number[] = [];
					const walk = document.createTreeWalker(b, NodeFilter.SHOW_TEXT);
					for (let n = walk.nextNode(); n; n = walk.nextNode()) {
						if (!n.textContent!.trim()) continue;
						const r = document.createRange();
						r.selectNodeContents(n);
						for (const x of r.getClientRects()) tops.push(Math.round(x.bottom));
					}
					const lines = new Set(tops).size;
					return lines > 1 || b.scrollWidth > b.clientWidth + 1;
				}).map((b) => b.textContent)
			);
			expect(bad).toEqual([]);
		});
	});
}

test('the pad lays out reset then start, and Send on the message box\'s line, in Set\'s column', async ({ page }) => {
	await visit(page, '/#remote=ABCDEF');
	const grid = await page.locator('.rc-grid > .rc-btn').evaluateAll((bs) => bs.slice(0, 3).map((b) => [b.textContent, Math.round(b.getBoundingClientRect().top), Math.round(b.getBoundingClientRect().left)]));
	expect(grid.map((g) => g[0])).toEqual(['Reset', 'Timer', 'Start']); // timer (or clock) between them
	expect(grid[0][1]).toBe(grid[2][1]); // same row
	expect(grid[0][2]).toBeLessThan(grid[1][2] as number); // reset on the left
	expect(grid[1][2]).toBeLessThan(grid[2][2] as number);
	const box = (id: string) => page.locator(id).boundingBox();
	const [input, send, queue] = [await box('#rc-msg-input'), await box('#rc-msg-send'), await box('#rc-queue-open')];
	expect(Math.abs(send!.y + send!.height / 2 - (input!.y + input!.height / 2))).toBeLessThan(4);
	expect(send!.x).toBeGreaterThan(input!.x);
	expect(Math.abs(send!.x - queue!.x)).toBeLessThan(1); // the last column
	await expect(page.locator('#rc-msg-clear')).toHaveCount(0); // Send turns into Hide instead
	await expect(page.locator('#rc-watch .ico')).toHaveCount(0); // Clock is a word, no icon
	await expect(page.locator('#rc-msg-input')).toHaveAttribute('placeholder', 'Message\u2026');
});

test('the pad shows the queue with each session’s length and name', async ({ page, context }) => {
	const code = await hostWithRemote(page, '#mins=20&next=Break>5|QA>10|15');
	const pad = await context.newPage();
	await visit(pad, '/#remote=' + code);
	await pad.clock.runFor(200);
	await expect(pad.locator('#rc-queue-display .rc-q-head')).toHaveText('Next');
	await expect(pad.locator('#rc-queue-display .rc-q-row')).toHaveText(['Break 05:00', 'QA 10:00', '15:00']);
	// Next and Prev use the same solid triangles as the list, pointing each way.
	await expect(pad.locator('#rc-next')).toHaveText('Next');
	await expect(pad.locator('#rc-prev')).toHaveText('Prev');
});

test('the pad reads top to bottom: status and kiosk icon, time, queue, controls, queue box with set and queue, prev and next, theme, black and bell', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 }); // a phone: one column
	await visit(page, '/#remote=ABCDEF');
	const top = async (sel: string) => (await page.locator(sel).first().boundingBox())!;
	const order = ['#remote-status-bar', '#remote-state-display', '#remote-label-display', '#rc-queue-display', '#rc-toggle', '[data-rc="adj:10"]', '#rc-queue-input', '#rc-queue-send', '[data-rc="bell"]', '#rc-msg-input', '#rc-msg-send'];
	const ys = [];
	for (const sel of order) ys.push((await top(sel)).y);
	expect(ys).toEqual([...ys].sort((a, b) => a - b));
	const [status, icon] = [await top('#remote-status-bar'), await top('#rc-new-kiosk')];
	expect(Math.abs(status.y + status.height / 2 - (icon.y + icon.height / 2))).toBeLessThan(4); // same line
	expect(icon.width).toBeLessThan(60); // a small icon, not a big button
	const code = await top('#rc-code-input');
	expect(Math.abs(code.height - icon.height)).toBeLessThan(0.5); // the code box and the kiosk button match
	expect(Math.abs(code.y - icon.y)).toBeLessThan(0.5);
	const [input, set, prev, next, bell, reset] = [await top('#rc-queue-input'), await top('#rc-queue-send'), await top('#rc-prev'), await top('#rc-next'), await top('[data-rc="bell"]'), await top('[data-rc="reset"]')];
	// A phone this narrow: the queue box has its row, Set and Queue the next.
	const plus10 = await top('[data-rc="adj:10"]');
	const queue = await top('#rc-queue-open');
	expect(set.y).toBeGreaterThan(input.y + input.height - 1);
	expect(Math.abs(queue.y - set.y)).toBeLessThan(1);
	expect(set.x).toBeLessThan(queue.x); // Set, then Queue
	expect(Math.abs(queue.x + queue.width - (plus10.x + plus10.width))).toBeLessThan(1);
	expect(Math.abs(input.x - (await top('[data-rc="adj:-1"]')).x)).toBeLessThan(1);
	expect(prev.y).toBe(next.y);
	expect(prev.x).toBeLessThan(next.x); // prev on the left, next on the right
	expect(prev.y).toBeGreaterThan(set.y);
	const [black, theme] = [await top('#rc-black'), await top('#rc-theme')];
	expect(black.y).toBe(bell.y); // Theme, Black and Bell share the row below Prev | Next
	expect(theme.y).toBe(bell.y);
	expect(theme.x).toBeLessThan(black.x); // Theme on the left of Black
	expect(black.x).toBeLessThan(bell.x);
	expect(Math.abs(black.width - bell.width)).toBeLessThan(1);
	expect(bell.y).toBeGreaterThan(next.y);
	expect(reset.x).toBeLessThan((await top('#rc-toggle')).x);
});

test('the queue box holds the current queue, so an edit and Set changes it, and empty clears it', async ({ page, context }) => {
	const code = await hostWithRemote(page, '#mins=20&next=Break>5|QA>10|15');
	const pad = await context.newPage();
	await visit(pad, '/#remote=' + code);
	await pad.clock.runFor(200);
	const box = pad.locator('#rc-queue-input');
	await expect(box).toHaveValue('Break>5|QA>10|15'); // written with pipes
	await box.fill('Break>5|Q&A, panel>20');
	await pad.clock.runFor(2_500); // a heartbeat arrives while editing: the edit survives
	await expect(box).toHaveValue('Break>5|Q&A, panel>20');
	await pad.locator('#rc-queue-send').click();
	await expect(page.locator('.sq-queued')).toHaveText(['Break 05:00', 'Q&A, panel 20:00']);
	await box.fill('');
	await box.press('Enter');
	await expect(page.locator('.sq-queued')).toHaveCount(0);
});

test('Prev steps back to the session before, and Next steps forward again', async ({ page, context }) => {
	const code = await hostWithRemote(page, '#mins=20&label=Talk&next=Break>5|QA>10');
	const pad = await context.newPage();
	await visit(pad, '/#remote=' + code);
	await pad.clock.runFor(200);
	await expect(pad.locator('#rc-prev')).toBeDisabled(); // nothing has run before
	await pad.locator('#rc-next').click();
	await expect(page.locator('#session-label')).toHaveText('Break');
	await page.clock.runFor(600);
	await expect(pad.locator('#rc-prev')).toBeEnabled();
	await pad.locator('#rc-prev').click();
	await expect(page.locator('#session-label')).toHaveText('Talk');
	await expect(digits(page)).toHaveText('20:00');
	await expect(digits(page)).toHaveClass(/s-next/); // loaded, waiting to start
	await expect(page.locator('.sq-queued')).toHaveText(['Break 05:00', 'QA 10:00']);
	await page.clock.runFor(600);
	await expect(pad.locator('#rc-prev')).toBeDisabled();
	await pad.locator('#rc-next').click();
	await expect(page.locator('#session-label')).toHaveText('Break');
});

test('the queue box shows the queue itself; its hint appears only when there is no queue', async ({ page, context }) => {
	await page.addInitScript(() => localStorage.setItem('tick_prefs', JSON.stringify({ nextQueue: [] })));
	const code = await hostWithRemote(page, '#mins=20');
	const pad = await context.newPage();
	await visit(pad, '/#remote=' + code);
	await pad.clock.runFor(200);
	const box = pad.locator('#rc-queue-input');
	await expect(box).toHaveValue('');
	await expect(box).toHaveAttribute('placeholder', /^\u2026 Talk>25\|QA>\[14:30\]/);
	await box.fill('Talk>25');
	await box.press('Enter');
	await page.clock.runFor(600);
	await expect(box).toHaveValue('Talk>25');
	await expect(pad.locator('#rc-next')).toBeEnabled();
});

test.describe('the pad on a 390×844 phone', () => {
	test.use({ viewport: { width: 390, height: 844 } });
	test('has a status bar on the top edge and a larger time, and fits without scrolling', async ({ page }) => {
		await visit(page, '/#remote=ABCDEF');
		const bar = (await page.locator('#rc-top').boundingBox())!;
		expect(bar.y).toBe(0);
		expect(bar.width).toBe(390); // edge to edge
		const [status, icon] = [(await page.locator('#remote-status-bar').boundingBox())!, (await page.locator('#rc-new-kiosk').boundingBox())!];
		expect(status.x).toBeLessThan(40); // status on the left
		expect(icon.x + icon.width).toBeGreaterThan(350); // kiosk button on the right
		const size = await page.locator('#remote-state-display').evaluate((d) => parseFloat(getComputedStyle(d).fontSize));
		expect(size).toBeGreaterThan(70); // the largest thing in the 4:3 preview
		await expect(page.locator('#remote-state-display')).toHaveCSS('font-weight', '400'); // regular, as on the kiosk
		const [scroll, client] = await page.locator('#remote-pad').evaluate((p) => [p.scrollHeight, p.clientHeight]);
		expect(scroll).toBeLessThanOrEqual(client);
	});
});

test('a pad opened without a code asks for one, and a code typed in its bar connects it', async ({ page, context }) => {
	const code = await hostWithRemote(page);
	const pad = await context.newPage();
	await visit(pad, '/#remote=');
	await expect(pad.locator('#remote-status-bar')).toHaveText(/enter a code/i);
	await expect(pad.locator('#rc-code-input')).toBeFocused();
	await expect(pad.locator('#rc-new-kiosk')).toBeDisabled();
	await pad.keyboard.type(code.toLowerCase()); // typed in any case
	await expect(pad.locator('#rc-code-input')).toHaveValue(code);
	await pad.keyboard.press('Enter'); // the new link loads the page again
	await expect(pad).toHaveURL(new RegExp('#remote=' + code + '$'));
	await ready(pad);
	await expect(pad).toHaveURL(new RegExp('#remote=' + code + '$'));
	await pad.clock.runFor(200);
	await expect(pad.locator('#remote-status-bar')).toContainText(/connected/i);
	await expect(pad.locator('#rc-code-input')).toHaveValue(code); // the bar shows the code in use
});

test('a code that cannot be one is refused in the bar', async ({ page }) => {
	await visit(page, '/#remote=ABCDEF');
	const box = page.locator('#rc-code-input');
	await box.fill('');
	await box.pressSequentially('OOO111'); // O and 1 are never used in codes
	await box.press('Enter');
	await expect(box).toHaveClass(/bad/);
	await expect(page).toHaveURL(/#remote=ABCDEF$/);
});

test("another timer's remote window can turn that device into this timer's remote", async ({ page, context }) => {
	const code = await hostWithRemote(page);
	const other = await context.newPage();
	await open(other);
	await menu(other);
	await other.locator('#btn-remote').click();
	// The window opens on sharing; joining is one step away, and shows no code of its own.
	await expect(other.locator('#remote-join-view')).toBeHidden();
	await other.locator('#remote-to-join').click();
	await expect(other.locator('#remote-code-display')).toBeHidden();
	await expect(other.locator('#remote-qr')).toBeHidden();
	await expect(other.locator('#remote-join-code')).toBeFocused();
	await other.locator('#remote-join-code').fill('nope');
	await other.locator('#remote-join').click();
	await expect(other).toHaveURL(/\/$/); // a typo stays put
	await other.locator('#remote-join-code').fill(code.toLowerCase());
	await other.locator('#remote-join-code').press('Enter');
	await expect(other).toHaveURL(new RegExp('#remote=' + code + '$'));
	await ready(other);
	await expect(other).toHaveURL(new RegExp('#remote=' + code + '$'));
	await other.clock.runFor(200);
	await expect(other.locator('#remote-status-bar')).toContainText(/connected/i);
	await expect(page.locator('body')).toHaveClass(/kiosk/); // and the timer became the kiosk
});

test('the pad status stays on one line at 320 px, even when the kiosk is lost', async ({ page, context }) => {
	await page.setViewportSize({ width: 1280, height: 720 });
	const code = await hostWithRemote(page);
	const pad = await context.newPage();
	await pad.setViewportSize({ width: 320, height: 568 });
	await visit(pad, '/#remote=' + code);
	await pad.clock.runFor(200);
	const lines = () => pad.locator('#remote-status-bar').evaluate((el) => {
		const r = document.createRange(); r.selectNodeContents(el);
		return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size;
	});
	expect(await lines()).toBe(1);
	await page.close();
	await pad.clock.runFor(7_000);
	await expect(pad.locator('#remote-status-bar')).toHaveText('\u26A0\uFE0F Disconnected');
	expect(await lines()).toBe(1);
	const clipped = await pad.locator('#remote-status-bar').evaluate((el) => el.scrollWidth > el.clientWidth);
	expect(clipped).toBe(false); // short enough to need no ellipsis
});

test('a timer run from a remote drops the "click to start" hint', async ({ page, context }) => {
	const code = await hostWithRemote(page);
	await expect(page.locator('#label-text')).toHaveText(/to start/i);
	const pad = await context.newPage();
	await visit(pad, '/#remote=' + code);
	await pad.clock.runFor(200);
	await expect(page.locator('body')).toHaveClass(/kiosk/);
	await expect(page.locator('#label-text')).toHaveText('');
	await page.keyboard.press('End'); // a reset brings the idle state back
	await page.clock.runFor(1_000);
	await expect(page.locator('#label-text')).toHaveText('');
});

test('leaving for the join view stops offering this timer’s code, unless a remote is connected', async ({ page, context }) => {
	const code = await hostWithRemote(page);
	await page.locator('#remote-to-join').click();
	const pad = await context.newPage();
	await visit(pad, '/#remote=' + code);
	await pad.clock.runFor(9_000);
	await expect(pad.locator('#remote-status-bar')).toHaveText('\u26A0\uFE0F No connection'); // nobody answers that code now
	await page.locator('#remote-to-share').click(); // back: a fresh code is offered again
	await expect(page.locator('#remote-code-display')).toBeVisible();
	await expect(page.locator('#remote-code-display')).not.toHaveValue(code);
});

// ── When the kiosk is lost, the pad keeps the timer ─────────────────────────
// A stand-in kiosk: a page on the same origin that speaks the kiosk's side of
// the BroadcastChannel, so a test can stop it, bring it back, and read what
// the pad sends it.
type Page = import('@playwright/test').Page;
const kioskState = (o: Record<string, unknown> = {}) => ({
	type: 'state', uiState: 'run', remaining: 600, totalSecs: 600, customLabel: 'Talk', running: true,
	nextQueue: [{ label: 'QA', mins: 5 }], untilTarget: null, untilLabel: '', fresh: false, prevCount: 0, warn1: 120, warn2: 60,
	started: true, full: false, remotes: 1, kiosks: 1, ...o
});
async function fakeKiosk(context: import('@playwright/test').BrowserContext, code: string) {
	const k = await context.newPage();
	await k.goto('/icons/icon.svg');
	await k.evaluate((code) => {
		const w = window as unknown as { ch: BroadcastChannel; got: { type: string }[] };
		w.ch = new BroadcastChannel('tick-rc-' + code);
		w.got = [];
		w.ch.onmessage = (e) => w.got.push(e.data);
	}, code);
	return {
		send: (msg: object) => k.evaluate((m) => (window as unknown as { ch: BroadcastChannel }).ch.postMessage(m), msg),
		got: () => k.evaluate(() => (window as unknown as { got: { type: string; snap?: { remaining: number } }[] }).got),
		clear: () => k.evaluate(() => ((window as unknown as { got: unknown[] }).got = []))
	};
}
async function padWithFakeKiosk(page: Page, context: import('@playwright/test').BrowserContext) {
	await open(page, '#remote=ABCDEF');
	const kiosk = await fakeKiosk(context, 'ABCDEF');
	await page.clock.runFor(200); // the pad says hello
	await kiosk.send(kioskState());
	await page.clock.runFor(1_000);
	await expect(page.locator('#remote-state-display')).toHaveText('09:59');
	return kiosk;
}

test('with the kiosk lost, the pad keeps counting, and its buttons work on its own copy', async ({ page, context }) => {
	const kiosk = await padWithFakeKiosk(page, context);
	await page.clock.runFor(7_000); // nothing from the kiosk: lost
	await expect(page.locator('#remote-status-bar')).toHaveText('⚠️ Disconnected');
	await expect(page.locator('#remote-state-display')).toHaveText('09:52'); // still counting
	await expect(page.locator('#rc-preview')).toHaveCSS('border-top-style', 'dashed'); // the pad's own copy
	await expect(page.locator('#remote-state-display')).toHaveCSS('text-decoration-line', 'none');
	await kiosk.clear();
	await page.locator('#rc-toggle').click(); // pause, here
	await expect(page.locator('#rc-toggle')).toHaveText('Start');
	await page.clock.runFor(3_000);
	await expect(page.locator('#remote-state-display')).toHaveText('09:52');
	await page.locator('#rc-toggle').click(); // and on again
	await page.locator('[data-rc="adj:10"]').click();
	await expect(page.locator('#remote-state-display')).toHaveText('19:52');
	expect((await kiosk.got()).filter((m) => m.type === 'cmd')).toEqual([]); // nothing sent to a kiosk that isn't there
	await expect(page.locator('#rc-prev')).toBeDisabled();
});

test('with the kiosk lost, time running out hands over to the next session on the pad', async ({ page, context }) => {
	const kiosk = await padWithFakeKiosk(page, context);
	await kiosk.send(kioskState({ remaining: 3 }));
	await page.clock.runFor(8_000); // lost, and past zero
	await expect(page.locator('#remote-label-display')).toHaveText('QA');
	await expect(page.locator('#remote-state-display')).toHaveText(/^0[45]:\d\d$/);
	await expect(page.locator('#rc-queue-display .rc-q-row')).toHaveCount(0);
});

test('with the kiosk lost, the next session warns at its own points on the pad, and the kiosk gets them back', async ({ page, context }) => {
	const kiosk = await padWithFakeKiosk(page, context);
	await kiosk.send(kioskState({ remaining: 3, nextQueue: [{ label: 'QA', mins: 5, warn: [240, null] }], warnBase: [null, 60], sessionWarn: null }));
	await page.clock.runFor(8_000); // lost, and past zero: QA, 5:00, warns at 4:00
	await expect(page.locator('#remote-label-display')).toHaveText('QA');
	await expect(page.locator('#remote-state-display')).toHaveAttribute('style', /--c-run/);
	await page.clock.runFor(62_000); // under 4:00 left
	await expect(page.locator('#remote-state-display')).toHaveAttribute('style', /--c-warn/);
	await kiosk.clear();
	await kiosk.send(kioskState({ remaining: 300, warnBase: [null, 60] })); // back
	await page.clock.runFor(500);
	const sync = (await kiosk.got()).find((m) => m.type === 'sync') as { snap: { sessionWarn: unknown } } | undefined;
	expect(sync?.snap.sessionWarn).toEqual([240, null]);
});

test('the pad shows the kiosk\'s lateness, whatever the difference between their clocks', async ({ page, context }) => {
	const kiosk = await padWithFakeKiosk(page, context);
	// A plan an hour off by the pad's clock: the kiosk's clock is that far out.
	const planEnd = await page.evaluate(() => Date.now() + 3_600_000);
	await kiosk.send(kioskState({ warnBase: [null, 60], planEnd, drift: 200 }));
	await page.clock.runFor(500);
	await expect(page.locator('#rc-drift')).toHaveText('+3 min late');
});

test('when the lost kiosk answers again, the pad sends its timer over, and it wins', async ({ page, context }) => {
	const kiosk = await padWithFakeKiosk(page, context);
	await page.clock.runFor(7_000);
	await page.locator('[data-rc="adj:10"]').click(); // 19:52 on the pad
	await kiosk.clear();
	await kiosk.send(kioskState({ remaining: 300 })); // the kiosk is back with its own idea: 05:00
	await page.clock.runFor(300);
	const sync = (await kiosk.got()).find((m) => m.type === 'sync');
	expect(sync, 'the pad sends its timer').toBeTruthy();
	expect(sync!.snap!.remaining).toBe(1192); // 19:52
	await expect(page.locator('#remote-state-display')).toHaveText('19:52'); // not 05:00
	await expect(page.locator('#remote-status-bar')).toHaveText('Connected');
});

test('when the pad itself was offline, the kiosk’s timer wins instead', async ({ page, context }) => {
	const kiosk = await padWithFakeKiosk(page, context);
	await context.setOffline(true);
	await page.clock.runFor(7_000);
	await expect(page.locator('#remote-status-bar')).toHaveText('⚠️ Offline');
	await page.locator('[data-rc="adj:10"]').click(); // a change made while offline...
	await context.setOffline(false);
	await kiosk.clear();
	await kiosk.send(kioskState({ remaining: 300 }));
	await page.clock.runFor(300);
	expect((await kiosk.got()).filter((m) => m.type === 'sync')).toEqual([]); // ...is not pushed
	await expect(page.locator('#remote-state-display')).toHaveText('05:00'); // the kiosk's timer
	await expect(page.locator('#remote-status-bar')).toHaveText('Connected');
});

test('a kiosk adopts the timer a pad syncs to it', async ({ page, context }) => {
	const code = await hostWithRemote(page, '#mins=20');
	const pad = await context.newPage();
	await pad.goto('/icons/icon.svg');
	await pad.evaluate((code) => new BroadcastChannel('tick-rc-' + code).postMessage({
		type: 'sync', snap: { remaining: 123, running: false, totalSecs: 600, customLabel: 'Panel', nextQueue: [{ label: 'QA', mins: 5 }] }
	}), code);
	await page.clock.runFor(100);
	await expect(digits(page)).toHaveText('02:03');
	await expect(page.locator('#session-label')).toHaveText('Panel');
	await expect(page.locator('#label-text')).toHaveText('PAUSED');
	await expect(page.locator('.sq-queued')).toHaveText(['QA 05:00']);
});

test('Black covers the kiosk in the theme colour; the timer runs on under it, and Black or Esc lifts it', async ({ page, context }) => {
	const code = await hostWithRemote(page, '#mins=20');
	const pad = await context.newPage();
	await visit(pad, '/#remote=' + code);
	await pad.clock.runFor(200);
	await pad.locator('#rc-toggle').click();
	await pad.locator('#rc-black').click();
	const cover = page.locator('#blackout');
	await expect(cover).toBeVisible();
	const [bg, body] = await page.evaluate(() => [getComputedStyle(document.getElementById('blackout')!).backgroundColor, getComputedStyle(document.body).backgroundColor]);
	expect(bg).toBe(body); // black in the dark theme, white in the light one
	const box = (await cover.boundingBox())!;
	expect([box.x, box.y, box.width, box.height]).toEqual([0, 0, 1280, 720]); // the whole screen
	const top = await page.evaluate(() => document.elementFromPoint(640, 360)!.id);
	expect(top).toBe('blackout'); // over the time, and everything else
	await page.clock.runFor(600);
	await expect(pad.locator('#rc-black')).toHaveClass(/\bon\b/); // lit on the pad
	await pad.locator('[data-rc="adj:10"]').click(); // a change made under the cover...
	await page.clock.runFor(1_000);
	await expect(cover).toBeVisible();
	await pad.locator('#rc-black').click(); // ...shows when it lifts
	await expect(cover).toBeHidden();
	await expect(digits(page)).toHaveText(/^29:5\d$/);
	await pad.locator('#rc-black').click();
	await expect(cover).toBeVisible();
	await unlock(page); // a remote is connected: the kiosk is locked
	await page.keyboard.press('Escape'); // on the kiosk itself
	await expect(cover).toBeHidden();
	await expect(page.locator('body')).toHaveClass(/kiosk/); // Esc lifted the cover only
});

test('in the light theme Black is a white-out', async ({ page, context }) => {
	const code = await hostWithRemote(page, '#mins=20&theme=light');
	const pad = await context.newPage();
	await visit(pad, '/#remote=' + code);
	await pad.clock.runFor(200);
	await pad.locator('#rc-black').click();
	const bg = await page.locator('#blackout').evaluate((el) => getComputedStyle(el).backgroundColor);
	const [r, g, b] = bg.match(/\d+/g)!.map(Number);
	expect(Math.min(r, g, b)).toBeGreaterThan(200); // light
});

test('the cover lifts with a double click on the kiosk; single clicks reach nothing under it', async ({ page, context }) => {
	const code = await hostWithRemote(page, '#mins=20');
	const pad = await context.newPage();
	await visit(pad, '/#remote=' + code);
	await pad.clock.runFor(200);
	await pad.locator('#rc-black').click();
	await expect(page.locator('#blackout')).toBeVisible();
	await unlock(page); // a remote is connected: the kiosk is locked
	await page.mouse.click(640, 360); // a single click: no start, no pause
	await page.clock.runFor(500);
	await expect(page.locator('#blackout')).toBeVisible();
	await expect(digits(page)).not.toHaveClass(/s-run/);
	await page.mouse.dblclick(640, 360);
	await expect(page.locator('#blackout')).toBeHidden();
	await expect(page.locator('body')).toHaveClass(/kiosk/); // only the cover lifted
	await page.clock.runFor(2_500); // the next heartbeat tells the pad
	await expect(pad.locator('#rc-black')).not.toHaveClass(/\bon\b/);
});

test.describe('on a touch screen', () => {
	test.use({ hasTouch: true });
	test('the cover lifts with a double tap on the kiosk; a single tap reaches nothing under it', async ({ page, context }) => {
		const code = await hostWithRemote(page, '#mins=20');
		const pad = await context.newPage();
		await visit(pad, '/#remote=' + code);
		await pad.clock.runFor(200);
		await pad.locator('#rc-black').click();
		await expect(page.locator('#blackout')).toBeVisible();
		await unlock(page); // a remote is connected: the kiosk is locked
		await page.touchscreen.tap(640, 360);
		await page.clock.runFor(500);
		await expect(page.locator('#blackout')).toBeVisible();
		await expect(digits(page)).not.toHaveClass(/s-run/);
		await page.touchscreen.tap(640, 360);
		await page.clock.runFor(100);
		await page.touchscreen.tap(640, 360);
		await expect(page.locator('#blackout')).toBeHidden();
		await expect(page.locator('body')).toHaveClass(/kiosk/);
	});
});

test('reset, start and pause icons are as tall as a capital in their labels, on the same baseline', async ({ page, context }) => {
	const code = await hostWithRemote(page, '#mins=20');
	const pad = await context.newPage();
	await pad.setViewportSize({ width: 480, height: 900 }); // narrower phones show the words alone
	await visit(pad, '/#remote=' + code);
	await pad.clock.runFor(200);
	const measure = (sel: string) => pad.locator(sel).evaluate((btn) => {
		const ico = btn.querySelector('.ico')!.getBoundingClientRect();
		// A capital's height and baseline in this button's font, measured, not assumed.
		const probe = document.createElement('span');
		probe.style.cssText = 'display:inline-block;width:0;height:1cap;vertical-align:baseline';
		btn.append(probe);
		const cap = probe.getBoundingClientRect();
		probe.remove();
		return { h: ico.height, bottom: ico.bottom, capH: cap.height, capBottom: cap.bottom };
	});
	const reset = await measure('[data-rc="reset"]');
	const start = await measure('#rc-toggle');
	await pad.locator('#rc-toggle').click();
	await pad.clock.runFor(600);
	await expect(pad.locator('#rc-toggle')).toHaveText('Pause');
	const pause = await measure('#rc-toggle');
	for (const m of [reset, start, pause]) {
		expect(Math.abs(m.h - m.capH)).toBeLessThan(0.5);
		expect(Math.abs(m.bottom - m.capBottom)).toBeLessThan(0.5);
	}
	expect(reset.capH).toBeGreaterThan(14); // a real size, not zero
});

test("the pad shows the kiosk's elapsed time on the left and the clock on the right, under its status bar", async ({ page, context }) => {
	const code = await hostWithRemote(page, '#mins=20');
	const pad = await context.newPage();
	await pad.setViewportSize({ width: 390, height: 844 });
	await visit(pad, '/#remote=' + code);
	await pad.clock.runFor(200);
	await pad.locator('#rc-toggle').click();
	await together(pad, 12_000);
	const [elapsed, clock, bar] = [pad.locator('#remote-pad #session-timer'), pad.locator('#remote-pad #wall-clock'), pad.locator('#rc-top')];
	await expect(elapsed).toHaveText(await page.locator('#session-timer').textContent() as string); // the kiosk's, same figure
	await expect(elapsed).toHaveText(/^00:1[12]$/);
	await expect(clock).toHaveText(/^\d\d:\d\d:\d\d$/);
	const [e, c, b] = [(await elapsed.boundingBox())!, (await clock.boundingBox())!, (await bar.boundingBox())!];
	expect(e.y).toBeGreaterThan(b.y + b.height - 1); // under the status bar
	expect(e.x).toBeLessThan(40); // left
	expect(c.x + c.width).toBeGreaterThan(350); // right
	expect(Math.abs(e.y - c.y)).toBeLessThan(2); // one line
	await expect(pad.locator('#remote-pad #app-version')).toBeHidden();
	const [scroll, client] = await pad.locator('#remote-pad').evaluate((p) => [p.scrollHeight, p.clientHeight]);
	expect(scroll).toBeLessThanOrEqual(client); // still fits a 390×844 phone
});

test('the bell is drawn in CSS like the other icons, a little taller than a capital (as an O is), on the baseline', async ({ page }) => {
	await visit(page, '/#remote=ABCDEF');
	const bell = page.locator('[data-rc="bell"]');
	await expect(bell).toHaveText('Bell'); // no emoji left in the label
	const m = await bell.evaluate((btn) => {
		const ico = btn.querySelector('.ico-bell')!;
		const r = ico.getBoundingClientRect();
		const probe = document.createElement('span');
		probe.style.cssText = 'display:inline-block;width:0;height:1cap;vertical-align:baseline';
		btn.append(probe);
		const cap = probe.getBoundingClientRect();
		probe.remove();
		return { h: r.height, bottom: r.bottom, capH: cap.height, capBottom: cap.bottom, mask: getComputedStyle(ico).maskImage };
	});
	expect(m.mask).toContain('data:image/svg+xml');
	expect(m.mask).not.toContain('a2.3'); // no clapper hanging below
	// A quarter taller than a capital (an O overshoots an H; a narrow dome
	// needs more), and only upward.
	expect(Math.abs(m.h - m.capH * 1.25)).toBeLessThan(0.5);
	expect(Math.abs(m.bottom - m.capBottom)).toBeLessThan(0.5); // on the baseline
});

test("the session's name sits right under the time, on the pad and on the kiosk", async ({ page, context }) => {
	const code = await hostWithRemote(page, '#mins=20&label=Keynote');
	const pad = await context.newPage();
	await pad.setViewportSize({ width: 390, height: 844 });
	await visit(pad, '/#remote=' + code);
	await pad.clock.runFor(200);
	const under = async (p: typeof page, time: string, name: string) => {
		const [t, n] = [(await p.locator(time).boundingBox())!, (await p.locator(name).boundingBox())!];
		expect(n.y).toBeGreaterThanOrEqual(t.y + t.height - 1); // below the time
		expect(n.y - (t.y + t.height)).toBeLessThan(40); // and close under it
	};
	await expect(pad.locator('#remote-label-display')).toHaveText('Keynote');
	await under(pad, '#remote-state-display', '#remote-label-display');
	await expect(page.locator('#session-label')).toHaveText('Keynote');
	await under(page, '#timer-display', '#session-label');
});

test('with the kiosk lost, Next on the pad loads a >HH:MM session as a countdown to that time', async ({ page, context }) => {
	const kiosk = await padWithFakeKiosk(page, context); // 10:12:01 by the pad's clock
	await kiosk.send(kioskState({ nextQueue: [{ label: 'Panel', at: '10:30' }] }));
	await page.clock.runFor(7_000); // lost
	await page.locator('#rc-next').click();
	await expect(page.locator('#remote-label-display')).toHaveText('Panel');
	await expect(page.locator('#remote-state-display')).toHaveText(/^17:5\d$/); // to 10:30
	await expect(page.locator('#rc-queue-display .rc-q-row')).toHaveCount(0);
});

test("the session's name is the size of the queue rows, on the pad and on the kiosk", async ({ page, context }) => {
	const code = await hostWithRemote(page, '#mins=20&label=Keynote&next=Break>5');
	const pad = await context.newPage();
	await pad.setViewportSize({ width: 390, height: 844 });
	await visit(pad, '/#remote=' + code);
	await pad.clock.runFor(200);
	const fs = (p: typeof page, sel: string) => p.locator(sel).first().evaluate((el) => getComputedStyle(el).fontSize);
	expect(await fs(pad, '#remote-label-display')).toBe(await fs(pad, '#rc-queue-display .rc-q-row'));
	expect(await fs(page, '#session-label')).toBe(await fs(page, '.sq-queued'));
});

test('the pad’s fields are as tall as its buttons, on the page colour rather than the buttons’', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await visit(page, '/#remote=ABCDEF');
	const h = (sel: string) => page.locator(sel).evaluate((el) => el.getBoundingClientRect().height);
	const button = await h('#rc-queue-send');
	for (const field of ['#rc-queue-input', '#rc-msg-input']) expect(Math.abs((await h(field)) - button)).toBeLessThan(0.5);
	expect(Math.abs((await h('[data-rc="reset"]')) - button)).toBeLessThan(0.5);
	const bg = (sel: string) => page.locator(sel).evaluate((el) => getComputedStyle(el).backgroundColor);
	const pageBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
	for (const field of ['#rc-queue-input', '#rc-msg-input', '#rc-code-input']) expect(await bg(field)).toBe(pageBg);
	expect(await bg('#rc-queue-send')).not.toBe(pageBg);
});

// ── Several remotes, several kiosks ─────────────────────────────────────────
// Five presses of Escape in a row unlock a kiosk that a remote has locked.
async function unlock(page: import('@playwright/test').Page) {
	for (let i = 0; i < 5; i++) await page.keyboard.press('Escape');
	await expect(page.locator('#status-hint')).toHaveText('unlocked');
}
async function padFor(context: import('@playwright/test').BrowserContext, code: string) {
	const pad = await context.newPage();
	await visit(pad, '/#remote=' + code);
	await pad.clock.runFor(200); // it says hello after 100 ms
	return pad;
}
async function kioskFor(context: import('@playwright/test').BrowserContext, code: string) {
	const kiosk = await context.newPage();
	await visit(kiosk, '/#kiosk=' + code);
	await together(kiosk, 1_500); // hello, the answer, and the moment it would wait before taking the code
	return kiosk;
}

test('a connected remote locks the kiosk: no clicks or keys, until five Escapes or five clicks', async ({ page, context }) => {
	const code = await hostWithRemote(page, '#mins=20');
	await padFor(context, code);
	await together(page, 600);
	await page.keyboard.press('Space'); // no start
	await page.mouse.click(640, 360); // no start either
	await page.keyboard.press('PageDown'); // no theme
	await page.clock.runFor(500);
	await expect(digits(page)).not.toHaveClass(/s-run/);
	await expect(page.locator('body')).not.toHaveClass(/\blight\b/);
	await page.clock.runFor(1_500); // (that click was a first press towards unlocking)
	// Escape counts down, so whoever is trying knows it is working...
	for (let i = 0; i < 2; i++) await page.keyboard.press('Escape');
	await expect(page.locator('#status-hint')).toHaveText('locked by the remote: 3 more to unlock');
	// ...but presses too far apart start the count again.
	await page.clock.runFor(1_500);
	for (let i = 0; i < 4; i++) await page.keyboard.press('Escape');
	await expect(page.locator('#status-hint')).toHaveText('locked by the remote: 1 more to unlock');
	await page.clock.runFor(1_500);
	for (let i = 0; i < 5; i++) await page.mouse.click(640, 360); // five clicks do it too
	await expect(page.locator('#status-hint')).toHaveText('unlocked');
	await expect(digits(page)).not.toHaveClass(/s-run/); // the clicks that unlocked started nothing
	await page.keyboard.press('Space');
	await expect(digits(page)).toHaveClass(/s-run/);
	// A second remote beside the first leaves it unlocked.
	await padFor(context, code);
	await together(page, 600);
	await page.keyboard.press('Space');
	await expect(digits(page)).not.toHaveClass(/s-run/); // paused, from the kiosk
});

test('the kiosk unlocks three minutes after its last remote goes, and locks when one comes back', async ({ page, context }) => {
	const code = await hostWithRemote(page, '#mins=20');
	const pad = await padFor(context, code);
	await together(page, 600);
	await pad.close();
	await together(page, 7_000); // gone, by its silence
	await page.keyboard.press('Space');
	await page.clock.runFor(200);
	await expect(digits(page)).not.toHaveClass(/s-run/); // still locked: it may come back
	await page.clock.fastForward(3 * 60_000);
	await together(page, 2_500); // a heartbeat, which looks at the time
	await page.keyboard.press('Space');
	await expect(digits(page)).toHaveClass(/s-run/);
	await page.keyboard.press('Space'); // paused again
	const back = await padFor(context, code);
	await together(page, 600);
	await page.keyboard.press('Space');
	await page.clock.runFor(200);
	await expect(digits(page)).not.toHaveClass(/s-run/); // locked again
	// It leaves at once: the three minutes start again from now, not from the
	// last time there was no remote.
	await back.close();
	await together(page, 9_000);
	await page.keyboard.press('Space');
	await page.clock.runFor(200);
	await expect(digits(page)).not.toHaveClass(/s-run/);
});

test('locking the kiosk puts away a window that was open on it', async ({ page, context }) => {
	const code = await hostWithRemote(page, '#mins=20');
	const pad = await padFor(context, code);
	await together(page, 600);
	await unlock(page);
	await page.keyboard.press('PageUp'); // out of kiosk mode
	await pad.close();
	await together(page, 7_000); // no remote now
	await page.keyboard.press('w');
	await expect(page.locator('#warn-modal')).toHaveClass(/open/);
	await padFor(context, code); // one comes back, and the kiosk locks
	await together(page, 600);
	await expect(page.locator('#warn-modal')).not.toHaveClass(/open/);
});

test('a held Escape does not unlock the kiosk: only separate presses count', async ({ page, context }) => {
	const code = await hostWithRemote(page, '#mins=20');
	await padFor(context, code);
	await together(page, 600);
	for (let i = 0; i < 8; i++) await page.keyboard.down('Escape'); // the key repeating
	await page.keyboard.up('Escape');
	await page.keyboard.press('Space');
	await page.clock.runFor(200);
	await expect(digits(page)).not.toHaveClass(/s-run/);
});

test('a remote that said goodbye is not brought back by a ping arriving after it', async ({ page, context }) => {
	const code = await hostWithRemote(page, '#mins=20');
	const pad = await padFor(context, code);
	await together(page, 600);
	await pad.evaluate((c) => {
		const ch = new BroadcastChannel('tick-rc-' + c);
		ch.postMessage({type: 'hello', role: 'pad', cid: 'late', dev: 'Late'});
		ch.postMessage({type: 'bye', cid: 'late'});
		ch.postMessage({type: 'ping', role: 'pad', cid: 'late', dev: 'Late'}); // by the other way, late
	}, code);
	await together(page, 600);
	await expect(page.locator('#remote-status')).toHaveText(/✓ remote connected/); // one, not two
});

test('a running count sends only the heartbeat; a change on the kiosk goes at once', async ({ page, context }) => {
	// Every update reaches every device, through a relay too: the pads count
	// by their own clocks, so the time running on alone isn't news.
	await page.addInitScript(() => {
		const post = BroadcastChannel.prototype.postMessage;
		const w = window as unknown as { states: number };
		w.states = 0;
		BroadcastChannel.prototype.postMessage = function (m) { if (m?.type === 'state') w.states++; return post.call(this, m); };
	});
	const code = await hostWithRemote(page, '#mins=20');
	const pad = await padFor(context, code);
	await pad.locator('#rc-toggle').click();
	await together(page, 1_000);
	const count = () => page.evaluate(() => (window as unknown as { states: number }).states);
	const before = await count();
	await together(page, 10_000);
	expect(await count() - before).toBeLessThanOrEqual(6); // five heartbeats, and one to spare
	await unlock(page);
	await page.keyboard.press('ArrowUp'); // ten minutes more, from the kiosk itself
	await together(page, 600); // well before the next heartbeat
	await together(pad, 300);
	await expect(pad.locator('#remote-state-display')).toHaveText(/^29:\d\d$/);
});

test('a theme only previewed in the Share window is not sent to the other screens', async ({ page, context }) => {
	const code = await hostWithRemote(page, '#mins=20');
	await page.keyboard.press('Escape'); // the remote window closed; no pad, so not locked
	const mirror = await kioskFor(context, code);
	await page.keyboard.press('d');
	await page.locator('#share-modal input[value="light"]').check();
	await together(page, 2_500); // a heartbeat, and any change sent
	await together(mirror, 600);
	expect(await mirror.evaluate(() => document.body.classList.contains('light'))).toBe(false);
	await page.locator('#share-apply').click(); // applied: now it goes
	await together(page, 2_500);
	await together(mirror, 600);
	expect(await mirror.evaluate(() => document.body.classList.contains('light'))).toBe(true);
});

test('the window titles say Timer or Remote, and the time, Paused, or overtime with a plus', async ({ page, context }) => {
	const code = await hostWithRemote(page, '#mins=20');
	await expect(page).toHaveTitle('Paused · Timer · Acari');
	const pad = await padFor(context, code);
	await together(pad, 600);
	await expect(pad).toHaveTitle('Paused · Remote · Acari');
	await pad.locator('#rc-toggle').click();
	await together(page, 2_000);
	await together(pad, 600);
	await expect(page).toHaveTitle(/^19:5\d · Timer · Acari$/);
	await expect(pad).toHaveTitle(/^19:5\d · Remote · Acari$/);
	await page.clock.fastForward(21 * 60_000); // past the end
	await pad.clock.fastForward(21 * 60_000);
	await together(page, 2_500);
	await together(pad, 600);
	await expect(page).toHaveTitle(/^\+\d\d:\d\d · Timer · Acari$/);
	await expect(pad).toHaveTitle(/^\+\d\d:\d\d · Remote · Acari$/);
});

test('a pad with no kiosk to reach is a timer of its own: start, minutes, a queue, next', async ({ page }) => {
	await open(page, '#remote=ABCDEF'); // a code nobody holds
	await expect(page.locator('#remote-state-display')).toHaveText('10:00');
	await page.locator('[data-rc="adj:1"]').click(); // the length, before the start
	await expect(page.locator('#remote-state-display')).toHaveText('11:00');
	await page.locator('#rc-queue-input').fill('QA>5');
	await page.locator('#rc-queue-send').click();
	await expect(page.locator('#rc-queue-display')).toContainText('QA');
	await page.locator('#rc-toggle').click();
	await page.clock.runFor(3_000);
	await expect(page.locator('#remote-state-display')).toHaveText(/^10:5[78]$/);
	await expect(page.locator('#rc-toggle')).toHaveText('Pause');
	await page.locator('#rc-next').click();
	await expect(page.locator('#remote-state-display')).toHaveText('05:00');
	await expect(page.locator('#remote-label-display')).toHaveText('QA');
	await expect(page.locator('#remote-status-bar')).not.toHaveText(/Disconnected/); // it never was connected
});

test("a pad used on its own hands its timer to the first kiosk that answers", async ({ page, context }) => {
	await open(page, '#remote=ABCDEF');
	await page.locator('#rc-queue-input').fill('Panel>30');
	await page.locator('#rc-queue-send').click();
	await page.locator('#rc-toggle').click(); // running, on the pad alone
	await page.clock.runFor(2_000);
	const kiosk = await context.newPage();
	await visit(kiosk, '/#kiosk=ABCDEF'); // finds no one, and takes the code
	await together(kiosk, 2_500);
	await together(page, 600);
	await expect(digits(kiosk)).toHaveClass(/s-run/); // the pad's count, running
	await expect(kiosk.locator('.sq-queued')).toContainText(['Panel']);
	await expect(page.locator('#remote-status-bar')).toHaveText('Connected');
});

test('a pad tapped while connecting does not replace a session already running on the kiosk', async ({ page, context }) => {
	const code = await hostWithRemote(page, '#mins=25');
	await page.keyboard.press('Escape');
	await page.keyboard.press('Space'); // the talk starts on the kiosk
	await together(page, 3_000);
	const pad = await context.newPage();
	await pad.addInitScript(() => { // slow to say hello: it is still connecting when tapped
		const real = BroadcastChannel.prototype.postMessage;
		BroadcastChannel.prototype.postMessage = function (m) { if (m?.type === 'hello') return; return real.call(this, m); };
	});
	await visit(pad, '/#remote=' + code);
	await pad.locator('[data-rc="adj:1"]').click(); // a tap on the pad's own timer
	await together(page, 2_500); // the kiosk's heartbeat reaches it
	await together(pad, 600);
	await expect(digits(page)).toHaveText(/^24:5\d$/); // the talk goes on as it was
	await expect(pad.locator('#remote-state-display')).toHaveText(/^24:5\d$/); // and the pad shows it
});

test('a pad tapped while connecting leaves a kiosk that has not started its queue as it was', async ({ page, context }) => {
	const code = await hostWithRemote(page, '#mins=25&next=Panel>30|QA>10'); // set up, not started
	await page.keyboard.press('Escape');
	const pad = await context.newPage();
	await pad.addInitScript(() => { // slow to say hello: it is still connecting when tapped
		const real = BroadcastChannel.prototype.postMessage;
		BroadcastChannel.prototype.postMessage = function (m) { if (m?.type === 'hello') return; return real.call(this, m); };
	});
	await visit(pad, '/#remote=' + code);
	await pad.locator('[data-rc="adj:1"]').click();
	await together(page, 2_500);
	await together(pad, 600);
	await expect(digits(page)).toHaveText('25:00');
	await expect(page.locator('.sq-queued')).toHaveCount(2); // the queue kept
	await expect(pad.locator('#remote-state-display')).toHaveText('25:00');
});

test("a pad's own timer, used, survives typing a code, which reloads the page", async ({ page }) => {
	await open(page, '#remote');
	await page.locator('[data-rc="adj:1"]').click();
	await page.locator('#rc-toggle').click();
	await page.clock.runFor(2_000);
	await page.locator('#rc-code-input').fill('ABCDEF');
	await Promise.all([page.waitForEvent('load'), page.locator('#rc-code-input').press('Enter')]);
	await ready(page);
	await page.clock.runFor(300);
	await expect(page.locator('#remote-state-display')).toHaveText(/^10:5\d$/); // still running, from 11:00
	await expect(page.locator('#rc-toggle')).toHaveText('Pause');
	expect(await page.evaluate(() => sessionStorage.getItem('acari_pad_carry'))).toBeNull(); // read once
});

test("a pad used on its own doesn't turn a new kiosk's own theme dark", async ({ page, context }) => {
	await open(page, '#remote=ABCDEF');
	await page.locator('#rc-toggle').click(); // used, its theme never touched
	const kiosk = await context.newPage();
	await visit(kiosk, '/#kiosk=ABCDEF&theme=light');
	await together(kiosk, 2_500);
	await together(page, 600);
	await expect(digits(kiosk)).toHaveClass(/s-run/); // the pad's timer was handed over...
	expect(await kiosk.evaluate(() => document.body.classList.contains('light'))).toBe(true); // ...not its default theme
});

test('the menu button says whether a session is waiting or connected', async ({ page, context }) => {
	await open(page, '#mins=20');
	await menu(page);
	await expect(page.locator('#btn-remote')).toHaveText('remote');
	await page.locator('#btn-remote').click();
	const code = (await page.locator('#remote-code-display').inputValue()).trim();
	await expect(page.locator('#btn-remote')).toHaveText('remote: waiting');
	const pad = await padFor(context, code);
	await expect(page.locator('#btn-remote')).toHaveText('remote: connected');
	await pad.close();
	await together(page, 7_000); // three heartbeats without it
	await expect(page.locator('#btn-remote')).toHaveText('remote: waiting');
	await unlock(page); // a remote is connected: the kiosk is locked
	await page.keyboard.press('Escape'); // out of kiosk mode, to the menu
	await menu(page);
	await page.locator('#btn-remote').click();
	await page.locator('#remote-stop').click();
	await expect(page.locator('#btn-remote')).toHaveText('remote');
});

test('two remotes control one timer, and each counts the kiosk and both remotes', async ({ page, context }) => {
	const code = await hostWithRemote(page);
	const first = await padFor(context, code);
	await expect(first.locator('#rc-others')).toBeHidden(); // one kiosk, one remote: no count
	const second = await padFor(context, code);
	await together(page, 600);
	for (const pad of [first, second]) {
		await expect(pad.locator('#rc-others')).toBeVisible();
		await expect(pad.locator('#rc-others')).toHaveText('12');
		await expect(pad.locator('#rc-others')).toHaveAttribute('aria-label', '1 kiosk, 2 remotes: list them');
	}
	await expect(page.locator('#remote-status')).toHaveText(/2 remotes connected/);
	const third = await padFor(context, code);
	await together(page, 600);
	await expect(first.locator('#rc-others')).toHaveText('13');

	await first.locator('#rc-toggle').click(); // one starts...
	await expect(digits(page)).toHaveClass(/s-run/);
	await together(page, 600);
	await expect(second.locator('#rc-toggle')).toHaveText('Pause'); // ...the other sees it
	await second.locator('#rc-toggle').click(); // ...and pauses
	await expect(page.locator('#label-text')).toHaveText('PAUSED');

	await third.close();
	await second.close();
	await together(page, 7_000);
	await expect(first.locator('#rc-others')).toBeHidden();
});

test('on the pad, Start is green and Reset is red', async ({ page, context }) => {
	const code = await hostWithRemote(page);
	const pad = await padFor(context, code);
	const css = (name: string) => pad.evaluate((n) => {
		const d = document.createElement('div'); d.style.color = `var(${n})`; document.body.append(d);
		const v = getComputedStyle(d).color; d.remove(); return v;
	}, name);
	const start = pad.locator('#rc-toggle');
	await expect(start).toHaveText('Start');
	await expect(start).toHaveCSS('color', await css('--c-reset'));
	await expect(start).toHaveCSS('border-top-color', await css('--c-reset'));
	await start.click();
	await together(page, 600);
	await expect(start).toHaveText('Pause'); // and amber while it would pause
	await expect(start).toHaveCSS('color', await css('--c-pause'));
});

test('before the start, Reset is disabled and the minute buttons change the length', async ({ page, context }) => {
	const code = await hostWithRemote(page, '#mins=20');
	const pad = await padFor(context, code);
	const reset = pad.locator('#rc-reset');
	await expect(reset).toBeDisabled();
	await pad.locator('[data-rc="adj:10"]').click();
	await expect(digits(page)).toHaveText('30:00');
	await expect(digits(page)).not.toHaveClass(/s-run/); // still waiting to start
	await pad.locator('[data-rc="adj:-1"]').click();
	await expect(digits(page)).toHaveText('29:00');
	await together(page, 600);
	await expect(pad.locator('#remote-state-display')).toHaveText('29:00');
	await expect(reset).toBeDisabled();
	for (let i = 0; i < 7; i++) await pad.locator('[data-rc="adj:-5"]').click();
	await expect(digits(page)).toHaveText('01:00'); // never below a minute

	await pad.locator('#rc-toggle').click();
	await together(page, 2_600);
	await expect(reset).toBeEnabled();
	await pad.locator('[data-rc="adj:10"]').click(); // running: the time left moves
	await expect(digits(page)).toHaveText(/^10:5\d$/);
	await pad.locator('#rc-toggle').click(); // paused: started, so Reset stays; the minutes rest
	await together(page, 600);
	await expect(reset).toBeEnabled();
	await expect(pad.locator('[data-rc="adj:10"]')).toBeDisabled();
	await reset.click();
	await together(page, 1_000);
	await expect(reset).toBeDisabled(); // back to not started
	await expect(pad.locator('[data-rc="adj:10"]')).toBeEnabled();
});

test('a second kiosk on the same code is read only, and follows the first', async ({ page, context }) => {
	const code = await hostWithRemote(page, '#mins=20&label=Keynote&next=QA>10');
	const pad = await padFor(context, code);
	const mirror = await kioskFor(context, code);
	await expect(mirror.locator('body')).toHaveClass(/\bmirror\b/);
	await expect(mirror.locator('body')).toHaveClass(/\bkiosk\b/);
	await expect(mirror.locator('#kiosk-tag')).toHaveText('read only');
	await expect(mirror.locator('#timer-display')).toHaveText('20:00');
	await expect(mirror.locator('#session-label')).toHaveText('Keynote');
	await expect(mirror.locator('.sq-queued')).toHaveText(['QA 10:00']);
	await expect(mirror.locator('#label-text')).toHaveText(''); // no "click to start" on a screen that can't
	await expect(page.locator('#remote-status')).toHaveText(/2 kiosks/);
	await expect(page.locator('body')).not.toHaveClass(/mirror/); // the first kiosk is still the one in charge

	await pad.locator('#rc-toggle').click();
	await together(page, 3_000);
	await expect(mirror.locator('#timer-display')).toHaveClass(/s-run/);
	await expect(mirror.locator('#timer-display')).toHaveText(await digits(page).textContent() as string);

	// It takes no input: a click, Space and the wheel change nothing.
	await mirror.mouse.click(640, 300);
	await mirror.keyboard.press('Space');
	await mirror.mouse.wheel(0, -300);
	await mirror.keyboard.press('n');
	await together(page, 1_000);
	await expect(digits(page)).toHaveClass(/s-run/);
	await expect(digits(page)).toHaveText(/^19:5\d$/);
	await expect(mirror.locator('#next-modal')).not.toHaveClass(/open/);

	// What the pad sends shows on both screens.
	await pad.locator('#rc-msg-input').fill('Wrap up');
	await pad.locator('#rc-msg-input').press('Enter');
	await expect(page.locator('#op-msg')).toHaveText('Wrap up');
	await expect(mirror.locator('#op-msg')).toBeVisible();
	await pad.locator('#rc-toggle').click();
	await together(page, 600);
	await expect(mirror.locator('#label-text')).toHaveText('PAUSED');
	await pad.locator('#rc-black').click();
	await together(page, 600);
	await expect(mirror.locator('#blackout')).toBeVisible();
	await pad.locator('#rc-black').click();
	await together(page, 600);

	// Escape makes it an ordinary timer again, with what it was showing.
	await mirror.keyboard.press('Escape');
	await expect(mirror.locator('body')).not.toHaveClass(/mirror|kiosk/);
	await expect(mirror).toHaveURL(/\/$/);
	await expect(mirror.locator('#session-label')).toHaveText('Keynote');
	await mirror.keyboard.press('Space'); // and it takes input
	await expect(mirror.locator('#timer-display')).toHaveClass(/s-run/);
	await expect(page.locator('#label-text')).toHaveText('PAUSED'); // without touching the session
});

test('when the first kiosk is lost, a read-only kiosk takes over and the remote carries on', async ({ page, context }) => {
	const code = await hostWithRemote(page, '#mins=20&label=Keynote');
	const pad = await padFor(context, code);
	const mirror = await kioskFor(context, code);
	await pad.locator('#rc-toggle').click();
	await together(page, 3_000);
	await expect(mirror.locator('#timer-display')).toHaveClass(/s-run/);
	await page.close();
	await together(mirror, 10_000); // silence, then the takeover
	await expect(mirror.locator('body')).not.toHaveClass(/mirror/);
	await expect(mirror.locator('body')).toHaveClass(/kiosk/);
	await expect(mirror.locator('#timer-display')).toHaveText(/^19:4\d$/); // 3 s, then 10 more
	await expect(mirror.locator('#session-label')).toHaveText('Keynote');
	await expect(pad.locator('#remote-status-bar')).toHaveText('Connected');
	await pad.locator('#rc-toggle').click(); // the pad now drives the new kiosk
	await expect(mirror.locator('#label-text')).toHaveText('PAUSED');
});

test('a read-only kiosk that takes over keeps the W warnings, not the last session\'s own', async ({ page, context }) => {
	const code = await hostWithRemote(page, '#mins=5&next=Talk>20!10,3|B>20');
	const pad = await padFor(context, code);
	const mirror = await kioskFor(context, code);
	await pad.locator('#rc-next').click(); // Talk: warnings of its own, at 10 and 3 minutes
	await together(page, 2_000);
	await page.close();
	await together(mirror, 10_000); // the takeover
	await expect(mirror.locator('body')).not.toHaveClass(/mirror/);
	await pad.locator('#rc-next').click(); // B: none of its own, so the automatic 5 minutes
	await pad.locator('#rc-toggle').click();
	await together(mirror, 1_000);
	await mirror.clock.fastForward(10 * 60_000); // about 9:59 left
	await mirror.clock.runFor(100);
	await expect(mirror.locator('#timer-display')).toHaveClass(/s-run/);
});

test('the remote window can join another timer as a kiosk', async ({ page, context }) => {
	const code = await hostWithRemote(page, '#mins=20&label=Keynote');
	const other = await context.newPage();
	await visit(other, '/#mins=5');
	await other.clock.runFor(50);
	await menu(other);
	await other.locator('#btn-remote').click();
	await other.locator('#remote-to-join').click();
	await other.locator('#remote-join-code').fill(code);
	await other.locator('#remote-join-kiosk').click();
	await expect(other).toHaveURL(new RegExp('#kiosk=' + code + '$'));
	await ready(other);
	await together(other, 1_500);
	await expect(other.locator('body')).toHaveClass(/\bmirror\b/);
	await expect(other.locator('#timer-display')).toHaveText('20:00');
	await expect(other.locator('#session-label')).toHaveText('Keynote');
});

test('a kiosk link with nobody on the code makes an ordinary kiosk, in charge of its timer', async ({ page }) => {
	await open(page, '#mins=5&kiosk=ABCDEF');
	await together(page, 1_500);
	await expect(page.locator('body')).toHaveClass(/kiosk/);
	await expect(page.locator('body')).not.toHaveClass(/mirror/);
	await page.keyboard.press('Space'); // it takes input
	await expect(digits(page)).toHaveClass(/s-run/);
});

// ── The pad's picture of the kiosk, and its message buttons ─────────────────
test('the pad frames what the kiosk shows in the ink colour, and its top bar has no rule under it', async ({ page, context }) => {
	const code = await hostWithRemote(page, '#mins=20&label=Keynote&next=QA>10');
	const pad = await context.newPage();
	await pad.setViewportSize({ width: 390, height: 844 });
	await visit(pad, '/#remote=' + code);
	await pad.clock.runFor(200);
	const frame = pad.locator('#rc-preview');
	const ink = await pad.evaluate(() => getComputedStyle(document.body).color);
	await expect(frame).toHaveCSS('border-top-color', ink);
	await expect(frame).toHaveCSS('border-top-width', '1px');
	const f = (await frame.boundingBox())!;
	for (const sel of ['#session-timer', '#wall-clock', '#remote-state-display', '#remote-label-display', '#rc-queue-display']) {
		const b = (await pad.locator(sel).boundingBox())!;
		expect(b.y, sel).toBeGreaterThanOrEqual(f.y);
		expect(b.y + b.height, sel).toBeLessThanOrEqual(f.y + f.height);
		expect(b.x, sel).toBeGreaterThanOrEqual(f.x);
		expect(b.x + b.width, sel).toBeLessThanOrEqual(f.x + f.width);
	}
	expect((await pad.locator('#rc-toggle').boundingBox())!.y).toBeGreaterThan(f.y + f.height); // the buttons are outside it
	// Its side margins are half the buttons': the frame is the wider of the two.
	const btn = (await pad.locator('#rc-reset').boundingBox())!;
	expect(f.x).toBeCloseTo(btn.x / 2, 0);
	expect(390 - (f.x + f.width)).toBeCloseTo(btn.x / 2, 0);
	expect(f.width / f.height).toBeCloseTo(4 / 3, 2); // the shape of a screen
	await expect(pad.locator('#rc-top')).toHaveCSS('border-bottom-width', '0px');
	const [scroll, client] = await pad.locator('#remote-pad').evaluate((p) => [p.scrollHeight, p.clientHeight]);
	expect(scroll).toBeLessThanOrEqual(client); // still fits the phone
});

test('one message button: disabled with nothing to do, Send in orange with new text, Hide once the kiosk shows it; the message stays until hidden and previews on every pad', async ({ page, context }) => {
	const code = await hostWithRemote(page);
	const pad = await padFor(context, code);
	const other = await padFor(context, code);
	const [send, input, preview] = [pad.locator('#rc-msg-send'), pad.locator('#rc-msg-input'), pad.locator('#rc-msg-preview')];
	await expect(send).toBeDisabled();
	await expect(send).toHaveText('Send');
	await expect(preview).toBeHidden();
	await input.fill('   ');
	await expect(send).toBeDisabled(); // spaces are nothing
	await input.fill('Two minutes');
	await expect(send).toBeEnabled();
	const orange = await pad.evaluate(() => {
		const d = document.createElement('div'); d.style.color = 'var(--c-warn)'; document.body.append(d);
		const v = getComputedStyle(d).color; d.remove(); return v;
	});
	await expect(send).toHaveCSS('color', orange);
	await expect(send).toHaveCSS('border-top-color', orange);

	await send.click();
	await expect(page.locator('#op-msg')).toHaveText('Two minutes');
	await expect(preview).toBeVisible(); // the pad shows what the kiosk shows
	await expect(preview).toHaveText('Two minutes');
	await expect(other.locator('#rc-msg-preview')).toHaveText('Two minutes'); // and so does the other pad
	const [p, t, f] = [(await preview.boundingBox())!, (await pad.locator('#remote-state-display').boundingBox())!, (await pad.locator('#rc-preview').boundingBox())!];
	expect(p.y + p.height).toBeLessThanOrEqual(t.y + 1); // above the time
	expect(p.y).toBeGreaterThan(f.y); // inside the frame
	await expect(input).toHaveValue('Two minutes'); // the box keeps it...
	await expect(send).toHaveText('Hide'); // ...and the button hides it
	await expect(send).not.toHaveCSS('color', orange);
	await expect(other.locator('#rc-msg-send')).toHaveText('Hide'); // empty box, message up

	await together(pad, 30_000); // it doesn't go by itself
	await expect(page.locator('#op-msg')).toBeVisible();
	await expect(preview).toHaveText('Two minutes');
	const late = await padFor(context, code); // a pad that comes later sees it too
	await late.clock.runFor(600);
	await expect(late.locator('#rc-msg-preview')).toHaveText('Two minutes');

	await input.fill('Wrap up'); // something else: Send again
	await expect(send).toHaveText('Send');
	await input.press('Enter');
	await expect(page.locator('#op-msg')).toHaveText('Wrap up');
	await expect(send).toHaveText('Hide');
	await send.click();
	await expect(page.locator('#op-msg')).toBeHidden();
	await expect(preview).toBeHidden();
	await expect(input).toHaveValue('Wrap up'); // the text stays, to show again
	await expect(send).toHaveText('Send');
	await input.fill('');
	await expect(send).toBeDisabled();
	await expect(other.locator('#rc-msg-preview')).toBeHidden();
});

test('the preview says PAUSED and OVERTIME, takes the kiosk theme, and dims under Black (White in the light theme)', async ({ page, context }) => {
	await page.addInitScript(() => localStorage.setItem('tick_prefs', JSON.stringify({ nextQueue: [] })));
	const code = await hostWithRemote(page, '#mins=1');
	const pad = await padFor(context, code);
	const label = pad.locator('#rc-state-label');
	const both = async (ms: number) => { await together(page, ms); await together(pad, ms); };
	await expect(label).toBeHidden();
	await pad.locator('#rc-toggle').click();
	await both(2_000);
	await pad.locator('#rc-toggle').click();
	await both(600);
	await expect(label).toHaveText('Paused');
	await expect(label).toHaveCSS('text-transform', 'uppercase');
	await pad.locator('#rc-toggle').click();
	await both(600); // the pad hears that it runs again
	await page.clock.fastForward(60_000);
	await pad.clock.fastForward(60_000);
	await both(1_000);
	await expect(label).toHaveText('Overtime');
	// Pausing in overtime would hide how far over it is.
	await expect(pad.locator('#rc-toggle')).toHaveText('Pause');
	await expect(pad.locator('#rc-toggle')).toBeDisabled();

	const bg = (loc: import('@playwright/test').Locator) => loc.evaluate((e) => getComputedStyle(e).backgroundColor);
	const padBg = await bg(pad.locator('#remote-pad'));
	expect(await bg(pad.locator('#rc-preview'))).toBe(padBg); // both dark
	await unlock(page); // a remote is connected: the kiosk is locked
	await page.keyboard.press('PageDown'); // the kiosk turns light
	await both(600);
	expect(await bg(pad.locator('#rc-preview'))).not.toBe(padBg);
	expect(await bg(pad.locator('#remote-pad'))).toBe(padBg); // the pad keeps its own
	await expect(pad.locator('#rc-black')).toHaveText('White');

	const dim = () => pad.locator('#rc-preview').evaluate((e) => getComputedStyle(e, '::after').opacity);
	await pad.locator('#rc-black').click();
	await both(600);
	await expect(pad.locator('#rc-preview')).toHaveClass(/\bblack\b/);
	expect(await dim()).toBe('0.9');
});

test('on a wide landscape screen the pad puts the preview on the left and the controls on the right', async ({ page, context }) => {
	await page.setViewportSize({ width: 1280, height: 720 });
	const code = await hostWithRemote(page);
	page = await padFor(context, code);
	const [p, c] = [(await page.locator('#rc-preview').boundingBox())!, (await page.locator('#rc-controls').boundingBox())!];
	expect(p.x + p.width).toBeLessThanOrEqual(c.x);
	expect(p.y + p.height).toBeGreaterThan(c.y); // side by side, not stacked
	expect(p.y + p.height).toBeLessThanOrEqual(720);
	const disabled = page.locator('#rc-reset'); // nothing to reset yet: no hover
	await expect(disabled).toBeDisabled();
	const before = await disabled.evaluate((b) => getComputedStyle(b).backgroundColor);
	await disabled.hover({ force: true });
	expect(await disabled.evaluate((b) => getComputedStyle(b).backgroundColor)).toBe(before);
});

test('Clock on the pad turns the kiosk to its clock and back, as the kiosk button does; neither shows the running time then', async ({ page, context }) => {
	const code = await hostWithRemote(page, '#mins=20&label=Keynote&next=QA>10');
	const pad = await padFor(context, code);
	const both = async (ms: number) => { await together(page, ms); await together(pad, ms); };
	await pad.locator('#rc-toggle').click();
	await both(2_000);
	await pad.locator('#rc-watch').click();
	await both(600);
	await expect(page.locator('#timer-display')).toHaveClass(/s-watch/);
	await expect(page.locator('#session-timer')).toBeHidden(); // the time of day only
	await expect(pad.locator('#rc-watch')).toHaveText('Clock'); // the face on screen
	// The timer isn't on screen: reset, start and the minute buttons wait.
	await expect(pad.locator('#rc-reset')).toBeDisabled();
	await expect(pad.locator('#rc-toggle')).toBeDisabled();
	for (const b of await pad.locator('[data-rc^="adj:"]').all()) await expect(b).toBeDisabled();
	await expect(pad.locator('#remote-state-display')).toHaveText(/^\d\d:\d\d$/);
	await expect(pad.locator('#rc-preview #session-timer')).toBeHidden();
	await expect(pad.locator('#remote-label-display')).toHaveText('');
	await expect(pad.locator('.rc-q-row')).toHaveCount(0);
	await pad.locator('#rc-watch').click();
	await both(600);
	await expect(page.locator('#timer-display')).not.toHaveClass(/s-watch/);
	await expect(page.locator('#session-timer')).toBeVisible();
	await expect(pad.locator('#rc-watch')).toHaveText('Timer');
	await expect(pad.locator('#rc-toggle')).toBeEnabled();
	await expect(pad.locator('#remote-label-display')).toHaveText('Keynote');
});

test("the remote window's Share copies the remote's link where there is no share sheet; the code is a field, and another code makes this screen its kiosk", async ({ page, context }) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	const code = await hostWithRemote(page);
	const box = page.locator('#remote-code-display');
	await expect(box).toHaveValue(code);
	await box.click(); // a click only puts the cursor there
	await expect(page.locator('#remote-status')).toHaveText(/waiting/);
	await page.locator('#remote-share').click();
	await expect(page.locator('#remote-status')).toHaveText(/copied/);
	expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(new RegExp('#remote=' + code + '$'));
	await page.clock.runFor(2_000);
	await expect(page.locator('#remote-status')).toHaveText(/waiting/);
	await box.fill('abc'); // too short: nothing happens
	await box.press('Enter');
	await expect(box).toHaveClass(/bad/);
	await box.fill('XYZ234');
	await Promise.all([page.waitForEvent('load'), box.press('Enter')]);
	expect(new URL(page.url()).hash).toBe('#kiosk=XYZ234');
});

test('a kiosk whose frames have stopped (a hidden tab) still tells the pad the right time, and still hands over', async ({ page, context }) => {
	const code = await hostWithRemote(page, '#mins=1&next=Break>5');
	const pad = await padFor(context, code);
	await pad.locator('#rc-toggle').click();
	await together(page, 1_000);
	// What a browser does to a tab nobody can see: no more animation frames.
	await page.evaluate(() => { window.requestAnimationFrame = () => 0; });
	await together(page, 10_000);
	// The kiosk's state moves on with the clock, not with its frames.
	const snap = await page.evaluate(() => new Promise((done) => {
		const bc = new BroadcastChannel('tick-rc-' + (document.getElementById('remote-code-display') as HTMLInputElement).value);
		bc.onmessage = (e) => { if (e.data?.type === 'state') { bc.close(); done(e.data.remaining); } };
		bc.postMessage({ type: 'hello', cid: 'probe', role: 'pad' });
	}));
	expect(snap).toBeLessThanOrEqual(49);
	expect(snap).toBeGreaterThanOrEqual(48);
	await together(page, 50_000); // past the end: Break is loaded and started all the same
	await expect(page.locator('#session-label')).toHaveText('Break');
});

test('Theme on the pad switches the kiosk\'s theme; Queue opens the queue window, which sets the current session and the queue', async ({ page, context }) => {
	const code = await hostWithRemote(page, '#mins=20&label=Keynote&next=Break>5');
	const pad = await padFor(context, code);
	await pad.locator('#rc-theme').click();
	await expect(page.locator('body')).toHaveClass(/\blight\b/);
	await together(pad, 600);
	await expect(pad.locator('#rc-black')).toHaveText('White');
	await expect(pad.locator('#rc-preview')).toHaveClass(/\blight\b/);

	await pad.locator('#rc-queue-open').click();
	await expect(pad.locator('#next-modal')).toHaveClass(/open/);
	await expect(pad.locator('#queue-current-label')).toHaveValue('Keynote');
	await expect(pad.locator('#queue-current-len')).toHaveValue('20');
	await expect(pad.locator('#queue-list .qr-label').first()).toHaveValue('Break');
	const [modal, padBox] = [(await pad.locator('#next-modal').boundingBox())!, (await pad.locator('#remote-pad').boundingBox())!];
	expect(modal.width).toBe(padBox.width); // over the pad, not under it
	await pad.locator('#queue-current-label').fill('Opening');
	await pad.locator('#queue-current-len').fill('30');
	await pad.locator('#queue-list .qr-ghost .qr-label').fill('QA'); // the empty row at the end
	await pad.locator('#next-set').click();
	await expect(page.locator('#session-label')).toHaveText('Opening');
	await expect(page.locator('#timer-display')).toHaveText('30:00');
	await expect(page.locator('.sq-queued')).toHaveText(['Break 05:00', 'QA 10:00']);
	await together(pad, 600);
	await expect(pad.locator('#rc-queue-input')).toHaveValue('Break>5|QA>10');
});

test('the message on the band is in the theme\'s background colour, on the kiosk and on the pad', async ({ page, context }) => {
	const code = await hostWithRemote(page);
	const pad = await padFor(context, code);
	await page.keyboard.press('Escape');
	await page.keyboard.press('PageDown'); // light
	await pad.locator('#rc-msg-input').fill('Hello');
	await pad.locator('#rc-msg-send').click();
	await together(pad, 600);
	const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
	await expect(page.locator('#op-msg')).toHaveCSS('color', bg);
	await expect(pad.locator('#rc-msg-preview')).toHaveCSS('color', bg);
});

test('the QR code in the pad\'s bar is light on dark; the large one in its window stays dark on light', async ({ page }) => {
	await visit(page, '/#remote=ABCDEF');
	await expect(page.locator('#rc-new-kiosk svg')).toHaveCSS('filter', 'invert(1)');
	await page.locator('#rc-new-kiosk').click();
	await expect(page.locator('#rc-kiosk-qr svg')).toHaveCSS('filter', 'none');
});

test('on a wide screen the status bar spans the preview: connection over its left edge, code and QR over its right', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 720 });
	await visit(page, '/#remote=ABCDEF');
	const box = async (sel: string) => (await page.locator(sel).boundingBox())!;
	const [p, status, qr] = [await box('#rc-preview'), await box('#remote-status-bar'), await box('#rc-new-kiosk')];
	expect(Math.abs(status.x - p.x)).toBeLessThan(2);
	expect(Math.abs(qr.x + qr.width - (p.x + p.width))).toBeLessThan(2);
	expect(qr.y + qr.height).toBeLessThanOrEqual(p.y);
});

test('the count of who is there sits right before the status; the add-a-kiosk button is a small QR code', async ({ page, context }) => {
	const code = await hostWithRemote(page);
	const pad = await context.newPage();
	await pad.setViewportSize({ width: 320, height: 640 });
	await visit(pad, '/#remote=' + code);
	await pad.clock.runFor(200);
	await padFor(context, code);
	await together(page, 600);
	const [others, codeBox, qr] = await Promise.all(['#rc-others', '#rc-code-input', '#rc-new-kiosk'].map(async (s) => (await pad.locator(s).boundingBox())!));
	await expect(pad.locator('#rc-others')).toHaveText('12');
	// At 320 px the count stands in for "Connected", which has no room beside it.
	await expect(pad.locator('#remote-status-bar')).toBeHidden();
	expect(others.x + others.width).toBeLessThan(codeBox.x); // not over by the code
	// A little wider, both: the count right before the status, on one line.
	await pad.setViewportSize({ width: 390, height: 640 });
	const [s2, o2, c2] = await Promise.all(['#remote-status-bar', '#rc-others', '#rc-code-input'].map(async (s) => (await pad.locator(s).boundingBox())!));
	expect(o2.x + o2.width).toBeLessThanOrEqual(s2.x);
	expect(s2.x - (o2.x + o2.width)).toBeLessThan(20);
	expect(s2.x + s2.width).toBeLessThan(c2.x);
	expect(Math.abs(o2.y + o2.height / 2 - (s2.y + s2.height / 2))).toBeLessThan(3);
	await pad.setViewportSize({ width: 320, height: 640 });
	// The button holds a real QR code for the kiosk link, not a picture of a screen.
	await expect(pad.locator('#rc-new-kiosk')).toHaveText('');
	const mini = (await pad.locator('#rc-new-kiosk svg').boundingBox())!;
	expect(mini.width).toBeGreaterThan(30);
	expect(mini.width).toBeLessThanOrEqual(qr.width);
	await pad.locator('#rc-new-kiosk').click();
	await expect(pad.locator('#rc-kiosk-qr svg')).toBeVisible();
	const [small, large] = await pad.evaluate(() => ['#rc-new-kiosk svg path', '#rc-kiosk-qr svg path'].map((s) => document.querySelector(s)!.getAttribute('d')));
	expect(small).toBe(large); // the same code, small and large
});

test('the count opens a list of the kiosks and remotes, each with its device and connection', async ({ page, context }) => {
	const code = await hostWithRemote(page);
	const pad = await padFor(context, code);
	await padFor(context, code);
	await kioskFor(context, code);
	await together(page, 2_100); // a heartbeat, with everyone in it
	await expect(pad.locator('#rc-others')).toHaveAttribute('aria-label', '2 kiosks, 2 remotes: list them');
	await pad.locator('#rc-others').click();
	const list = pad.locator('#rc-who-list');
	await expect(pad.locator('#rc-who-modal')).toHaveClass(/open/);
	await expect(list.locator('.who-head')).toHaveText(['Kiosks · 2', 'Remotes · 2']);
	await expect(list.locator('.who-row')).toHaveCount(4);
	await expect(list.locator('.who-row').nth(0)).toContainText('main');
	await expect(list.locator('.who-row').nth(1)).toContainText('read only');
	await expect(list.locator('.who-row.main')).toHaveCount(1); // framed in the address's colour
	// This pad is marked as itself, by a dot, and only it.
	await expect(list.locator('.who-me-dot')).toHaveCount(1);
	// All in this browser here: no address, then how it is reached, and the
	// device as its browser names it.
	await expect(list.locator('.who-addr')).toHaveText(['Other tab', 'Other tab', 'This tab', 'Other tab']);
	for (const sub of await list.locator('.who-sub').allTextContents()) expect(sub).toMatch(/^Local · \S/);
	await expect(list.locator('.who-net').first()).toHaveCSS('text-transform', 'uppercase');
	await pad.keyboard.press('Escape');
	await expect(pad.locator('#rc-who-modal')).not.toHaveClass(/open/);
});

test("a device's name in the list is text, whatever it says", async ({ page, context }) => {
	const code = await hostWithRemote(page);
	const pad = await padFor(context, code);
	// Another "remote" that names itself in markup.
	await pad.evaluate((c) => new BroadcastChannel('tick-rc-' + c).postMessage({type: 'hello', role: 'pad', cid: 'evil', dev: '<img src=x onerror="alert(1)">'}), code);
	await together(page, 600);
	await pad.locator('#rc-others').click();
	await expect(pad.locator('.who-sub', {hasText: '<img'})).toHaveCount(1);
	await expect(pad.locator('#rc-who-list img')).toHaveCount(0);
});

test('with one kiosk and one remote, no count: Connected opens the list', async ({ page, context }) => {
	const code = await hostWithRemote(page);
	const pad = await padFor(context, code);
	await together(page, 600);
	await expect(pad.locator('#rc-others')).toBeHidden();
	await pad.locator('#remote-status-bar').click();
	await expect(pad.locator('#rc-who-modal')).toHaveClass(/open/);
	await expect(pad.locator('#rc-who-list .who-row')).toHaveCount(2);
	// Its X on the title's line, level with its middle.
	const [x, title] = await Promise.all(['#rc-who-close', '#rc-who-modal .modal-title'].map(async (sel) => (await pad.locator(sel).boundingBox())!));
	expect(Math.abs(x.y + x.height / 2 - (title.y + title.height / 2))).toBeLessThan(1);
});

test('a device pressed in the list flashes its screen orange, and only it', async ({ page, context }) => {
	const code = await hostWithRemote(page);
	const pad = await padFor(context, code);
	const other = await padFor(context, code);
	await together(page, 600);
	await pad.locator('#remote-status-bar').click();
	const rows = pad.locator('#rc-who-list .who-row');
	await rows.nth(0).click(); // the kiosk
	await expect(page.locator('#blackout')).toHaveClass(/flash/);
	await expect(page.locator('#blackout')).toBeVisible();
	await expect(other.locator('#blackout')).not.toHaveClass(/flash/);
	await page.clock.runFor(1_500); // the flash runs its course, and the cover is put away
	await expect(page.locator('#blackout')).toBeHidden();
	// The other remote, and this one, which flashes itself.
	const otherRow = pad.locator('#rc-who-list li', {hasNot: pad.locator('.who-me-dot')}).filter({has: pad.locator('.dev-pad')});
	await otherRow.locator('.who-row').click();
	await expect(other.locator('#blackout')).toHaveClass(/flash/);
	await expect(pad.locator('#blackout')).not.toHaveClass(/flash/);
	await pad.locator('#rc-who-list .who-row', {has: pad.locator('.who-me-dot')}).click();
	await expect(pad.locator('#blackout')).toHaveClass(/flash/);
});

test('a device that has gone stays in the list, dashed, for ten minutes', async ({ page, context }) => {
	const code = await hostWithRemote(page);
	const pad = await padFor(context, code);
	const other = await padFor(context, code);
	await kioskFor(context, code);
	await together(page, 600);
	await other.close(); // says goodbye
	await together(page, 2_100);
	await pad.locator('#remote-status-bar').click();
	const gone = pad.locator('#rc-who-list .who-row.gone');
	await expect(gone).toHaveCount(1);
	await expect(gone).toContainText('disconnected');
	await expect(gone).toBeDisabled(); // nothing to flash
	await expect(gone).toHaveCSS('border-top-style', 'dashed');
	await expect(pad.locator('.who-head')).toHaveText(['Kiosks · 2', 'Remotes · 1']); // counts those here
	// Last in its section, after those still here.
	await expect(pad.locator('#rc-who-list .who-list').nth(1).locator('li').last().locator('.who-row')).toHaveClass(/gone/);
	await page.clock.fastForward(10 * 60_000);
	await together(page, 2_500);
	await together(pad, 600);
	// (The jump also lost the read-only kiosk for a moment, which came back
	// under a new id and so left an entry of its own: only the remote is asked
	// after here.)
	await expect(pad.locator('#rc-who-list .who-list').nth(1).locator('.who-row.gone')).toHaveCount(0);
});

test('the pad asks to keep its screen awake', async ({ page }) => {
	await page.addInitScript(() => {
		const w = window as unknown as { locks: string[] };
		w.locks = [];
		Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: (kind: string) => { w.locks.push(kind); return Promise.resolve({ addEventListener() {}, release() {} }); } } });
	});
	await visit(page, '/#remote=ABCDEF');
	expect(await page.evaluate(() => (window as unknown as { locks: string[] }).locks)).toEqual(['screen']);
});

test('Prev and Next carry the queue triangle, drawn in CSS and level with their labels', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await visit(page, '/#remote=ABCDEF');
	for (const [sel, cls] of [['#rc-prev', 'ico-prev'], ['#rc-next', 'ico-play']] as const) {
		const m = await page.locator(sel).evaluate((b, cls) => {
			const ico = b.querySelector('.' + cls)!.getBoundingClientRect();
			const probe = document.createElement('span');
			probe.style.cssText = 'display:inline-block;width:0;height:1cap;vertical-align:baseline';
			b.append(probe);
			const cap = probe.getBoundingClientRect();
			probe.remove();
			return { mid: (ico.top + ico.bottom) / 2, capMid: (cap.top + cap.bottom) / 2, h: ico.height, capH: cap.height };
		}, cls);
		expect(Math.abs(m.mid - m.capMid), sel).toBeLessThan(0.5); // the middle of the triangle is the middle of the capitals
		expect(Math.abs(m.h - m.capH), sel).toBeLessThan(0.5);
	}
});

test('on a wider phone the queue box, Set and Queue share one row, on the grid', async ({ page }) => {
	await page.setViewportSize({ width: 480, height: 900 });
	await visit(page, '/#remote=ABCDEF');
	const top = async (sel: string) => (await page.locator(sel).boundingBox())!;
	const [input, set, queue, m5, p10] = [await top('#rc-queue-input'), await top('#rc-queue-send'), await top('#rc-queue-open'), await top('[data-rc="adj:-5"]'), await top('[data-rc="adj:10"]')];
	expect(Math.abs(set.y - input.y)).toBeLessThan(1);
	expect(Math.abs(queue.y - input.y)).toBeLessThan(1);
	expect(Math.abs(set.x - m5.x)).toBeLessThan(1);
	expect(Math.abs(queue.x - p10.x)).toBeLessThan(1);
});

test('Bell held for a second on the pad rings three theater bells on the kiosk, and doesn\'t ring the bell too', async ({ page, context }) => {
	await page.addInitScript(() => {
		const w = window as unknown as { sounds: string[] };
		w.sounds = [];
		const start = OscillatorNode.prototype.start;
		OscillatorNode.prototype.start = function (when?: number) {
			// Both are sines: the bell's tones are all under 750 Hz, the
			// theater bells' crystal partials all over 2 kHz.
			w.sounds.push(this.type === 'sine' && this.frequency.value > 1500 ? 'crystal' : this.type);
			return start.call(this, when);
		};
	});
	const code = await hostWithRemote(page);
	const pad = await padFor(context, code);
	const sounds = async () => {
		await page.clock.runFor(100);
		return page.evaluate(() => { const w = window as unknown as { sounds: string[] }; const s = [...new Set(w.sounds)]; w.sounds = []; return s; });
	};
	const bell = pad.locator('[data-rc="bell"]');
	await bell.click(); // a press: the bell
	expect(await sounds()).toEqual(['sine']);

	const box = (await bell.boundingBox())!;
	await pad.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await pad.mouse.down();
	await pad.clock.runFor(500); // not long enough yet
	expect(await sounds()).toEqual([]);
	await pad.clock.runFor(600);
	await pad.mouse.up();
	const call = await sounds();
	expect(call).toEqual(['crystal']); // the theater bells, and no bell after them

	await bell.click(); // and the next press is a bell again
	expect(await sounds()).toEqual(['sine']);
});

// ── Found in review ────────────────────────────────────────────────

test('a message goes with the remote session: Reset in the remote window takes it down', async ({ page, context }) => {
	const code = await hostWithRemote(page);
	const pad = await padFor(context, code);
	await pad.locator('#rc-msg-input').fill('Wrap up');
	await pad.locator('#rc-msg-send').click();
	await expect(page.locator('#op-msg')).toBeVisible();
	await unlock(page); // a remote is connected: the kiosk is locked
	await page.keyboard.press('PageUp'); // out of kiosk mode (Escape would hide the message itself)
	await menu(page);
	await page.locator('#btn-remote').click();
	await page.locator('#remote-stop').click();
	await expect(page.locator('#op-msg')).toBeHidden(); // no pad is left to hide it
});

test('a pad\'s hand-over brings clock mode and the theme it set while the kiosk was away, but not an old message', async ({ page }) => {
	await open(page, '#mins=20');
	await menu(page);
	await page.locator('#btn-remote').click();
	const code = (await page.locator('#remote-code-display').inputValue()).trim();
	await page.keyboard.press('Escape');
	await page.evaluate((code) => new BroadcastChannel('tick-rc-' + code).postMessage({
		type: 'sync', snap: { remaining: 900, totalSecs: 1200, running: false, customLabel: 'Talk', nextQueue: [], watch: true, theme: 'light', msg: 'Old news' }
	}), code);
	await page.clock.runFor(100);
	await expect(page.locator('#timer-display')).toHaveClass(/s-watch/);
	await expect(page.locator('body')).toHaveClass(/\blight\b/);
	await expect(page.locator('#op-msg')).toBeHidden(); // a pad out of reach can't have sent it; it may be stale
	// The pad's change, made while this kiosk was away, is kept as its own.
	expect(await page.evaluate(() => JSON.parse(localStorage.getItem('tick_prefs') ?? '{}').theme)).toBe('light');
});

test('with the kiosk lost, emptying the length in the pad\'s queue window ends a countdown to a time, as the kiosk would', async ({ page, context }) => {
	await open(page, '#remote=ABCDEF');
	const kiosk = await fakeKiosk(context, 'ABCDEF');
	await page.clock.runFor(200);
	const target = await page.evaluate(() => Date.now() + 30 * 60_000);
	await kiosk.send(kioskState({ uiState: 'until', untilTarget: target, untilLabel: '▶ 10:42', totalSecs: 600, remaining: 1800, theme: 'dark' })); // a current kiosk
	await page.clock.runFor(1_000);
	await page.clock.runFor(7_000); // lost
	await expect(page.locator('#remote-status-bar')).toHaveText('⚠️ Disconnected');
	await page.locator('#rc-queue-open').click();
	await page.locator('#queue-current-len').fill('');
	await page.locator('#next-set').click();
	await page.clock.runFor(500);
	await expect(page.locator('#remote-state-display')).toHaveText('10:00'); // the length it had
	await expect(page.locator('#rc-toggle')).toHaveText('Start');
});

test('the pad\'s queue window sends only what was edited, so a kiosk that moved on isn\'t put back', async ({ page, context }) => {
	const code = await hostWithRemote(page, '#mins=20&label=Talk&next=QA>10');
	const pad = await padFor(context, code);
	await pad.locator('#rc-queue-open').click();
	await unlock(page); // a remote is connected: the kiosk is locked
	await page.keyboard.press('Escape');
	await page.keyboard.press('Control+Enter'); // meanwhile the kiosk loads QA
	await expect(page.locator('#session-label')).toHaveText('QA');
	await pad.locator('#next-set').click(); // OK with nothing changed
	await together(pad, 600);
	await expect(page.locator('#session-label')).toHaveText('QA'); // not renamed back to Talk
	await expect(page.locator('.sq-queued')).toHaveCount(0); // and QA not queued again
});

test('Bell held until the theater bells, then slid off before letting go, doesn\'t eat the next press', async ({ page, context }) => {
	await page.addInitScript(() => {
		const w = window as unknown as { tones: number };
		w.tones = 0;
		const start = OscillatorNode.prototype.start;
		// The bell's tones only (sines under 1500 Hz), not the theater bells'.
		OscillatorNode.prototype.start = function (when?: number) { if (this.type === 'sine' && this.frequency.value >= 20 && this.frequency.value < 1500) w.tones++; return start.call(this, when); };
	});
	const code = await hostWithRemote(page);
	const pad = await padFor(context, code);
	const bell = pad.locator('[data-rc="bell"]');
	const box = (await bell.boundingBox())!;
	await pad.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await pad.mouse.down();
	await pad.clock.runFor(1_100); // the theater bells
	await pad.mouse.move(box.x + box.width / 2, box.y - 200); // off the button
	await pad.mouse.up();
	await pad.clock.runFor(2_000);
	await bell.focus();
	await pad.keyboard.press('Enter'); // a press from the keyboard
	await page.clock.runFor(100);
	expect(await page.evaluate(() => (window as unknown as { tones: number }).tones)).toBeGreaterThan(0); // the bell rang
});

test('a read-only kiosk that takes over keeps its own saved theme, not the one it followed', async ({ page, context }) => {
	await page.addInitScript(() => { if (!localStorage.getItem('tick_prefs')) localStorage.setItem('tick_prefs', JSON.stringify({ theme: 'dark' })); });
	await open(page, '#mins=20');
	await page.keyboard.press('PageDown'); // the host goes light (on its own storage, shared here: put it back below)
	await menu(page);
	await page.locator('#btn-remote').click();
	const code = (await page.locator('#remote-code-display').inputValue()).trim();
	await page.evaluate(() => localStorage.setItem('tick_prefs', JSON.stringify({ theme: 'dark' })));
	const mirror = await kioskFor(context, code);
	await together(mirror, 2_500);
	await expect(mirror.locator('body')).toHaveClass(/\blight\b/); // follows the host
	await page.close();
	await together(mirror, 8_000); // the host is gone: it takes over
	const pad = await padFor(context, code);
	await pad.locator('#rc-queue-input').fill('QA>5');
	await pad.locator('#rc-queue-send').click(); // the new host saves
	await together(mirror, 600);
	const saved = await mirror.evaluate(() => JSON.parse(localStorage.getItem('tick_prefs') ?? '{}'));
	expect(saved.nextQueue).toEqual([{ label: 'QA', mins: 5 }]);
	expect(saved.theme).toBe('dark');
});

test('Escape on the kiosk hides a message, for when no pad is left to hide it', async ({ page, context }) => {
	const code = await hostWithRemote(page);
	const pad = await padFor(context, code);
	await pad.locator('#rc-msg-input').fill('Wrap up');
	await pad.locator('#rc-msg-send').click();
	await expect(page.locator('#op-msg')).toBeVisible();
	await unlock(page); // a remote is connected: the kiosk is locked
	await page.keyboard.press('Escape');
	await expect(page.locator('#op-msg')).toBeHidden();
	await expect(page.locator('body')).toHaveClass(/kiosk/); // that Escape didn't also leave kiosk mode
	await together(pad, 600);
	await expect(pad.locator('#rc-msg-preview')).toBeHidden(); // the pads hear of it
});

test('an edit to the remote window\'s code that isn\'t confirmed goes back to this timer\'s code', async ({ page }) => {
	const code = await hostWithRemote(page);
	const box = page.locator('#remote-code-display');
	await box.fill('XY');
	await page.locator('#remote-status').click(); // elsewhere
	await expect(box).toHaveValue(code);
});

test('Escape closes the pad\'s queue window from a session\'s row', async ({ page }) => {
	await open(page, '#remote=ABCDEF');
	const kiosk = await fakeKiosk(page.context(), 'ABCDEF');
	await page.clock.runFor(200);
	await kiosk.send(kioskState());
	await page.clock.runFor(500);
	await page.locator('#rc-queue-open').click();
	await page.locator('#queue-list .qr-label').first().click();
	await page.keyboard.press('Escape');
	await expect(page.locator('#next-modal')).not.toHaveClass(/open/);
});

test('with a kiosk from before 0.4.2, the pad takes the message down after 6 s, as that kiosk does', async ({ page, context }) => {
	await open(page, '#remote=ABCDEF');
	const kiosk = await fakeKiosk(context, 'ABCDEF');
	await page.clock.runFor(200);
	await kiosk.send(kioskState()); // no msg field: an older kiosk
	await page.clock.runFor(500);
	await kiosk.send({ type: 'show', text: 'Two minutes' });
	await page.clock.runFor(100);
	await expect(page.locator('#rc-msg-preview')).toHaveText('Two minutes');
	await kiosk.send(kioskState());
	await page.clock.runFor(6_000);
	await expect(page.locator('#rc-msg-preview')).toBeHidden();
});

test('a pad that changes only the length doesn\'t save a link\'s session name as the device\'s own', async ({ page, context }) => {
	await page.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('tick_prefs', JSON.stringify({ customLabel: 'Mine' })); } });
	const code = await hostWithRemote(page, '#mins=20&label=Guest');
	const pad = await padFor(context, code);
	await pad.locator('#rc-queue-open').click();
	await pad.locator('#queue-current-len').fill('30');
	await pad.locator('#next-set').click();
	await expect(page.locator('#timer-display')).toHaveText('30:00');
	expect(await page.evaluate(() => JSON.parse(localStorage.getItem('tick_prefs') ?? '{}').customLabel)).toBe('Mine');
});

test('a hand-over that carries the theme already on screen doesn\'t save it as the device\'s own', async ({ page }) => {
	await page.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('tick_prefs', JSON.stringify({ theme: 'dark' })); } });
	await open(page, '#mins=20&theme=light'); // a link's theme, for this visit
	await menu(page);
	await page.locator('#btn-remote').click();
	const code = (await page.locator('#remote-code-display').inputValue()).trim();
	await page.evaluate((code) => new BroadcastChannel('tick-rc-' + code).postMessage({
		type: 'sync', snap: { remaining: 900, totalSecs: 1200, running: false, customLabel: '', nextQueue: [], theme: 'light' }
	}), code);
	await page.clock.runFor(100);
	expect(await page.evaluate(() => JSON.parse(localStorage.getItem('tick_prefs') ?? '{}').theme)).toBe('dark');
});

test('a read-only kiosk following a kiosk from before 0.4.2 takes a message down after 6 s, as that kiosk does', async ({ page, context }) => {
	const host = await fakeKiosk(context, 'ABCDEF');
	await visit(page, '/#kiosk=ABCDEF');
	await host.send(kioskState()); // no msg: an older kiosk
	await together(page, 500);
	await expect(page.locator('body')).toHaveClass(/mirror/);
	await host.send({ type: 'show', text: 'Two minutes' });
	await together(page, 200);
	await expect(page.locator('#op-msg')).toHaveText('Two minutes');
	for (let i = 0; i < 7; i++) { await host.send(kioskState()); await together(page, 1_000); }
	await expect(page.locator('#op-msg')).toBeHidden();
});

test('Escape closes the menu before it hides a message', async ({ page, context }) => {
	const code = await hostWithRemote(page);
	const pad = await padFor(context, code);
	await pad.locator('#rc-msg-input').fill('Wrap up');
	await pad.locator('#rc-msg-send').click();
	await expect(page.locator('#op-msg')).toBeVisible();
	await unlock(page); // a remote is connected: the kiosk is locked
	await page.keyboard.press('PageUp'); // out of kiosk mode, for the menu
	await page.keyboard.press('Tab'); // the menu
	await expect(page.locator('#toolbar')).toHaveClass(/visible/);
	await page.keyboard.press('Escape');
	await expect(page.locator('#toolbar')).not.toHaveClass(/visible/);
	await expect(page.locator('#op-msg')).toBeVisible(); // still up
});

test('the kiosk counts and sends its state from a worker too, so a long-hidden tab keeps time', async ({ page }) => {
	const workers: string[] = [];
	page.on('worker', (w) => workers.push(w.url()));
	await open(page);
	await expect.poll(() => workers.some((u) => u.endsWith('/js/clock-worker.js'))).toBe(true);
});

test('a pad facing a kiosk from before 0.4.2 greys out Timer and Theme, rings the plain bell when Bell is held, and keeps the current session fixed', async ({ page, context }) => {
	await open(page, '#remote=ABCDEF');
	const kiosk = await fakeKiosk(context, 'ABCDEF');
	await page.clock.runFor(200);
	await kiosk.send(kioskState()); // no theme in its state: an old kiosk
	await page.clock.runFor(500);
	await expect(page.locator('#rc-watch')).toBeDisabled();
	await expect(page.locator('#rc-theme')).toBeDisabled();
	await kiosk.clear();
	const bell = page.locator('[data-rc="bell"]');
	const box = (await bell.boundingBox())!;
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.down();
	await page.clock.runFor(1_100);
	await page.mouse.up();
	const cmds = (await kiosk.got()).filter((m) => m.type === 'cmd').map((m) => (m as unknown as { cmd: string }).cmd);
	expect(cmds).toEqual(['bell']);
	await page.locator('#rc-queue-open').click();
	await expect(page.locator('#queue-current-len')).toHaveJSProperty('readOnly', true);
	await page.keyboard.press('Escape');
	await kiosk.send(kioskState({ theme: 'dark' })); // updated
	await page.clock.runFor(500);
	await expect(page.locator('#rc-theme')).toBeEnabled();
});

test('a length a pad sends that can\'t be read leaves a countdown to a time running', async ({ page, context }) => {
	await open(page, '#mins=20', '2026-11-14T10:12:00');
	await page.keyboard.press('n');
	await page.locator('#queue-current-len').fill('10:30');
	await page.locator('#queue-current-len').press('Enter');
	await menu(page);
	await page.locator('#btn-remote').click();
	const code = (await page.locator('#remote-code-display').inputValue()).trim();
	await page.evaluate((code) => new BroadcastChannel('tick-rc-' + code).postMessage({ type: 'cmd', cmd: 'setCurrent:' + JSON.stringify({ label: null, len: 'abc' }), id: 'x1' }), code);
	await page.clock.runFor(200);
	await expect(page.locator('#timer-display')).toHaveClass(/s-until|s-run/);
	void context;
});

test('in the preview, PAUSED and a message sit right above the time, as on the kiosk', async ({ page, context }) => {
	const code = await hostWithRemote(page);
	const pad = await padFor(context, code);
	const both = async (ms: number) => { await together(page, ms); await together(pad, ms); };
	await pad.locator('#rc-toggle').click();
	await both(1_000);
	await pad.locator('#rc-toggle').click(); // paused
	await pad.locator('#rc-msg-input').fill('Two minutes');
	await pad.locator('#rc-msg-send').click();
	await both(600);
	const box = async (sel: string) => (await pad.locator(sel).boundingBox())!;
	const [word, msg, time, top] = [await box('#rc-state-label'), await box('#rc-msg-preview'), await box('#remote-state-display'), await box('#rc-preview #top-bar')];
	expect(word.y + word.height).toBeLessThanOrEqual(msg.y + 1);
	expect(msg.y + msg.height).toBeLessThanOrEqual(time.y + 1);
	expect(time.y - (word.y + word.height)).toBeLessThan(msg.height + 30); // together, not apart
	expect(word.y - (top.y + top.height)).toBeGreaterThan(10); // not pinned under the top line
});

for (const [width, height] of [[390, 844], [667, 375]] as const) {
	test(`on a ${width}×${height} phone the gap under the pad's top bar matches the gap above it`, async ({ page }) => {
		await page.setViewportSize({ width, height });
		await visit(page, '/#remote=ABCDEF');
		const [code, prev] = [(await page.locator('#rc-code-input').boundingBox())!, (await page.locator('#rc-preview').boundingBox())!];
		expect(Math.abs(prev.y - (code.y + code.height) - code.y)).toBeLessThan(1);
	});
}
