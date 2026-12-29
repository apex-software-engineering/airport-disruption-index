import { globSync } from 'node:fs';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { allowedEvent, analyticsConfig, PAGE_PATHS } from './analytics';

afterEach(() => vi.unstubAllEnvs());

describe('analytics', () => {
	it('is off unless both the key and the host are set', () => {
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_KEY', 'phc_test');
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_HOST', ' ');
		expect(analyticsConfig()).toBeNull();
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_HOST', 'https://posthog.test');
		expect(analyticsConfig()).toEqual({ key: 'phc_test', host: 'https://posthog.test' });
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_KEY', undefined);
		expect(analyticsConfig()).toBeNull();
	});

	it.each([
		['$direct', '$direct'],
		['www.search.test', 'www.search.test'],
		['192.0.2.44', undefined],
		['192.0.2.44:8443', undefined],
		['[2001:db8::1]', undefined],
	])('sends the referring host %s as %s', (host, sent) => {
		const event = { uuid: 'id', event: '$pageview', properties: { $referring_domain: host } };
		expect(allowedEvent(event)?.properties.$referring_domain).toBe(sent);
	});

	it('knows every page of the site', () => {
		const pages = globSync('src/app/**/page.tsx').map((file) =>
			path.posix.join('/', path.relative('src/app', path.dirname(file))),
		);
		expect(pages.sort()).toEqual([...PAGE_PATHS].sort());
	});
});
