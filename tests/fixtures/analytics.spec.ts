import { gunzipSync } from 'node:zlib';

import { expect, test, type Page } from '@playwright/test';
import { build } from 'esbuild';

import { LONG_HISTORY } from './scenarios';

/**
 * What the real PostHog SDK sends from a browser, given to a stand-in for the PostHog host. The
 * bundle is built the way Next builds client code: only the literal `process.env.NEXT_PUBLIC_X` is
 * replaced, and `process.env` itself is empty.
 */
const SITE = 'https://airports.site.test';
const POSTHOG = 'https://posthog.test';
const LEAKY = '/?utm_source=news&utm_campaign=jane%40example.com&email=jane%40example.com&q=secret';

type Sent = { event: string; properties: Record<string, unknown> };

// The SDK ignores automated browsers.
test.use({ userAgent: 'Mozilla/5.0 (Macintosh) Chrome/140.0.0.0 Safari/537.36' });

async function bundle(): Promise<string> {
	const { outputFiles } = await build({
		entryPoints: ['src/lib/browser-analytics.ts'],
		bundle: true,
		write: false,
		format: 'iife',
		globalName: 'analytics',
		platform: 'browser',
		banner: { js: 'var process = { env: {} };' },
		define: {
			'process.env.NEXT_PUBLIC_POSTHOG_KEY': JSON.stringify('phc_dummy'),
			'process.env.NEXT_PUBLIC_POSTHOG_HOST': JSON.stringify(POSTHOG),
		},
	});
	return outputFiles[0]?.text ?? '';
}

/** Opens a page running the bundle, and collects every request to the PostHog host. */
async function open(page: Page) {
	const script = await bundle();
	const sent: Sent[] = [];
	const urls: string[] = [];
	await page.addInitScript(() => Object.defineProperty(navigator, 'webdriver', { value: false }));
	await page.route(`${SITE}/**`, (route) =>
		route.request().url().endsWith('/app.js')
			? route.fulfill({ contentType: 'text/javascript', body: script })
			: route.fulfill({
					contentType: 'text/html',
					body: '<a href="/docs/api"><b>API</b></a><script src="/app.js"></script>',
				}),
	);
	await page.route(`${POSTHOG}/**`, async (route) => {
		urls.push(route.request().url());
		const body = route.request().postDataBuffer();
		if (body !== null) {
			const json = JSON.parse((body[0] === 0x1f ? gunzipSync(body) : body).toString());
			sent.push(...(Array.isArray(json) ? json : (json.batch ?? [json])));
		}
		await route.fulfill({ json: {}, headers: { 'Access-Control-Allow-Origin': '*' } });
	});
	await page.goto(SITE + LEAKY, { referer: 'https://search.test/find?q=jane%40example.com' });
	return { sent, urls };
}

type Analytics = { analytics: typeof import('@/lib/browser-analytics') };

/** Three page views and an API link click, as the component reports them. */
async function visit(page: Page) {
	await page.evaluate(() => {
		const { trackPage, trackClick } = (window as unknown as Analytics).analytics;
		document.addEventListener('click', trackClick);
		trackPage('/');
	});
	await page.evaluate(() => {
		const { trackPage } = (window as unknown as Analytics).analytics;
		for (const path of ['/jane@example.com', '/methodology']) {
			history.pushState(null, '', path);
			trackPage(path);
		}
		document.addEventListener('click', (event) => event.preventDefault());
		document.querySelector('b')?.click();
	});
}

const EVENTS = ['$pageview', 'main_feature_used', '$pageview', '$pageview', 'api_interest'];
const names = (sent: Sent[]) => sent.map(({ event }) => event);

test('sends each event once, with allowed properties only', async ({ page }) => {
	const { sent, urls } = await open(page);
	await visit(page);
	await expect.poll(() => names(sent)).toEqual(EVENTS);

	const common = {
		app: 'airport-disruption-index',
		token: 'phc_dummy',
		distinct_id: expect.stringMatching(/^[\w-]+$/),
		$session_id: expect.stringMatching(/^[\w-]+$/),
		$process_person_profile: false,
		$ip: '0.0.0.0',
		$geoip_disable: true,
		$referring_domain: 'search.test',
		utm_source: 'news',
	};
	const at = (path: string) => ({ ...common, $current_url: SITE + path });
	expect(sent.map(({ properties }) => properties)).toEqual([
		at('/'),
		{ ...at('/'), feature: 'index_chart' },
		at('/other'),
		at('/methodology'),
		{ ...at('/methodology'), source: 'link' },
	]);
	expect(JSON.stringify([sent, urls])).not.toMatch(/jane|example|secret|find/);
	expect(urls.every((url) => new URL(url).pathname.startsWith('/e/'))).toBe(true);
});

test('ignores a PostHog cookie of the parent domain, and repeats the source after a full load', async ({
	page,
}) => {
	const parent = { distinct_id: 'parent-id', $device_id: 'parent-id', $user_state: 'anonymous' };
	const value = encodeURIComponent(JSON.stringify(parent));
	await page
		.context()
		.addCookies([{ name: 'ph_phc_dummy_posthog', value, domain: '.site.test', path: '/' }]);
	const { sent } = await open(page);
	await visit(page);
	await expect.poll(() => names(sent)).toEqual(EVENTS);
	await page.goto(`${SITE}/terms`);
	await page.evaluate(() => (window as unknown as Analytics).analytics.trackPage('/terms'));
	await expect.poll(() => names(sent)).toEqual([...EVENTS, '$pageview']);
	expect(new Set(sent.map(({ properties }) => properties.distinct_id)).size).toBe(1);
	expect(sent[0]?.properties.distinct_id).not.toBe('parent-id');
	expect(sent.at(-1)?.properties).toMatchObject({
		$current_url: `${SITE}/terms`,
		$referring_domain: 'search.test',
		utm_source: 'news',
	});
});

test('counts the same events for a visitor who blocks site data', async ({ page }) => {
	const errors: Error[] = [];
	page.on('pageerror', (error) => errors.push(error));
	await page.addInitScript(() => {
		const blocked = {
			get() {
				throw new DOMException('blocked', 'SecurityError');
			},
		};
		Object.defineProperty(window, 'localStorage', blocked);
		Object.defineProperty(window, 'sessionStorage', blocked);
		Object.defineProperty(document, 'cookie', { ...blocked, set: blocked.get });
	});
	const { sent } = await open(page);
	await visit(page);
	await expect.poll(() => names(sent)).toEqual(EVENTS);
	expect(errors).toEqual([]);
});

test('the site built without a key contacts no other host and stores nothing', async ({ page }) => {
	const hosts = new Set<string>();
	page.on('request', (request) => hosts.add(new URL(request.url()).origin));
	await page.goto(LONG_HISTORY.baseURL, { waitUntil: 'networkidle' });
	await page.getByRole('link', { name: 'API', exact: true }).first().click();
	await page.waitForURL('**/docs/api', { waitUntil: 'networkidle' });
	expect([...hosts]).toEqual([LONG_HISTORY.baseURL]);
	expect(await page.context().storageState()).toEqual({ cookies: [], origins: [] });
});
