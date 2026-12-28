import { globSync } from 'node:fs';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { analyticsConfig, PAGE_PATHS } from './analytics';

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

	it('knows every page of the site', () => {
		const pages = globSync('src/app/**/page.tsx').map((file) =>
			path.posix.join('/', path.relative('src/app', path.dirname(file))),
		);
		expect(pages.sort()).toEqual([...PAGE_PATHS].sort());
	});
});
