import { test, expect, open, digits, menu, visit, settle, together } from './fixtures';

// Queue notation: sessions separated by "|", each "name>length": minutes
// ("Break>5", "Break>5:00") or a time of day in brackets ("Wrap>[23:30]");
// "15" and "[23:30]" alone have no name.
const q = (s: string) => '&next=' + encodeURIComponent(s);
const rows = (page: import('@playwright/test').Page) => page.locator('.sq-queued');
// Every session's length, as the queue window shows it (a time of day without
// brackets there); the list on screen shows only three.
const lengths = async (page: import('@playwright/test').Page) => {
	await page.keyboard.press('Escape');
	await page.keyboard.press('n');
	const v = await page.locator('#queue-list .qr-row:not(.qr-ghost) .qr-mins').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
	await page.locator('#next-cancel').click();
	return v;
};

test('a pipe-separated queue reads, with commas and colons free in names', async ({ page }) => {
	await open(page, '#mins=20' + q('Break>5|Q&A, panel>10|Panel>[10:30]|15'), '2026-11-14T10:12:00');
	await expect(rows(page)).toHaveText(['Break 05:00', 'Q&A, panel 10:00', /^Panel\s\d\d:\d\d\s\[10:30\]$/]); // the list shows three
	expect(await lengths(page)).toEqual(['5', '10', '10:30', '15']); // the queue holds all four
});

test('a >HH:MM session counts down to that time of day when it loads', async ({ page }) => {
	await page.addInitScript(() => localStorage.setItem('tick_prefs', '{}'));
	await open(page, '#mins=1&label=Talk' + q('Panel>[10:30]'), '2026-11-14T10:12:00');
	await page.keyboard.press('Space');
	await page.clock.fastForward(61_500); // Talk runs out at 10:13:01
	await page.clock.runFor(100);
	await expect(page.locator('#session-label')).toHaveText('Panel');
	await expect(digits(page)).toHaveText(/^16:5\d$/); // 10:13:01 → 10:30
	await page.clock.fastForward(60_000);
	await page.clock.runFor(100);
	await expect(digits(page)).toHaveText(/^15:5\d$/); // and it runs
});

test('commas are part of a name, never a separator', async ({ page }) => {
	await open(page, '#mins=20' + q('Q&A, panel>10'));
	await expect(rows(page)).toHaveText(['Q&A, panel 10:00']);
	await open(page, '#mins=20&next=Break>5,QA>10'); // one session, named "Break>5,QA"
	await expect(rows(page)).toHaveText(['Break>5,QA 10:00']);
});

test('share writes the queue with pipes, and a "|" in a name survives the trip', async ({ page, context }) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	await open(page, '#mins=20' + q('Break>5|Panel>[10:30]'), '2026-11-14T10:12:00');
	await page.keyboard.press('n');
	await page.locator('.qr-label').first().fill('A|B');
	await page.locator('#next-set').click();
	await menu(page);
	await page.locator('#btn-share').click();
	const url = await page.evaluate(() => navigator.clipboard.readText());
	expect(new URLSearchParams(new URL(url).hash.slice(1)).get('next')).toBe('A\\|B>5|Panel>[10:30]');
	const other = await context.newPage();
	await visit(other, url);
	await expect(rows(other)).toHaveText(['A|B 05:00', /^Panel\s\d\d:\d\d\s\[10:30\]$/]);
});

test('the queue window takes a time of day in the minutes box, written with a colon, brackets optional', async ({ page }) => {
	await open(page, '#mins=20' + q('Break>5'), '2026-11-14T10:12:00');
	await page.keyboard.press('n');
	await page.locator('.qr-label').first().fill('Lunch');
	await page.locator('.qr-mins').first().fill('12:30');
	await page.locator('#next-set').click();
	await expect(rows(page)).toHaveText([/^Lunch\s2:1[78]:\d\d\s\[12:30\]$/]);
	await page.keyboard.press('n');
	await expect(page.locator('.qr-mins').first()).toHaveValue('12:30'); // shown without brackets
	await page.locator('.qr-mins').first().fill('[12:45]'); // brackets still read
	await page.locator('#next-set').click();
	await expect(rows(page)).toHaveText([/^Lunch\s2:3[23]:\d\d\s\[12:45\]$/]); // the list on screen keeps them
});

test("the remote's queue box writes and reads the same notation", async ({ page, context }) => {
	await open(page, '#mins=20' + q('Break>5|Panel>[10:30]'), '2026-11-14T10:12:00');
	await menu(page);
	await page.locator('#btn-remote').click();
	const code = (await page.locator('#remote-code-display').inputValue()).trim();
	const pad = await context.newPage();
	await visit(pad, '/#remote=' + code);
	await pad.clock.runFor(200);
	const box = pad.locator('#rc-queue-input');
	await expect(box).toHaveValue('Break>5|Panel>[10:30]');
	await expect(pad.locator('#rc-queue-display .rc-q-row')).toHaveText(['Break 05:00', /^Panel\s\d\d:\d\d\s\[10:30\]$/]);
	await box.fill('Wrap>[11:00]|QA>10');
	await box.press('Enter');
	await expect(rows(page)).toHaveText([/^Wrap\s\d\d:\d\d\s\[11:00\]$/, 'QA 10:00']);
});

test('in the list: the name, the icon, the time; a time of day has a triangle with a bar, the time left, then the target in brackets', async ({ page, context }) => {
	await open(page, '#mins=20' + q('Break>5|Q&A>15|Wrap>[10:30]|7'), '2026-11-14T10:12:00');
	const [length, timed] = [rows(page).nth(0), rows(page).nth(2)];
	await expect(rows(page)).toHaveText(['Break 05:00', 'Q&A 15:00', /^Wrap\s1[78]:\d\d\s\[10:30\]$/]);
	// Three sessions are listed; an ellipsis under the icons stands for the rest.
	const more = page.locator('.sq-more');
	await expect(more).toHaveText('\u2026');
	const mb = (await more.boundingBox())!;
	expect(Math.abs(mb.x + mb.width / 2 - page.viewportSize()!.width / 2)).toBeLessThan(2);
	expect(mb.y).toBeGreaterThan((await rows(page).nth(2).boundingBox())!.y);
	await expect(length.locator('.ico')).toHaveClass(/ico-play/);
	await expect(timed.locator('.ico')).toHaveClass(/ico-target/);
	// Left to right in a row: the name, then the icon, the time, and the target.
	const order = await timed.evaluate((row) => [...row.querySelectorAll('.q-name, .ico, .q-left')].map((n) => [n.className, Math.round(n.getBoundingClientRect().left)] as const));
	expect(order.map((o) => o[0])).toEqual(['q-name', 'ico ico-target', 'q-left']);
	expect(order.map((o) => o[1])).toEqual([...order.map((o) => o[1])].sort((a, b) => a - b));
	// Every icon stands in one column in the middle of the page, under a
	// centred NEXT; names end against the icons, whatever their lengths.
	const boxes = (sel: string) => page.locator(sel).evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, mid: (r.left + r.right) / 2 }; }));
	const width = page.viewportSize()!.width;
	const icons = await boxes('.sq-queued .ico');
	expect(icons).toHaveLength(3);
	for (const i of icons) expect(Math.abs(i.mid - width / 2)).toBeLessThan(1);
	const names = (await boxes('.sq-queued .q-name')).slice(0, 3);
	expect(Math.max(...names.map((n) => n.right)) - Math.min(...names.map((n) => n.right))).toBeLessThan(0.5); // right-aligned
	expect(new Set(names.map((n) => Math.round(n.left))).size).toBe(3); // so their starts differ
	expect(names[0].right).toBeLessThan(icons[0].left);
	const times = await boxes('.sq-queued .q-rest');
	expect(Math.max(...times.map((t) => t.left)) - Math.min(...times.map((t) => t.left))).toBeLessThan(4); // times start after the icons
	const head = await page.locator('.sq-next-header').evaluate((h) => { const r = document.createRange(); r.selectNodeContents(h); const b = r.getBoundingClientRect(); return (b.left + b.right) / 2; });
	// (The heading's letter-spacing trails its last letter, so its ink sits a hair left of centre.)
	expect(Math.abs(head - width / 2)).toBeLessThan(2);
	// The space either side of the list still starts and pauses the timer.
	await settle(page); // the menu closes itself; a click while it is open only closes it
	await page.mouse.click(120, (await rows(page).first().boundingBox())!.y + 4);
	await expect(digits(page)).toHaveClass(/s-run/);
	await expect(page.locator('#next-modal')).not.toHaveClass(/open/);
	await rows(page).first().locator('.q-name').click(); // the words open the queue
	await expect(page.locator('#next-modal')).toHaveClass(/open/);
	await page.locator('#next-cancel').click();
	// The same triangle as the menu's queue button, level with the figures beside it.
	await menu(page);
	const shape = (sel: string) => page.locator(sel).first().evaluate((i) => getComputedStyle(i).clipPath);
	expect(await shape('.sq-queued .ico-play')).toBe(await shape('#btn-next .ico-play'));
	const m = await length.evaluate((row) => {
		const ico = row.querySelector('.ico')!.getBoundingClientRect();
		const probe = document.createElement('span');
		probe.style.cssText = 'display:inline-block;width:0;height:1cap;vertical-align:baseline';
		row.querySelector('.q-rest')!.append(probe);
		const cap = probe.getBoundingClientRect();
		probe.remove();
		return Math.abs((ico.top + ico.bottom) / 2 - (cap.top + cap.bottom) / 2);
	});
	expect(m).toBeLessThan(0.5);

	// The time left moves with the clock, without the row being rebuilt.
	await timed.evaluate((row) => ((row as unknown as { mark: number }).mark = 1));
	await page.clock.runFor(60_000);
	await expect(timed).toHaveText(/^Wrap\s1[67]:\d\d\s\[10:30\]$/);
	expect(await timed.evaluate((row) => (row as unknown as { mark?: number }).mark)).toBe(1);
	expect(await lengths(page)).toEqual(['5', '15', '10:30', '7']);

	// The pad lists it the same way.
	await menu(page);
	await page.locator('#btn-remote').click();
	const code = (await page.locator('#remote-code-display').inputValue()).trim();
	const pad = await context.newPage();
	await visit(pad, '/#remote=' + code);
	await pad.clock.runFor(200);
	await expect(pad.locator('.rc-q-row').nth(2)).toHaveText(/^Wrap\s1[67]:\d\d\s\[10:30\]$/);
	await expect(pad.locator('.rc-q-row')).toHaveCount(3);
	await expect(pad.locator('.rc-q-more')).toHaveText('\u2026');
	await expect(pad.locator('.rc-q-row').nth(2).locator('.ico')).toHaveClass(/ico-target/);
	const padIcons = await pad.locator('.rc-q-row .ico').evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return (r.left + r.right) / 2; }));
	const frame = (await pad.locator('#rc-preview').boundingBox())!;
	for (const mid of padIcons) expect(Math.abs(mid - (frame.x + frame.width / 2))).toBeLessThan(1); // the middle of the preview
});

test('the length follows the last ">": minutes, minutes:seconds, or a time of day in brackets; names keep colons, "@" and ">"', async ({ page }) => {
	await open(page, '#mins=20' + q('Q&A: part 2>15|me@example>5:00|a>b>90|Long>7:40|[10:30]|7|12'), '2026-11-14T10:12:00');
	await expect(rows(page)).toHaveText(['Q&A: part 2 15:00', 'me@example 05:00', 'a>b 90:00']);
	expect(await lengths(page)).toEqual(['15', '5', '90', '8', '10:30', '7', '12']);
});

test.describe('on a narrow screen', () => {
	test.use({ viewport: { width: 320, height: 568 } });
	test('a long session name is cut with an ellipsis, on one line, on the kiosk and the pad', async ({ page, context }) => {
		const name = 'An extraordinarily long session';
		await open(page, '#mins=20&label=' + encodeURIComponent(name) + q('Another extraordinarily long name>5'));
		const cut = (loc: import('@playwright/test').Locator) => loc.evaluate((el) => {
			const s = getComputedStyle(el);
			return { cut: el.scrollWidth > el.clientWidth, lines: Math.round(el.getBoundingClientRect().height / parseFloat(s.lineHeight) || 1), right: el.getBoundingClientRect().right, overflow: s.textOverflow, wrap: s.whiteSpace };
		});
		for (const loc of [page.locator('#session-label'), rows(page).first().locator('.q-name')]) {
			const m = await cut(loc);
			expect(m.overflow).toBe('ellipsis');
			expect(m.wrap).toBe('nowrap');
			expect(m.cut).toBe(true); // too long for 320 px, and cut
			expect(m.right).toBeLessThanOrEqual(320);
		}
		// The icon and the time are never the part that is cut.
		const rest = (await rows(page).first().locator('.q-rest').boundingBox())!;
		await expect(rows(page).first().locator('.q-rest')).toHaveText('05:00');
		expect(rest.x + rest.width).toBeLessThanOrEqual(320);
		await menu(page);
		await page.locator('#btn-remote').click();
		const code = (await page.locator('#remote-code-display').inputValue()).trim();
		const pad = await context.newPage();
		await pad.setViewportSize({ width: 320, height: 568 });
		await visit(pad, '/#remote=' + code);
		await pad.clock.runFor(200);
		const frame = (await pad.locator('#rc-preview').boundingBox())!;
		for (const loc of [pad.locator('#remote-label-display'), pad.locator('.rc-q-row').first().locator('.q-name')]) {
			await expect(loc).toContainText('extraordinarily');
			const m = await cut(loc);
			expect(m.overflow).toBe('ellipsis');
			expect(m.right).toBeLessThanOrEqual(frame.x + frame.width); // inside the frame
		}
	});
});

test('the queue window ends with an empty row; typing in it makes a session and opens another; empty rows are dropped', async ({ page }) => {
	await open(page, '#mins=20' + q('Break>5'));
	await page.keyboard.press('n');
	await expect(page.locator('#queue-add')).toHaveCount(0); // no Add button
	await expect(page.locator('#next-set')).toHaveText('OK');
	await expect(page.locator('.qw-head')).toHaveText(['Current session', 'Next sessions']);
	const ghost = page.locator('#queue-list .qr-ghost');
	await expect(ghost).toHaveCount(1);
	await expect(page.locator('#queue-list .qr-row').last()).toHaveClass(/qr-ghost/);
	await expect(ghost.locator('.qr-del')).toHaveCount(0); // nothing to remove yet
	await expect(ghost.locator('.qr-label')).toHaveAttribute('placeholder', 'Name');

	await ghost.locator('.qr-label').fill('QA');
	await expect(page.locator('#queue-list .qr-row')).toHaveCount(3); // Break, QA, and a new empty row
	await expect(page.locator('#queue-list .qr-row').nth(1)).not.toHaveClass(/qr-ghost/);
	await expect(page.locator('#queue-list .qr-row').nth(1).locator('.qr-del')).toHaveCount(1);
	await expect(page.locator('#queue-list .qr-ghost')).toHaveCount(1);
	await expect(page.locator('#queue-list .qr-row').nth(1).locator('.qr-label')).toBeFocused(); // typing goes on there

	await page.locator('#queue-list .qr-ghost .qr-mins').fill('7');
	await page.locator('#queue-list .qr-row').nth(2).locator('.qr-mins').fill(''); // emptied again: dropped
	await page.locator('#next-set').click();
	await expect(page.locator('.sq-queued')).toHaveText(['Break 05:00', 'QA 10:00']); // a name alone gets 10 minutes
});

test('the name, length and warnings fields span the width of the buttons; handle and × sit in the side padding; the headings start with the fields', async ({ page }) => {
	await open(page, '#mins=20' + q('Break>5'));
	await page.keyboard.press('n');
	const box = async (sel: string) => (await page.locator(sel).first().boundingBox())!;
	const [curName, curLen, curWarn, name, len, warn, cancel, ok, handle, del] = await Promise.all(
		['#queue-current-label', '#queue-current-len', '#queue-current-warn', '#queue-list .qr-label', '#queue-list .qr-mins', '#queue-list .qr-warn',
			'#next-cancel', '#next-set', '#queue-list .qr-handle', '#queue-list .qr-del'].map(box)
	);
	for (const n of [curName, name]) expect(Math.abs(n.x - cancel.x)).toBeLessThan(1);
	for (const w of [curWarn, warn]) expect(Math.abs(w.x + w.width - (ok.x + ok.width))).toBeLessThan(1);
	// Length and warnings in the same columns, above and below.
	expect(Math.abs(curLen.x - len.x)).toBeLessThan(1);
	expect(Math.abs(curWarn.x - warn.x)).toBeLessThan(1);
	expect(handle.x + handle.width).toBeLessThanOrEqual(name.x);
	expect(del.x).toBeGreaterThanOrEqual(warn.x + warn.width);
	const modal = await box('#next-modal .modal-box');
	expect(handle.x).toBeGreaterThanOrEqual(modal.x);
	expect(del.x + del.width).toBeLessThanOrEqual(modal.x + modal.width);
	const heads = await page.locator('.qw-head').evaluateAll((hs) => hs.map((h) => {
		const r = document.createRange(); r.selectNodeContents(h); return r.getBoundingClientRect().left;
	}));
	for (const x of heads) expect(Math.abs(x - name.x)).toBeLessThan(1);
	await expect(page.locator('#queue-list .qr-row').first()).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
});

for (const [width, height] of [[1280, 720], [390, 640]] as const) {
	test(`many sessions scroll inside the window, which stays on a ${width}×${height} screen with its buttons in view`, async ({ page }) => {
		await page.setViewportSize({ width, height });
		await open(page, '#mins=20' + q(Array.from({ length: 30 }, (_, i) => `S${i}>${i + 1}`).join('|')));
		await page.keyboard.press('n');
		const modal = (await page.locator('#next-modal .modal-box').boundingBox())!;
		expect(modal.y).toBeGreaterThanOrEqual(0);
		expect(modal.y + modal.height).toBeLessThanOrEqual(height);
		await expect(page.locator('#next-set')).toBeInViewport();
		await expect(page.locator('#queue-current-label')).toBeInViewport();
		const list = page.locator('#queue-list');
		expect(await list.evaluate((l) => l.scrollHeight > l.clientHeight)).toBe(true); // it scrolls
		await page.locator('#queue-list .qr-ghost .qr-label').scrollIntoViewIfNeeded();
		await expect(page.locator('#queue-list .qr-ghost .qr-label')).toBeInViewport(); // the empty row is reachable
		await expect(page.locator('#next-set')).toBeInViewport(); // and the buttons didn't scroll away
	});
}
test('after a row is emptied, × still removes the row it is on', async ({ page }) => {
	await open(page, '#mins=20' + q('A>5|B>10|C>15'));
	await page.keyboard.press('n');
	const row = (i: number) => page.locator('#queue-list .qr-row').nth(i);
	await row(0).locator('.qr-label').fill('');
	await row(0).locator('.qr-mins').fill('');
	await row(1).locator('.qr-del').click(); // B
	expect(await page.locator('#queue-list .qr-row:not(.qr-ghost) .qr-label').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value))).toEqual(['', 'C']);
	await page.locator('#next-set').click();
	await expect(page.locator('.sq-queued')).toHaveText(['C 15:00']); // the emptied A is dropped
});

test('a length that can\'t be read keeps the window open and leaves a countdown to a time running', async ({ page }) => {
	await open(page, '#mins=20', '2026-11-14T10:12:00');
	await page.keyboard.press('n');
	await page.locator('#queue-current-len').fill('10:30');
	await page.locator('#next-set').click();
	await expect(page.locator('#timer-display')).toHaveClass(/s-until|s-run/);
	await page.keyboard.press('n');
	await page.locator('#queue-current-len').fill('1000'); // a typo: more than 999 minutes
	await page.locator('#next-set').click();
	await expect(page.locator('#next-modal')).toHaveClass(/open/); // still open...
	await expect(page.locator('#queue-current-len')).toHaveClass(/bad/); // ...saying which box
	await page.locator('#next-cancel').click();
	await expect(page.locator('#timer-display')).toHaveClass(/s-until|s-run/); // the countdown carries on
	await page.keyboard.press('n');
	await page.locator('#queue-current-len').fill('10.45'); // a time written with a dot
	await page.locator('#next-set').click();
	await page.keyboard.press('n');
	await expect(page.locator('#queue-current-len')).toHaveValue('10:45');
});

test('a row dragged down lands where the line shows: just above the row it is dropped on', async ({ page }) => {
	await open(page, '#mins=20' + q('A>1|B>2|C>3|D>4'));
	await page.keyboard.press('n');
	const row = (i: number) => page.locator('#queue-list .qr-row').nth(i);
	await row(0).locator('.qr-handle').dragTo(row(2));
	const names = await page.locator('#queue-list .qr-row:not(.qr-ghost) .qr-label').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
	expect(names).toEqual(['B', 'A', 'C', 'D']);
	await row(3).locator('.qr-handle').dragTo(row(0)); // and up: D above B
	const again = await page.locator('#queue-list .qr-row:not(.qr-ghost) .qr-label').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
	expect(again).toEqual(['D', 'B', 'A', 'C']);
});

test('on a touch screen a swipe on a row scrolls the list; only the handle drags', async ({ page }) => {
	await open(page, '#mins=20' + q('A>1|B>2'));
	await page.keyboard.press('n');
	await expect(page.locator('#queue-list .qr-row').first()).toHaveCSS('touch-action', 'auto');
	await expect(page.locator('#queue-list .qr-handle').first()).toHaveCSS('touch-action', 'none');
});

test('a session\'s length that can\'t be read is outlined, and OK waits for it; × and dragging keep it as typed', async ({ page }) => {
	await open(page, '#mins=20' + q('A>1|B>2|C>3'));
	await page.keyboard.press('n');
	const len = (i: number) => page.locator('#queue-list .qr-row').nth(i).locator('.qr-mins');
	await len(1).fill('12:75');
	await page.locator('#queue-list .qr-row').nth(2).locator('.qr-del').click(); // the list is rebuilt
	await expect(len(1)).toHaveValue('12:75'); // not turned into 12
	await page.locator('#next-set').click();
	await expect(page.locator('#next-modal')).toHaveClass(/open/);
	await expect(len(1)).toHaveClass(/bad/);
	await len(1).fill('12');
	await expect(len(1)).not.toHaveClass(/bad/);
	await page.locator('#next-set').click();
	await expect(page.locator('.sq-queued')).toHaveText(['A 01:00', 'B 12:00']);
});

test('OK with nothing edited doesn\'t save a share link\'s name and queue over the device\'s own', async ({ page }) => {
	await page.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('tick_prefs', JSON.stringify({ customLabel: 'Mine', nextQueue: [{ label: 'Own', mins: 3 }] })); } });
	await open(page, '#mins=20&label=Guest' + q('X>5'));
	await page.keyboard.press('n');
	await page.locator('#queue-current-len').fill('30'); // only the length
	await page.locator('#next-set').click();
	const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('tick_prefs') ?? '{}'));
	expect(saved.customLabel).toBe('Mine');
	expect(saved.nextQueue).toEqual([{ label: 'Own', mins: 3 }]);
});

test('a name from a link is cut to 32 characters, like any other', async ({ page }) => {
	await open(page, '#mins=20&label=' + 'N'.repeat(40));
	expect((await page.locator('#session-label').textContent())!.length).toBe(32);
});

test('text dragged from one field to another moves no row', async ({ page }) => {
	await open(page, '#mins=20' + q('A>1|B>2|C>3'));
	await page.keyboard.press('n');
	const row = (i: number) => page.locator('#queue-list .qr-row').nth(i);
	await row(0).locator('.qr-label').dispatchEvent('dragstart'); // a drag starting in a field
	await row(2).dispatchEvent('drop');
	const names = await page.locator('#queue-list .qr-row:not(.qr-ghost) .qr-label').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
	expect(names).toEqual(['A', 'B', 'C']);
});

// A session's own warnings: "!" after its length, written as lengths are,
// minutes or minutes:seconds; the first, then the second after a comma.
test('a session\'s own warnings are written after "!", shown in the window, and written back the same', async ({ page, context }) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	await open(page, '#mins=20' + q('Talk>45!5,1|Break>5|Panel>[10:30]!,0:30|Typo>5!x'), '2026-11-14T10:12:00');
	await page.keyboard.press('n');
	const warns = await page.locator('#queue-list .qr-row:not(.qr-ghost) .qr-warn').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
	expect(warns).toEqual(['5, 1', '', ', 0:30', '']); // a typo costs the warnings, not the session
	await page.locator('#next-cancel').click();
	await menu(page);
	await page.locator('#btn-share').click();
	const url = await page.evaluate(() => navigator.clipboard.readText());
	expect(new URLSearchParams(new URL(url).hash.slice(1)).get('next')).toBe('Talk>45!5,1|Break>5|Panel>[10:30]!,0:30|Typo>5');
});

test('a queued session warns at its own points; the one after it, at those set with W', async ({ page }) => {
	await open(page, '#mins=1' + q('Talk>20!3,0:30|Break>20'));
	await page.keyboard.press('Space');
	await page.clock.fastForward(61_000); // Talk loads and starts
	await page.clock.runFor(100);
	await expect(page.locator('#session-label')).toHaveText('Talk');
	await page.clock.fastForward(15 * 60_000 + 1_000); // 4:59 left: past the automatic 5 minutes
	await page.clock.runFor(100);
	await expect(digits(page)).toHaveClass(/s-run/);
	await page.clock.fastForward(2 * 60_000); // 2:59 left
	await page.clock.runFor(100);
	await expect(digits(page)).toHaveClass(/s-warn\b/);
	await page.clock.fastForward(2 * 60_000); // 0:59 left: past the usual second warning
	await page.clock.runFor(100);
	await expect(digits(page)).toHaveClass(/s-warn\b/);
	await page.clock.fastForward(30_000); // 0:29 left
	await page.clock.runFor(100);
	await expect(digits(page)).toHaveClass(/s-warn2/);
	await page.clock.fastForward(30_000); // Break loads and starts
	await page.clock.runFor(100);
	await expect(page.locator('#session-label')).toHaveText('Break');
	await page.clock.fastForward(15 * 60_000 + 1_000); // 4:59 left
	await page.clock.runFor(100);
	await expect(digits(page)).toHaveClass(/s-warn\b/);
});

test('the current session\'s warnings are set in the queue window; ones that can\'t be read are outlined, and OK waits', async ({ page }) => {
	await open(page, '#mins=20');
	await page.keyboard.press('n');
	const warn = page.locator('#queue-current-warn');
	await expect(warn).toHaveValue('');
	await warn.fill('7 min');
	await warn.press('Enter');
	await expect(page.locator('#next-modal')).toHaveClass(/open/);
	await expect(warn).toHaveClass(/bad/);
	await warn.fill('7, 0');
	await warn.press('Enter');
	await expect(page.locator('#next-modal')).not.toHaveClass(/open/);
	await page.keyboard.press('Space');
	await page.clock.fastForward(12 * 60_000 + 1_000); // 7:59 left
	await page.clock.runFor(100);
	await expect(digits(page)).toHaveClass(/s-run/);
	await page.clock.fastForward(60_000); // 6:59 left
	await page.clock.runFor(100);
	await expect(digits(page)).toHaveClass(/s-warn\b/);
	await page.clock.fastForward(6 * 60_000); // 0:59 left; the second is off
	await page.clock.runFor(100);
	await expect(digits(page)).toHaveClass(/s-warn\b/);
	await page.keyboard.press('n');
	await expect(warn).toHaveValue('7, 0');
});

test('a remote pad sends warnings with the queue, and shows them in its queue window', async ({ page, context }) => {
	await open(page, '#mins=20');
	await menu(page);
	await page.locator('#btn-remote').click();
	const code = (await page.locator('#remote-code-display').inputValue()).trim();
	const pad = await context.newPage();
	await visit(pad, '/#remote=' + code);
	await pad.clock.runFor(200);
	const box = pad.locator('#rc-queue-input');
	await box.fill('Talk>20!3|Break>5');
	await box.press('Enter');
	await page.clock.runFor(200);
	await pad.clock.runFor(200);
	await expect(box).toHaveValue('Talk>20!3|Break>5'); // back from the kiosk as it was sent
	await pad.locator('#rc-queue-open').click();
	await expect(pad.locator('#queue-list .qr-row').first().locator('.qr-warn')).toHaveValue('3');
	await expect(pad.locator('#queue-current-warn')).toHaveValue('');
	await pad.locator('#next-cancel').click();
});

// Running late or early: the schedule's projected end against the one planned
// when the first session started. Edits move the plan; pauses, overtime and
// leaving early move the schedule.
test('the top line says how late or early the schedule runs; edits to it don\'t count; not in kiosk mode', async ({ page }) => {
	const drift = page.locator('#drift');
	await page.addInitScript(() => localStorage.setItem('tick_prefs', '{"nextQueue":[]}')); // no queue at all
	await open(page, '#mins=5');
	await page.keyboard.press('Space');
	await page.clock.runFor(1_100);
	await expect(drift).toBeHidden(); // one session, no schedule: its overtime says it all
	await open(page, '#mins=5' + q('B>5|C>5'));
	await expect(drift).toBeHidden(); // not started: nothing planned
	await page.keyboard.press('Space');
	await page.clock.runFor(1_100);
	await expect(drift).toBeHidden(); // less than a minute either way says nothing
	await page.keyboard.press('Space'); // pause for two minutes
	await page.clock.fastForward(120_000);
	await page.clock.runFor(100);
	await expect(drift).toHaveText('+2 min late'); // whole minutes, rounded down
	await expect(drift).toHaveClass('late');
	await page.keyboard.press('n'); // a session added is a new plan, not lateness
	await page.locator('#queue-list .qr-ghost .qr-label').fill('D');
	await page.locator('#next-set').click();
	await page.clock.runFor(1_000);
	await expect(drift).toHaveText('+2 min late');
	await page.keyboard.press('Control+Enter'); // B now, with about 5 minutes of A unused
	await page.keyboard.press('Space');
	await page.clock.runFor(1_000);
	await expect(drift).toHaveText('\u22122 min early'); // 2:59
	await expect(drift).toHaveClass('early');
	await page.keyboard.press('PageUp'); // kiosk mode: the audience's screen
	await expect(drift).toBeHidden();
	await page.keyboard.press('PageUp');
	await page.keyboard.press('End'); // reset: the plan goes too
	await expect(drift).toBeHidden();
});

test('a remote pad shows how late or early the schedule runs, by the kiosk\'s plan', async ({ page, context }) => {
	await open(page, '#mins=5' + q('B>5'));
	await menu(page);
	await page.locator('#btn-remote').click();
	const code = (await page.locator('#remote-code-display').inputValue()).trim();
	const pad = await context.newPage();
	await visit(pad, '/#remote=' + code);
	await pad.clock.runFor(200);
	await expect(pad.locator('#rc-drift')).toBeHidden();
	await pad.locator('#rc-toggle').click(); // start
	await page.clock.runFor(500);
	await pad.clock.runFor(500);
	await expect(pad.locator('#rc-drift')).toBeHidden(); // under a minute
	await pad.locator('#rc-toggle').click(); // pause
	await together(pad, 65_000);
	await expect(pad.locator('#rc-drift')).toHaveText('+1 min late');
	await expect(pad.locator('#rc-drift')).toHaveClass('late');
});

test('Prev puts the current session back in the queue with its own warnings', async ({ page }) => {
	await open(page, '#mins=5' + q('A>20!3'));
	await page.keyboard.press('Control+Enter'); // A, warning at 3 minutes
	await menu(page);
	await page.locator('#btn-q-prev').click(); // back to the 5 minutes; A first in the queue again
	await page.keyboard.press('Escape');
	await page.keyboard.press('n');
	await expect(page.locator('#queue-current-warn')).toHaveValue('');
	await expect(page.locator('#queue-list .qr-row').first().locator('.qr-warn')).toHaveValue('3');
});

test('once the timer starts, the version fades and the lateness takes its place in the middle of the top line', async ({ page }) => {
	await open(page, '#mins=5' + q('B>5'));
	const version = page.locator('#app-version');
	await expect(version).toHaveCSS('opacity', '1');
	await page.keyboard.press('Space');
	await page.clock.runFor(1_100);
	await expect(version).toHaveCSS('opacity', '0');
	await page.keyboard.press('Space'); // a pause, to be a minute late and show it
	await page.clock.fastForward(61_000);
	await page.clock.runFor(1_100);
	await expect(page.locator('#drift')).toHaveText('+1 min late');
	const [v, d] = await Promise.all([version, page.locator('#drift')].map(async (l) => (await l.boundingBox())!));
	expect(Math.abs(v.x + v.width / 2 - (d.x + d.width / 2))).toBeLessThan(1); // both centred on the screen
	await page.keyboard.press('End');
	await expect(version).toHaveCSS('opacity', '1');
});

test('a time of day still queued once it has passed doesn\'t make the schedule a day late', async ({ page }) => {
	await open(page, '#mins=30' + q('Panel>[14:30]'), '2026-11-14T14:00:00');
	await page.keyboard.press('Space'); // planned to end at 14:30
	await page.clock.fastForward(60_000);
	await page.keyboard.press('Space'); // paused at 14:01 with 29 minutes left
	await page.clock.fastForward(31 * 60_000); // 14:32: [14:30] is behind us, still queued
	await page.clock.runFor(1_100);
	await expect(page.locator('#drift')).toHaveText(/^\+3[01] min late$/); // ends 15:01, not tomorrow
});

test('a time of day set in the queue window with new sessions starts no lateness', async ({ page }) => {
	await open(page, '#mins=20' + q('A>5'));
	await page.keyboard.press('n');
	await page.locator('#queue-current-len').fill('14:30'); // starts the countdown, and the plan
	await page.locator('#queue-list .qr-ghost .qr-label').fill('B');
	await page.locator('#queue-list .qr-row').nth(1).locator('.qr-mins').fill('25');
	await page.locator('#next-set').click();
	await page.clock.runFor(1_100);
	await expect(digits(page)).toHaveText(/^4H\s?17:5\d$/); // to 14:30
	await expect(page.locator('#drift')).toBeHidden(); // B is in the plan, not late
});

for (const [width, height, inside] of [[1280, 720, false], [390, 844, true]] as const) {
	test(`on a ${width} px pad the lateness is centred over the preview${inside ? ', in its top line' : ''}`, async ({ page, context }) => {
		await open(page, '#mins=5' + q('B>5'));
		await menu(page);
		await page.locator('#btn-remote').click();
		const code = (await page.locator('#remote-code-display').inputValue()).trim();
		const pad = await context.newPage();
		await pad.setViewportSize({ width, height });
		await visit(pad, '/#remote=' + code);
		await pad.clock.runFor(200);
		await pad.locator('#rc-toggle').click();
		await together(pad, 1_000);
		await pad.locator('#rc-toggle').click(); // paused a minute
		await together(pad, 61_000);
		const drift = pad.locator('#rc-drift');
		await expect(drift).toHaveText('+1 min late');
		await (inside ? expect(drift.locator('.d-word')).toBeHidden() : expect(drift.locator('.d-word')).toBeVisible()); // a phone: the minutes only
		const [d, p] = await Promise.all([drift, pad.locator('#rc-preview')].map(async (l) => (await l.boundingBox())!));
		expect(Math.abs(d.x + d.width / 2 - (p.x + p.width / 2))).toBeLessThan(1.5);
		expect(d.y + d.height <= p.y).toBe(!inside); // above the frame, or within it
	});
}
