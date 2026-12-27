/** Shared PostHog settings. Keys come from the environment; a missing key turns analytics off. */

export const ANALYTICS_APP = 'airport-disruption-index';

export const POSTHOG_KEY_VAR = 'NEXT_PUBLIC_POSTHOG_KEY';
export const POSTHOG_HOST_VAR = 'NEXT_PUBLIC_POSTHOG_HOST';

export type AnalyticsConfig = { key: string; host: string };

/** Public project key and ingestion host, or null when either is unset. Never throws. */
export function analyticsConfig(
	env: Record<string, string | undefined> = process.env,
): AnalyticsConfig | null {
	const key = env[POSTHOG_KEY_VAR]?.trim() ?? '';
	const host = env[POSTHOG_HOST_VAR]?.trim() ?? '';
	if (key === '' || host === '') return null;
	return { key, host };
}

/** Browser SDK options: explicit events only, no extras, anonymous visitors stay personless. */
export const BROWSER_POSTHOG_OPTIONS = {
	autocapture: false,
	capture_pageview: false,
	capture_pageleave: false,
	disable_session_recording: true,
	disable_surveys: true,
	capture_heatmaps: false,
	capture_dead_clicks: false,
	rageclick: false,
	capture_exceptions: false,
	capture_performance: false,
	person_profiles: 'identified_only',
	advanced_disable_flags: true,
	persistence: 'localStorage+cookie',
} as const;

export const UTM_KEYS = [
	'utm_source',
	'utm_medium',
	'utm_campaign',
	'utm_content',
	'utm_term',
] as const;

export type UtmKey = (typeof UTM_KEYS)[number];

const UTM_MAX = 200;

/** Campaign tags from a query string. Drops values that look like an email or are empty. */
export function utmFromSearch(search: string): Partial<Record<UtmKey, string>> {
	const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
	const utm: Partial<Record<UtmKey, string>> = {};
	for (const key of UTM_KEYS) {
		const value = sanitizeCampaignValue(params.get(key));
		if (value !== null) utm[key] = value;
	}
	return utm;
}

/** Referring origin and path, with query and hash removed so tokens in a referrer never leave. */
export function sanitizedReferrer(
	referrer: string,
): { referrer: string; referring_domain: string } | null {
	if (referrer.trim() === '') return null;
	try {
		const url = new URL(referrer);
		if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
		return {
			referrer: `${url.origin}${url.pathname}`,
			referring_domain: url.host,
		};
	} catch {
		return null;
	}
}

/** Page URL kept to origin, path and UTM tags. Other query values are dropped. */
export function sanitizedPageUrl(href: string): string {
	try {
		const url = new URL(href);
		const kept = new URLSearchParams();
		for (const [key, value] of Object.entries(utmFromSearch(url.search))) {
			if (value !== undefined) kept.set(key, value);
		}
		const query = kept.toString();
		return `${url.origin}${url.pathname}${query === '' ? '' : `?${query}`}`;
	} catch {
		return href.split('?')[0]?.split('#')[0] ?? href;
	}
}

export function mainFeatureForPath(pathname: string): string | null {
	if (pathname === '/') return 'index_chart';
	if (pathname === '/methodology') return 'methodology';
	if (pathname === '/docs/api') return 'api_docs';
	return null;
}

export function isApiInterestHref(href: string): boolean {
	try {
		const url = new URL(href, 'https://airports.apexsofteng.com');
		return url.pathname === '/docs/api' || url.pathname.startsWith('/api/v1/');
	} catch {
		return false;
	}
}

function sanitizeCampaignValue(value: string | null): string | null {
	if (value === null) return null;
	const trimmed = value.trim();
	if (trimmed === '' || trimmed.length > UTM_MAX) return null;
	if (trimmed.includes('@')) return null;
	return trimmed;
}
