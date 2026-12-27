import { describe, expect, it } from 'vitest';

import {
	ANALYTICS_APP,
	analyticsConfig,
	BROWSER_POSTHOG_OPTIONS,
	isApiInterestHref,
	mainFeatureForPath,
	POSTHOG_HOST_VAR,
	POSTHOG_KEY_VAR,
	sanitizedPageUrl,
	sanitizedReferrer,
	utmFromSearch,
} from './analytics';

describe('analyticsConfig', () => {
	it('stays off when the key or host is missing', () => {
		expect(analyticsConfig({})).toBeNull();
		expect(analyticsConfig({ [POSTHOG_KEY_VAR]: 'phc_test' })).toBeNull();
		expect(analyticsConfig({ [POSTHOG_HOST_VAR]: 'https://example.invalid' })).toBeNull();
		expect(
			analyticsConfig({ [POSTHOG_KEY_VAR]: '  ', [POSTHOG_HOST_VAR]: 'https://x' }),
		).toBeNull();
	});

	it('reads the public key and host from the environment', () => {
		expect(
			analyticsConfig({
				[POSTHOG_KEY_VAR]: ' phc_test ',
				[POSTHOG_HOST_VAR]: ' https://us.i.posthog.com ',
			}),
		).toEqual({ key: 'phc_test', host: 'https://us.i.posthog.com' });
	});
});

describe('browser capture options', () => {
	it('turns extras off and never autocaptures', () => {
		expect(BROWSER_POSTHOG_OPTIONS.autocapture).toBe(false);
		expect(BROWSER_POSTHOG_OPTIONS.capture_pageview).toBe(false);
		expect(BROWSER_POSTHOG_OPTIONS.disable_session_recording).toBe(true);
		expect(BROWSER_POSTHOG_OPTIONS.disable_surveys).toBe(true);
		expect(BROWSER_POSTHOG_OPTIONS.capture_heatmaps).toBe(false);
		expect(BROWSER_POSTHOG_OPTIONS.person_profiles).toBe('identified_only');
		expect(ANALYTICS_APP).toBe('airport-disruption-index');
	});
});

describe('visitor source', () => {
	it('keeps UTM tags and drops values that look like an email', () => {
		expect(utmFromSearch('?utm_source=newsletter&utm_medium=email&q=secret')).toEqual({
			utm_source: 'newsletter',
			utm_medium: 'email',
		});
		expect(utmFromSearch('utm_campaign=person@example.com')).toEqual({});
	});

	it('strips the query and hash from a referrer', () => {
		expect(sanitizedReferrer('https://news.example/story?email=a@b.c#top')).toEqual({
			referrer: 'https://news.example/story',
			referring_domain: 'news.example',
		});
		expect(sanitizedReferrer('')).toBeNull();
	});

	it('keeps only UTM tags on the page URL', () => {
		expect(sanitizedPageUrl('https://airports.example/?utm_source=x&token=secret#chart')).toBe(
			'https://airports.example/?utm_source=x',
		);
	});
});

describe('product events', () => {
	it('names the main feature for the pages that are first use', () => {
		expect(mainFeatureForPath('/')).toBe('index_chart');
		expect(mainFeatureForPath('/methodology')).toBe('methodology');
		expect(mainFeatureForPath('/docs/api')).toBe('api_docs');
		expect(mainFeatureForPath('/status')).toBeNull();
	});

	it('treats the API docs and public API links as interest in the data', () => {
		expect(isApiInterestHref('/docs/api')).toBe(true);
		expect(isApiInterestHref('/api/v1/current')).toBe(true);
		expect(isApiInterestHref('/methodology')).toBe(false);
	});
});
