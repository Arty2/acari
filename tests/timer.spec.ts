import { test, expect, open, digits, label, settle, menu } from './fixtures';

test('opens idle at the default duration, and asks for nothing off-site', async ({ page, offsite }) => {
	await open(page);
	await expect(digits(page)).toHaveText('10:00');
	await expect(digits(page)).toHaveClass(/s-idle/);
	await settle(page);
	expect(offsite).toEqual([]);
});

test('space starts and pauses; the count follows the clock', async ({ page }) => {
	await open(page, '#mins=25');
	await page.keyboard.press('Space');
	await page.clock.runFor(3000);
	await expect(digits(page)).toHaveText('24:57');
	await expect(digits(page)).toHaveClass(/s-run/);
	await page.keyboard.press('Space');
	await expect(label(page)).toHaveText('PAUSED');
	await page.clock.runFor(5000);
	await expect(digits(page)).toHaveText('24:57');
});

test('typed digits set the minutes, arrows adjust a running timer', async ({ page }) => {
	await open(page);
	await page.keyboard.type('7');
	await expect(page.locator('#key-buffer')).toContainText('7');
	await page.keyboard.press('Enter');
	await expect(digits(page)).toHaveText('07:00');
	await page.keyboard.press('Space');
	await page.keyboard.press('ArrowUp'); // +10
	await page.keyboard.press('ArrowLeft'); // +1
	await page.keyboard.press('ArrowDown'); // -5
	await page.clock.runFor(100);
	await expect(digits(page)).toHaveText('13:00');
});

test('warning colours at the two thresholds, then overtime counts up in red', async ({ page }) => {
	await open(page, '#mins=3');
	// A first visit queues one 10-minute slot, which would take over at zero.
	await page.keyboard.press('n');
	await page.locator('.qr-del').click();
	await page.locator('#next-set').click();
	await page.keyboard.press('Space');
	await page.clock.fastForward(61_000); // 1:59 left, under the 120 s default
	await expect(digits(page)).toHaveClass(/s-warn\b/);
	await page.clock.fastForward(60_000); // 0:59 left
	await expect(digits(page)).toHaveClass(/s-warn2/);
	await page.clock.fastForward(64_000); // 5 s over
	await expect(digits(page)).toHaveClass(/s-ot/);
	await expect(label(page)).toHaveText('OVERTIME');
	await expect(digits(page)).toHaveText('+00:05');
});

test('the queue loads and starts the next slot when time runs out', async ({ page }) => {
	await open(page, '#mins=1&label=Talk&next=Break>2|QA>5');
	await expect(page.locator('#session-label')).toHaveText('Talk');
	await expect(page.locator('.sq-queued')).toHaveText(['Break 02:00', 'QA 05:00']);
	await page.keyboard.press('Space');
	await page.clock.fastForward(62_000);
	await expect(page.locator('#session-label')).toHaveText('Break');
	await expect(page.locator('.sq-queued')).toHaveText(['QA 05:00']);
	await page.clock.fastForward(2_000);
	// Running, and already inside the 120 s default warning for a 2-minute slot.
	await expect(digits(page)).toHaveClass(/s-warn\b/);
	await expect(digits(page)).toHaveText('01:58');
	// The redraw loop survived the hand-over (it once stopped for good here).
	await page.clock.runFor(3_000);
	await expect(digits(page)).toHaveText('01:55');
});

test('enter in a modal saves the modal and leaves a running timer alone', async ({ page }) => {
	await open(page, '#mins=20&next=Break>5');
	await page.keyboard.press('Space');
	await page.clock.runFor(2_000);
	await page.keyboard.press('n');
	await page.locator('#queue-current-label').fill('Opening');
	await page.locator('#queue-current-label').press('Enter');
	await expect(page.locator('#session-label')).toHaveText('Opening');
	await page.keyboard.press('w');
	await page.locator('#warn1-input').press('Enter');
	await page.clock.runFor(1_000);
	await expect(digits(page)).toHaveText('19:57');
	await expect(digits(page)).toHaveClass(/s-run/);
});

test('ctrl+enter skips to the next queued slot', async ({ page }) => {
	await open(page, '#mins=25&next=Break>5');
	await page.keyboard.press('Space');
	await page.keyboard.press('Control+Enter');
	await expect(digits(page)).toHaveText('05:00');
	await expect(digits(page)).toHaveClass(/s-next/);
});

test('a time of day as the current session\'s length counts down to it; minutes or an empty box go back', async ({ page }) => {
	await open(page, '#mins=25', '2026-11-14T10:12:00');
	await page.keyboard.press('n');
	await expect(page.locator('#queue-current-len')).toHaveValue('25');
	await page.locator('#queue-current-len').fill('10:30'); // a colon: a time of day
	await page.locator('#queue-current-len').press('Enter');
	await page.clock.runFor(100);
	await expect(digits(page)).toHaveText('18:00');
	await expect(digits(page)).toHaveClass(/s-until|s-run/);
	await page.keyboard.press('n');
	await expect(page.locator('#queue-current-len')).toHaveValue('10:30'); // as it is now, without brackets
	await page.locator('#queue-current-len').fill('');
	await page.locator('#queue-current-len').press('Enter');
	await expect(digits(page)).toHaveText('25:00'); // the length it had
	await expect(digits(page)).toHaveClass(/s-idle/);
	await page.keyboard.press('n');
	await page.locator('#queue-current-len').fill('40');
	await page.locator('#queue-current-label').fill('Keynote');
	await page.locator('#queue-current-label').press('Enter');
	await expect(digits(page)).toHaveText('40:00');
	await expect(page.locator('#session-label')).toHaveText('Keynote');
	await page.keyboard.press('u'); // the target window is gone
	await expect(page.locator('.modal-overlay.open')).toHaveCount(0);
});

test('renaming the current session leaves a running count alone', async ({ page }) => {
	await open(page, '#mins=25');
	await page.keyboard.press('Space');
	await page.clock.runFor(3_000);
	await page.keyboard.press('n');
	await page.locator('#queue-current-label').fill('Talk');
	await page.locator('#queue-current-label').press('Enter');
	await page.clock.runFor(100);
	await expect(digits(page)).toHaveText('24:57');
	await expect(digits(page)).toHaveClass(/s-run/);
});

test('end resets to the starting duration', async ({ page }) => {
	await open(page, '#mins=4');
	await page.keyboard.press('Space');
	await page.clock.fastForward(10_000);
	await page.keyboard.press('End');
	await expect(digits(page)).toHaveText('04:00');
});

test('running past zero by hand hands over to the queue', async ({ page }) => {
	await open(page, '#mins=1&label=Talk&next=Break>5');
	await page.keyboard.press('Space');
	await page.clock.fastForward(30_000);
	await page.keyboard.press('ArrowRight'); // −1 min: 0:30 → −0:30
	await expect(page.locator('#session-label')).toHaveText('Break');
	await page.clock.runFor(2_000);
	await expect(digits(page)).toHaveText('04:58');
});

test('holding the sound button rings the theater bells without changing the setting', async ({ page }) => {
	await page.addInitScript(() => {
		const w = window as unknown as { crystal: number };
		w.crystal = 0;
		const start = OscillatorNode.prototype.start;
		OscillatorNode.prototype.start = function (when?: number) { if (this.frequency.value > 1500) w.crystal++; return start.call(this, when); };
	});
	await open(page);
	await menu(page);
	await page.locator('#btn-sound').hover();
	await page.mouse.down();
	await page.clock.runFor(1_100);
	await page.mouse.up();
	await page.clock.runFor(100);
	expect(await page.evaluate(() => (window as unknown as { crystal: number }).crystal)).toBeGreaterThan(0); // the theater bells
	await expect(page.locator('#btn-sound')).toHaveAttribute('aria-pressed', 'false');
	await page.locator('#btn-sound').click(); // a plain click still cycles
	await expect(page.locator('#btn-sound')).toHaveAttribute('aria-pressed', 'true');
});

test('the mouse wheel scrolls the manual instead of changing the timer', async ({ page }) => {
	await open(page);
	await page.keyboard.press('Space');
	await page.keyboard.press('Home');
	await page.locator('#manual').hover();
	await page.mouse.wheel(0, 600);
	await expect.poll(() => page.locator('#manual').evaluate((m) => m.scrollTop)).toBeGreaterThan(0);
	await page.keyboard.press('Escape');
	await expect(digits(page)).toHaveText('10:00');
});

test('out-of-range minutes in the URL are ignored', async ({ page }) => {
	await open(page, '#mins=Infinity&next=Talk>0.01|QA>1e9|Break>5.5');
	await expect(digits(page)).toHaveText('10:00');
	await expect(page.locator('.sq-queued')).toHaveText(['Break 05:00']);
});

test('the queue keeps counting down, and hands over, behind clock mode', async ({ page }) => {
	// Saved rather than ?next=, because a URL queue is never written back.
	await page.addInitScript(() => {
		if (!sessionStorage.getItem('seeded')) {
			localStorage.setItem('tick_prefs', JSON.stringify({ nextQueue: [{ label: 'Break', mins: 5 }] }));
			sessionStorage.setItem('seeded', '1');
		}
	});
	await open(page, '#mins=1&label=Talk');
	await page.keyboard.press('Space');
	await menu(page);
	await page.locator('#btn-clock-watch').click();
	await page.clock.fastForward(61_500); // overtime starts at −1 s
	await page.clock.runFor(100); // ... and the hand-over happens while the clock shows
	// Seen from outside the face: the hand-over saves the shortened queue.
	const queued = () => page.evaluate(() => JSON.parse(localStorage.getItem('tick_prefs')!).nextQueue.length);
	expect(await queued()).toBe(0);
	await expect(digits(page)).toHaveClass(/s-watch/);
	await page.clock.fastForward(3_000);
	await menu(page);
	await page.locator('#btn-clock-watch').click();
	await page.clock.runFor(100);
	await expect(page.locator('#session-label')).toHaveText('Break');
	await expect(digits(page)).toHaveText('04:57'); // Break began at 61 s, it's now 64 s
});

test('the queue under a running timer is not rebuilt every second', async ({ page }) => {
	await open(page, '#mins=20&next=Break>5');
	await page.keyboard.press('Space');
	const row = await page.locator('.sq-queued').elementHandle();
	await page.clock.runFor(3_000);
	expect(await row!.evaluate((el) => el.isConnected)).toBe(true);
	await page.locator('.sq-queued').click();
	await expect(page.locator('#next-modal')).toHaveClass(/open/);
	await expect(digits(page)).toHaveClass(/s-run/);
});

test('the session label survives starting over', async ({ page }) => {
	await open(page);
	await page.keyboard.press('n');
	await page.locator('#queue-current-label').fill('Panel');
	await page.locator('#next-set').click();
	await page.keyboard.press('Enter');
	await page.keyboard.press('End');
	await expect(page.locator('#session-label')).toHaveText('Panel');
});

test.describe('on a touch screen', () => {
	test.use({ hasTouch: true });
	test('tapping the queue opens it and leaves the timer running', async ({ page }) => {
		await open(page, '#mins=20&next=Break>5');
		await settle(page); // the menu opens on load; its backdrop would take the tap
		await page.locator('#timer-display').tap();
		await page.clock.runFor(500);
		await expect(digits(page)).toHaveClass(/s-run/);
		await page.locator('.sq-queued').tap();
		await page.clock.runFor(500);
		await expect(page.locator('#next-modal')).toHaveClass(/open/);
		await expect(digits(page)).toHaveClass(/s-run/);
	});
});

test('a session longer than 10 minutes warns 5 minutes before the end', async ({ page }) => {
	await open(page, '#mins=25&next=');
	await page.keyboard.press('Space');
	await page.clock.fastForward(19 * 60_000 + 59_000); // 5:01 left
	await page.clock.runFor(100);
	await expect(digits(page)).toHaveClass(/s-run/);
	await page.clock.runFor(1_000); // 5:00 left
	await expect(digits(page)).toHaveClass(/s-warn\b/);
});

test('a 10-minute session still warns 2 minutes before the end', async ({ page }) => {
	await open(page, '#mins=10');
	await page.keyboard.press('Space');
	await page.clock.fastForward(5 * 60_000 + 1_000); // 4:59 left
	await page.clock.runFor(100);
	await expect(digits(page)).toHaveClass(/s-run/);
	await page.clock.fastForward(3 * 60_000); // 1:59 left
	await page.clock.runFor(100);
	await expect(digits(page)).toHaveClass(/s-warn\b/);
});

test('a first warning set by hand replaces the automatic one; empty restores it', async ({ page }) => {
	await open(page, '#mins=25');
	await page.keyboard.press('w');
	await expect(page.locator('#warn1-input')).toHaveValue('');
	await page.locator('#warn1-input').fill('60');
	await page.locator('#warn2-input').fill('0');
	await page.locator('#warn1-input').press('Enter');
	await page.keyboard.press('Space');
	await page.clock.fastForward(23 * 60_000); // 2:00 left: past 5 min, not yet 60 s
	await page.clock.runFor(100);
	await expect(digits(page)).toHaveClass(/s-run/);
	await page.keyboard.press('Space'); // pause, then go back to automatic
	await page.keyboard.press('w');
	await page.locator('#warn1-input').fill('');
	await page.locator('#warn1-input').press('Enter');
	await page.keyboard.press('Space');
	await page.clock.runFor(1_100);
	await expect(digits(page)).toHaveClass(/s-warn\b/);
});

test('a target time more than 10 minutes away also warns at 5 minutes', async ({ page }) => {
	await open(page, '', '2026-11-14T10:12:00');
	await page.keyboard.press('n');
	await page.locator('#queue-current-len').fill('[10:30]');
	await page.locator('#queue-current-len').press('Enter');
	await page.clock.fastForward(13 * 60_000); // 10:25, 5:00 left
	await page.clock.runFor(100);
	await expect(digits(page)).toHaveClass(/s-warn\b/);
});

test('shortcuts work straight after a window is closed with Enter or Escape', async ({ page }) => {
	await open(page, '#mins=25');
	await page.keyboard.press('n');
	await page.keyboard.press('Enter'); // the queue window has the cursor; Enter saves
	await page.keyboard.press('Space');
	await expect(digits(page)).toHaveClass(/s-run/);
	await page.keyboard.press('w');
	await page.keyboard.press('Escape');
	await page.keyboard.press('Space');
	await expect(page.locator('#label-text')).toHaveText('PAUSED');
});

test('the menu has start (pause while running, greyed out in overtime), and prev and next for the queue', async ({ page }) => {
	await page.addInitScript(() => localStorage.setItem('tick_prefs', JSON.stringify({ nextQueue: [] })));
	await open(page, '#mins=7&next=Break>5');
	await menu(page);
	await expect(page.locator('#btn-q-prev')).toBeDisabled(); // nothing before
	await page.locator('#btn-start').click();
	await expect(digits(page)).toHaveClass(/s-run/);
	await menu(page);
	await expect(page.locator('#btn-start')).toHaveText('pause');
	await page.locator('#btn-q-next').click();
	await expect(page.locator('#session-label')).toHaveText('Break');
	await expect(digits(page)).toHaveText('05:00');
	await expect(page.locator('#btn-q-next')).toBeDisabled(); // the queue is empty
	await expect(page.locator('#btn-q-prev')).toBeEnabled();
	await page.locator('#btn-q-prev').click();
	await expect(digits(page)).toHaveText('07:00');
	await open(page, '#mins=1'); // no queue, so overtime stays
	await page.keyboard.press('Space');
	await page.clock.fastForward(62_000);
	await page.clock.runFor(1_000);
	await expect(digits(page)).toHaveClass(/s-ot/);
	await menu(page);
	await expect(page.locator('#btn-start')).toHaveText('pause');
	await expect(page.locator('#btn-start')).toBeDisabled();
});

test('leaving clock mode doesn\'t start a session that was loaded, reset or paused while the clock showed', async ({ page }) => {
	await open(page, '#mins=20&next=B>5');
	await page.keyboard.press('Space');
	await page.clock.runFor(2_000);
	await menu(page);
	await page.locator('#btn-clock-watch').click(); // clock on, count running
	await page.locator('#btn-q-next').click(); // B loads, waiting to start
	await page.locator('#btn-clock-watch').click(); // clock off
	await page.clock.runFor(3_000);
	await expect(digits(page)).toHaveText('05:00');
	await expect(digits(page)).toHaveClass(/s-next/);

	await page.keyboard.press('Space'); // B runs
	await page.clock.runFor(1_000);
	await menu(page);
	await page.locator('#btn-clock-watch').click();
	await page.keyboard.press('Escape'); // close the menu
	await page.keyboard.press('Space'); // pause, behind the clock
	await menu(page);
	await page.locator('#btn-clock-watch').click();
	await page.clock.runFor(3_000);
	await expect(digits(page)).toHaveClass(/s-pause/); // still paused
});

test('Escape on a countdown to a time goes back to the session\'s length', async ({ page }) => {
	await open(page, '#mins=25', '2026-11-14T10:12:00');
	await page.keyboard.press('n');
	await page.locator('#queue-current-len').fill('10:30');
	await page.locator('#queue-current-len').press('Enter');
	await page.clock.runFor(100);
	await expect(digits(page)).toHaveText('18:00');
	await page.keyboard.press('Escape');
	await expect(digits(page)).toHaveText('25:00'); // not frozen at 18:00
	await expect(digits(page)).toHaveClass(/s-idle/);
});

test('a loaded session says NEXT without its length, which the time under it shows; clock mode hides the session\'s name', async ({ page }) => {
	await open(page, '#mins=10&label=' + encodeURIComponent('10 min') + '&next=10');
	await page.keyboard.press('Space');
	await page.clock.runFor(1_000);
	await expect(page.locator('#session-label')).toHaveText('10 min');
	await menu(page);
	await page.locator('#btn-clock-watch').click();
	await expect(page.locator('#session-label')).toBeHidden(); // empty: the clock is the whole face
	await page.locator('#btn-clock-watch').click();
	await expect(page.locator('#session-label')).toHaveText('10 min'); // back with the timer
	await page.keyboard.press('Escape');
	await page.keyboard.press('Control+Enter'); // the next session, which has no name
	await expect(page.locator('#label-text')).toHaveText('▶ NEXT');
	await expect(digits(page)).toHaveText('10:00');
});

test('the menu\'s black (white in the light theme) covers the screen; set here, the menu button stays above it to take it off', async ({ page }) => {
	await open(page, '#mins=10');
	await menu(page);
	const black = page.locator('#btn-black');
	await expect(black).toHaveText('black');
	await black.click();
	await expect(page.locator('#blackout')).toBeVisible();
	await expect(black).toHaveAttribute('aria-pressed', 'true');
	await page.keyboard.press('Escape'); // the menu closes; the cover stays
	await expect(page.locator('#blackout')).toBeVisible();
	await page.locator('#btn-menu').click(); // above the cover
	await page.locator('#btn-black').click();
	await expect(page.locator('#blackout')).toBeHidden();
	await page.locator('#btn-theme').click();
	await expect(black).toHaveText('white');
});

test('with the screen covered from the menu, what the menu opens shows above the cover', async ({ page }) => {
	await open(page, '#mins=10');
	await menu(page);
	await page.locator('#btn-black').click();
	await page.locator('#btn-next').click(); // the queue window
	await expect(page.locator('#next-modal')).toHaveClass(/open/);
	const above = await page.evaluate(() => {
		const r = document.querySelector('#next-modal .modal-box')!.getBoundingClientRect();
		return document.elementFromPoint(r.left + r.width / 2, r.top + 10)?.closest('#next-modal') !== null;
	});
	expect(above).toBe(true);
	await page.locator('#next-cancel').click();
	await page.keyboard.press('PageUp'); // kiosk mode: the menu button stays, to take the cover off
	await expect(page.locator('#btn-menu')).toBeVisible();
});

test('a name typed in clock mode stays off the clock face, and is cut to 32 characters', async ({ page }) => {
	await open(page, '#mins=10');
	await menu(page);
	await page.locator('#btn-clock-watch').click();
	await page.keyboard.press('Escape');
	await page.keyboard.press('Backspace');
	await page.keyboard.type('N'.repeat(40));
	await page.keyboard.press('Enter');
	await expect(page.locator('#session-label')).toBeHidden();
	await menu(page);
	await page.locator('#btn-clock-watch').click();
	expect((await page.locator('#session-label').textContent())!.length).toBe(32);
});
