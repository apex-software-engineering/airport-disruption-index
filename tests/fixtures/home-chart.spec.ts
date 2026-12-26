import { expect, test, type Page } from '@playwright/test';

import { addDays } from '@/lib/index/time';

import {
	LONG_HISTORY,
	LONG_HISTORY_DAYS,
	longHistoryPrints,
	MISSING_DAYS_AGO,
	SUSPENDED_ONLY,
	yesterday,
} from './scenarios';

/** e.g. "(Nov 20, 7:00 PM – Nov 21, 7:00 PM EST)", a UTC day in New York time. */
const LOCAL_DAY =
	/^\([A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d{2}\s[AP]M – [A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d{2}\s[AP]M E[SD]T\)$/;

const chartOf = (page: Page) => page.getByRole('region', { name: 'Daily ADI chart' });

/**
 * The home page with its chart ready: the plot stays hidden (so unfocusable) until it is measured
 * after hydration, so every interaction waits for it to show.
 */
async function openHome(page: Page) {
	await page.goto('/');
	await expect(chartOf(page).locator('svg[aria-describedby]')).toBeVisible();
	return chartOf(page);
}

/** The focused point is described by its day in local time, whatever the tooltip shows. */
async function expectDescribed(page: Page) {
	const focused = chartOf(page).locator('[data-chart-point]:focus');
	const id = await focused.getAttribute('aria-describedby');
	const description = chartOf(page).locator(`[id="${id}"]`);
	await expect(description).toContainText((await focused.getAttribute('data-chart-point')) ?? '');
	await expect(description.locator('[data-local-time]').first()).toHaveText(LOCAL_DAY);
}

const plotted = (page: Page) => chartOf(page).locator('[data-chart-point]');
const sources = (page: Page) => chartOf(page).locator('figcaption a');

/** The prints a range ending yesterday shows, from the fixture itself. */
function printsSince(daysBack: number | null): number {
	if (daysBack === null) return longHistoryPrints().length;
	const from = addDays(yesterday(), 1 - daysBack);
	return longHistoryPrints().filter((day) => day.date >= from).length;
}

test.describe('only suspended days', () => {
	test.use({ baseURL: SUSPENDED_ONLY.baseURL });

	test('keeps the prints, the table and the sources, with an honest no-value headline', async ({
		page,
		request,
	}) => {
		const chart = await openHome(page);
		await expect(chart.getByRole('group', { name: 'ADI, no value' })).toContainText('No value yet');
		await expect(chart).toContainText(
			'Every settled day so far is suspended, and today has no valid round',
		);
		await expect(chart.locator('[data-suspended-band]')).toHaveCount(1);
		await expect(chart.locator('[data-suspended-band]')).toHaveAttribute(
			'data-suspended-band',
			'2',
		);
		await expect(plotted(page)).toHaveCount(2);
		await expect(chart.getByRole('table').locator('tbody tr')).toHaveCount(2);

		const href = await sources(page).first().getAttribute('href');
		expect(href).toBe(`/api/v1/history?from=${addDays(yesterday(), -1)}&to=${yesterday()}`);
		const body: unknown = await (await request.get(`${SUSPENDED_ONLY.baseURL}${href}`)).json();
		expect(body).toMatchObject({ days: [{ status: 'suspended' }, { status: 'suspended' }] });

		await plotted(page).last().focus();
		const tooltip = chart.locator('[data-chart-tooltip]');
		await expect(tooltip).toContainText('Suspended');
		await expect(tooltip.locator('[data-local-time]').first()).toHaveText(LOCAL_DAY);
	});
});

test.describe('a long history', () => {
	test.use({ baseURL: LONG_HISTORY.baseURL });

	test('each range plots its own prints, and All chains requests to cover them all', async ({
		page,
	}) => {
		const chart = await openHome(page);
		const button = (name: string) =>
			chart.getByRole('group', { name: 'Chart range' }).getByRole('button', { name });

		await expect(button('1M')).toHaveAttribute('aria-pressed', 'true');
		await expect(plotted(page)).toHaveCount(printsSince(30));

		await button('1W').click();
		await expect(button('1W')).toHaveAttribute('aria-pressed', 'true');
		await expect(plotted(page)).toHaveCount(printsSince(7));
		await expect(sources(page)).toHaveCount(1);
		await expect(sources(page)).toHaveAttribute(
			'href',
			`/api/v1/history?from=${addDays(yesterday(), -6)}&to=${yesterday()}`,
		);

		await button('All').click();
		await expect(plotted(page)).toHaveCount(printsSince(null));
		expect(printsSince(null)).toBe(LONG_HISTORY_DAYS - MISSING_DAYS_AGO.length);
		await expect(sources(page)).toHaveCount(2);
		// The suspended run of three is one band; the single suspended day is another.
		await expect(chart.locator('[data-suspended-band]')).toHaveCount(2);
		await expect(chart.locator('[data-suspended-band="3"]')).toHaveCount(1);
	});

	for (const width of [390, 1280]) {
		test(`each band is exactly its days wide at ${width}px, so a missing day beside it stays blank`, async ({
			page,
		}) => {
			await page.setViewportSize({ width, height: 900 });
			const chart = await openHome(page);
			await chart.getByRole('button', { name: 'All' }).click();
			const plot = Number(
				await chart.locator('svg[aria-describedby] > rect').getAttribute('width'),
			);
			const bands = await chart.locator('[data-suspended-band]').evaluateAll((groups) =>
				groups.map((group) => ({
					days: Number(group.getAttribute('data-suspended-band')),
					width: Number(group.querySelector('rect')?.getAttribute('width')),
				})),
			);
			expect(bands.map((band) => band.days).sort()).toEqual([1, 3]);
			for (const band of bands)
				expect(band.width).toBeCloseTo((band.days * plot) / LONG_HISTORY_DAYS, 6);
			expect(
				await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
			).toBeLessThanOrEqual(0);
		});
	}

	test('keyboard focus survives the pointer and Escape, and the tooltip describes it', async ({
		page,
	}) => {
		const chart = await openHome(page);
		const newest = plotted(page).last();
		await newest.focus();
		await page.keyboard.press('ArrowLeft');
		const focused = chart.locator('[data-chart-point]:focus');
		await expect(focused).toHaveCount(1);
		await expectDescribed(page);

		// The pointer passing over and leaving never takes the focus away.
		const box = await chart.locator('svg').first().boundingBox();
		if (box === null) throw new Error('the chart has no box');
		await page.mouse.move(box.x + box.width / 3, box.y + box.height / 2);
		await page.mouse.move(0, 0);
		await expect(focused).toHaveCount(1);
		await expect(chart.locator('[data-chart-tooltip]')).toBeVisible();

		await page.keyboard.press('Escape');
		await expect(chart.locator('[data-chart-tooltip]')).toHaveCount(0);
		await expect(focused).toHaveCount(1);
		// The focused point stays the tab stop, so Tab and Shift+Tab leave and return to it.
		await expect(focused).toHaveAttribute('tabindex', '0');
		await expect(chart.locator('[data-chart-point][tabindex="0"]')).toHaveCount(1);
	});

	for (const width of [390, 1280]) {
		test(`Escape hides the tooltip even with another point hovered, and Tab returns to the point, at ${width}px`, async ({
			page,
		}) => {
			await page.setViewportSize({ width, height: 900 });
			const chart = await openHome(page);
			await plotted(page).last().focus();
			for (let step = 0; step < 3; step++) await page.keyboard.press('ArrowLeft');
			const focused = chart.locator('[data-chart-point]:focus');
			const date = await focused.getAttribute('data-chart-point');
			expect(date).toBe(addDays(yesterday(), -3));

			// Another point hovered: the tooltip shows it, and the focused one keeps its description.
			const box = await chart.locator('svg[aria-describedby]').boundingBox();
			if (box === null) throw new Error('the chart has no box');
			await page.mouse.move(box.x + box.width / 3, box.y + box.height / 2);
			const tooltip = chart.locator('[data-chart-tooltip]');
			await expect(tooltip).toBeVisible();
			await expect(tooltip).not.toContainText(date ?? 'missing');
			await expectDescribed(page);

			await page.keyboard.press('Escape');
			await expect(tooltip).toHaveCount(0);
			await expect(focused).toHaveAttribute('data-chart-point', date ?? 'missing');
			await expectDescribed(page);

			// With the pointer off the plot, leaving by Tab and coming back lands on the same point.
			await page.mouse.move(0, 0);
			await page.keyboard.press('Tab');
			await expect(focused).toHaveCount(0);
			await page.keyboard.press('Shift+Tab');
			await expect(focused).toHaveAttribute('data-chart-point', date ?? 'missing');
			await expect(tooltip).toContainText(date ?? 'missing');
		});
	}
});

test.describe('without JavaScript', () => {
	test.use({ baseURL: LONG_HISTORY.baseURL, javaScriptEnabled: false });

	for (const width of [390, 1280]) {
		test(`shows the chart and its table, and no range buttons that could do nothing, at ${width}px`, async ({
			page,
		}) => {
			await page.setViewportSize({ width, height: 900 });
			await page.goto('/');
			const chart = chartOf(page);
			await expect(chart.locator('svg[aria-describedby]')).toBeVisible();
			await expect(plotted(page)).toHaveCount(printsSince(30));
			await expect(chart.getByRole('table').locator('tbody tr')).toHaveCount(printsSince(null));
			await expect(chart.locator('button')).toHaveCount(3);
			for (const button of await chart.locator('button').all()) await expect(button).toBeHidden();
		});
	}
});
