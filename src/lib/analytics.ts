/** Optional PostHog analytics: the settings and event rules the browser and the API share. */
import type { CaptureResult } from 'posthog-js';

export const ANALYTICS_APP = 'airport-disruption-index';

/** Public project key and ingestion host, or null (analytics off) when either is unset. */
export function analyticsConfig(): { key: string; host: string } | null {
	// Next inlines only these literal spellings into browser code; an alias of process.env is empty.
	const key = process.env.NEXT_PUBLIC_POSTHOG_KEY?.trim();
	const host = process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim();
	return key && host ? { key, host } : null;
}

/** On every event: no person profile, and no address or city derived from the sender's address. */
export const EVENT_PRIVACY = {
	$process_person_profile: false,
	$ip: '0.0.0.0',
	$geoip_disable: true,
} as const;

/** The site's pages. Any other path is text the visitor typed, so it is reported as `/other`. */
export const PAGE_PATHS: readonly string[] = [
	'/',
	'/contact',
	'/disclaimer',
	'/docs/api',
	'/incidents',
	'/independence',
	'/methodology',
	'/privacy',
	'/sources',
	'/status',
	'/terms',
];

const EVENTS: readonly string[] = [
	'$pageview',
	'main_feature_used',
	'api_interest',
	'contact_clicked',
];

const plain = (pattern: RegExp) => (value: unknown) =>
	typeof value === 'string' && pattern.test(value) ? value : undefined;
const id = plain(/^[\w-]{1,64}$/);
const campaignTag = plain(/^[\w.-]{1,64}$/);

function pageUrl(value: unknown): string | undefined {
	if (typeof value !== 'string' || !URL.canParse(value)) return undefined;
	const { origin, pathname } = new URL(value);
	return origin + (PAGE_PATHS.includes(pathname) ? pathname : '/other');
}

/** The only properties that leave the browser, each with the values it may have. */
const ALLOWED: Record<string, (value: unknown) => string | undefined> = {
	token: id,
	distinct_id: id,
	$session_id: id,
	$current_url: pageUrl,
	// A host name: an IP address, or a host with a port, is dropped.
	$referring_domain: plain(/^(\$direct|(?=.*[a-z])[\w.-]{1,253})$/i),
	utm_source: campaignTag,
	utm_medium: campaignTag,
	utm_campaign: campaignTag,
	utm_content: campaignTag,
	utm_term: campaignTag,
	feature: id,
	source: id,
};

/**
 * PostHog's `before_send`: rebuilds each event from the allowlist, because the SDK adds raw URLs,
 * referrers, click IDs, search words and device details. Events the site does not send are dropped.
 */
export function allowedEvent(sent: CaptureResult | null): CaptureResult | null {
	if (sent === null || !EVENTS.includes(sent.event)) return null;
	const { uuid, event, timestamp } = sent;
	const properties: CaptureResult['properties'] = { app: ANALYTICS_APP, ...EVENT_PRIVACY };
	for (const [name, allowed] of Object.entries(ALLOWED)) {
		const value = allowed(sent.properties[name]);
		if (value !== undefined) properties[name] = value;
	}
	return { uuid, event, timestamp, properties };
}
