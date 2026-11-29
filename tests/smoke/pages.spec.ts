import path from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { isNoticePublished } from '@/lib/index/methodology';
import { RELEASES } from '@/lib/index/releases';
import { cloneCommand, contactEmail, footerLinks, site } from '@/lib/site';

/**
 * The methodology title follows the notice gate in docs/methodology.md: the versioned heading
 * until a standing release's notice is public, then the versionless one.
 */
function methodologyHeading(now: Date): RegExp {
	const noticeStanding = RELEASES.some(
		(release) => !release.withdrawn && isNoticePublished(release, now),
	);
	return noticeStanding
		? /^Airport Disruption Index — methodology$/
		: /^Airport Disruption Index — methodology v\d+\.\d+\.\d+$/;
}

const PAGES = [
	{ path: '/', name: 'home', heading: site.name },
	{ path: '/methodology', name: 'methodology', heading: methodologyHeading(new Date()) },
	{ path: '/docs/api', name: 'api', heading: 'API' },
	{ path: '/sources', name: 'sources', heading: 'Sources' },
	{ path: '/status', name: 'status', heading: 'Status' },
	{ path: '/incidents', name: 'incidents', heading: 'Incidents' },
	{ path: '/contact', name: 'contact', heading: 'Contact' },
	{ path: '/terms', name: 'terms', heading: 'Terms of use' },
	{ path: '/disclaimer', name: 'disclaimer', heading: 'Disclaimer' },
	{ path: '/independence', name: 'independence', heading: 'Independence policy' },
] as const;

/** Set to a directory to keep a full-page screenshot of every page (for PR evidence). */
const screenshotDir = process.env.SMOKE_SCREENSHOT_DIR;

for (const page of PAGES) {
	test(`${page.path} renders with the index footer`, async ({ page: browser }) => {
		const response = await browser.goto(page.path);
		expect(response?.status(), `${page.path} status`).toBe(200);
		await expect(browser.getByRole('heading', { level: 1 })).toHaveText(page.heading);
		await expect(browser.locator('footer')).toContainText(site.footer);
		const links = browser.locator('footer').getByRole('link');
		await expect(links).toHaveText(footerLinks.map((link) => link.label));
		for (const [index, link] of footerLinks.entries()) {
			await expect(links.nth(index)).toHaveAttribute('href', link.href);
		}
		if (screenshotDir) {
			await browser.screenshot({
				path: path.join(screenshotDir, `${page.name}.png`),
				fullPage: true,
			});
		}
	});
}

/** The text of the reproduce section: `#reproduce` on the API page, the span between the
 *  `#reproducing` heading and the next heading in the methodology. */
async function reproduceText(page: Page, route: string): Promise<string> {
	if (route === '/docs/api') return page.locator('#reproduce').innerText();
	return page.locator('#reproducing').evaluate((heading) => {
		const parts: string[] = [];
		for (let el = heading.nextElementSibling; el && !/^H[1-6]$/.test(el.tagName);) {
			parts.push((el as HTMLElement).innerText);
			el = el.nextElementSibling;
		}
		return parts.join('\n');
	});
}

// /docs/api shows an example only when the thing it names exists, so the first reproduce command
// may be absent; wherever one is shown, the clone command must come first.
for (const route of ['/docs/api', '/methodology'] as const) {
	test(`${route} shows the clone command before the reproduce commands`, async ({ page }) => {
		await page.goto(route);
		const text = await reproduceText(page, route);
		const clone = text.indexOf(cloneCommand);
		expect(clone, 'clone command is shown').toBeGreaterThanOrEqual(0);
		const reproduce = text.indexOf('npm run reproduce');
		if (route === '/methodology')
			expect(reproduce, 'reproduce command is shown').toBeGreaterThan(-1);
		if (reproduce >= 0) expect(clone).toBeLessThan(reproduce);
	});
}

test('/docs/api introduces the clone command in prose, with no placeholder text', async ({
	page,
}) => {
	await page.goto('/docs/api');
	await expect(page.locator('#reproduce')).toContainText(
		'then rebuilds the print. With Node 24, clone the public source and run:',
	);
});

test('/ shows the running value with its chart, or says plainly there is none', async ({
	page,
}) => {
	await page.goto('/');
	const runningValue = page.getByRole('group', { name: 'ADI, running' });
	const emptyState = page.getByText(/No valid round has been recorded for \d{4}-\d{2}-\d{2} yet/);
	await expect(runningValue.or(emptyState)).toBeVisible();
	if (await runningValue.isVisible()) {
		// A whole number of airport-minutes, zero included, e.g. "0" or "1,234".
		await expect(runningValue.getByText(/^\d{1,3}(,\d{3})*$/)).toBeVisible();
		await expect(page.getByRole('img', { name: /Airport-minutes per UTC hour/ })).toBeVisible();
	}
});

/** The home chart, or the plain statement that there is nothing to chart yet. */
async function homeChart(page: Page) {
	await page.goto('/');
	const chart = page.getByRole('region', { name: 'Daily ADI chart' });
	const empty = page.getByText('there is nothing to chart');
	await expect(chart.or(empty)).toBeVisible();
	if (!(await chart.isVisible())) return null;
	// The plot stays hidden (so unfocusable) until it is measured after hydration.
	await expect(chart.locator('svg[aria-describedby]')).toBeVisible();
	return chart;
}

test('/ leads with the daily chart, its range buttons and its public API sources', async ({
	page,
	request,
}) => {
	const chart = await homeChart(page);
	test.skip(chart === null, 'no day has a value yet');
	if (chart === null) return;
	await expect(chart.getByRole('group', { name: /^Line chart of the daily ADI/ })).toBeVisible();
	// A whole number of airport-minutes, or, when no day has a value, a plain statement of that.
	const hero = chart.getByRole('group', { name: /^ADI, (running|latest print|no value)$/ });
	await expect(hero.getByText(/^(\d{1,3}(,\d{3})*|No value yet)$/)).toBeVisible();
	const buttons = chart.getByRole('group', { name: 'Chart range' }).getByRole('button');
	await expect(buttons).toHaveText(['1W', '1M', 'All']);
	await expect(chart.locator('button[aria-pressed="true"]')).toHaveCount(1);
	for (const button of await buttons.all()) {
		const off = (await button.getAttribute('aria-disabled')) === 'true';
		const wasPressed = (await button.getAttribute('aria-pressed')) ?? 'false';
		// Playwright waits for an aria-disabled button to enable, so the click on one is forced.
		await button.click({ force: off });
		// A disabled range explains itself and changes nothing; an enabled one takes over.
		await expect(button).toHaveAttribute('aria-pressed', off ? wasPressed : 'true');
		if (off) await expect(button).toHaveAttribute('title', /shows the same/);
		const sources = chart.locator('figcaption a');
		await expect(sources.first()).toHaveAttribute('href', /^\/api\/v1\/(history\?from=|current$)/);
		for (const href of await sources.evaluateAll((links) =>
			links.map((link) => link.getAttribute('href') ?? ''),
		)) {
			const response = await request.get(href);
			expect(response.status(), href).toBe(200);
		}
	}
	// The table twin lists every point for screen readers.
	await expect(chart.getByRole('table')).toHaveCount(1);
});

test('/incidents shows the operator log, the correction prints and the discussion channel', async ({
	page,
}) => {
	await page.goto('/incidents');
	await expect(page.getByText('2026-11-20: partial day, collector started 04:30Z')).toBeVisible();
	const corrections = page.locator('#correction-prints');
	const listed = corrections.getByRole('listitem');
	const none = corrections.getByText('No correction print has been issued.');
	await expect(listed.first().or(none)).toBeVisible();
	if (await listed.first().isVisible()) {
		await expect(listed.first()).toContainText(/Revision\s*(?:[2-9]|[1-9]\d+)(?!\d)/);
		await expect(listed.first().getByRole('link', { name: /\/api\/v1\/days\// })).toBeVisible();
	}
	await expect(
		page.locator('#discussion').getByRole('link', { name: 'issue labelled incident' }),
	).toHaveAttribute('href', site.incidentIssuesUrl);
});

test('/contact shows the published address, never a placeholder', async ({ page }) => {
	await page.goto('/contact');
	await expect(page.getByRole('link', { name: contactEmail })).toHaveAttribute(
		'href',
		`mailto:${contactEmail}`,
	);
	await expect(page.locator('main')).not.toContainText('TODO');
});

const LEGAL_STATEMENTS = [
	{
		path: '/terms',
		texts: ['Apache License 2.0', 'CC BY 4.0', site.dataAttribution, '"as is"'],
	},
	{
		path: '/disclaimer',
		texts: ['not affiliated with', 'Not for flight planning', 'Not investment advice'],
	},
	{
		path: '/independence',
		texts: ['Apex Software Engineering LLC', 'Trading restrictions', '30 days'],
	},
] as const;

for (const { path: route, texts } of LEGAL_STATEMENTS) {
	test(`${route} states what an exchange checks for, with the contact address`, async ({
		page,
	}) => {
		await page.goto(route);
		const article = page.locator('article');
		for (const text of texts) await expect(article).toContainText(text);
		await expect(article).not.toContainText(/TODO|PROVISIONAL|TBD/);
		await expect(article.getByRole('link', { name: contactEmail })).toHaveAttribute(
			'href',
			`mailto:${contactEmail}`,
		);
	});
}

test.describe('local time', () => {
	test.use({ timezoneId: 'America/New_York' });

	test('/status shows the local time beside a UTC time', async ({ page }) => {
		await page.goto('/status');
		const asOf = page.locator('header').filter({ has: page.getByRole('heading', { level: 1 }) });
		await expect(asOf).toContainText(/As of \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} UTC/);
		// Filled in after hydration, in the viewer's zone, e.g. "(Nov 21, 7:30 PM EST)".
		await expect(asOf.locator('[data-local-time]')).toHaveText(
			/^\s*\([A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d{2}\s[AP]M E[SD]T\)$/,
		);
		await expect(page.locator('footer')).toContainText(
			'Times are UTC; your local time is shown in parentheses.',
		);
	});

	test('/ chart tooltip gives a point its day in local time, on hover and on keyboard focus', async ({
		page,
	}) => {
		const chart = await homeChart(page);
		test.skip(chart === null, 'no day has a value yet');
		if (chart === null) return;
		const tooltip = chart.locator('[data-chart-tooltip]');
		// e.g. "(Nov 20, 7:00 PM – Nov 21, 7:00 PM EST)", the UTC day in New York time.
		const localDay =
			/^\([A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d{2}\s[AP]M – [A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d{2}\s[AP]M E[SD]T\)$/;
		const plot = chart.getByRole('group', { name: /^Line chart of the daily ADI/ });
		const box = await plot.boundingBox();
		if (box === null) throw new Error('the chart has no box');
		await page.mouse.move(box.x + box.width - 80, box.y + box.height / 2);
		await expect(tooltip).toContainText(/\d{4}-\d{2}-\d{2} \(UTC\)/);
		await expect(tooltip.locator('[data-local-time]').first()).toHaveText(localDay);
		await page.mouse.move(0, 0);
		await expect(tooltip).toHaveCount(0);
		await chart.locator('svg [role="img"][tabindex="0"]').focus();
		await expect(tooltip.locator('[data-local-time]').first()).toHaveText(localDay);
	});

	test('/incidents gives an instant in the operator log its local time', async ({ page }) => {
		await page.goto('/incidents');
		// 2026-11-20 04:30Z, the start of the partial day, was 11:30 PM the evening before in New York.
		// The entry is found by its instant, so newer entries above it cannot change which one is read.
		const partialDayStart = page.locator(
			'article time[datetime="2026-11-20T04:30:00Z"] + [data-local-time]',
		);
		await expect(partialDayStart).toHaveText(/^\(Nov 19, 11:30\sPM EST\)$/);
	});
});
