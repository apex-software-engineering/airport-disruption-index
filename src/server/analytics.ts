/** Sampled, personless PostHog events for confirmed public API use. Failures never reach the caller. */
import { after } from 'next/server';
import { PostHog } from 'posthog-node';

import { ANALYTICS_APP, analyticsConfig, type AnalyticsConfig } from '@/lib/analytics';

/** Keep about one successful public API response in ten, and never more than this many a minute. */
export const API_SAMPLE_RATE = 0.1;
export const API_MAX_EVENTS_PER_MINUTE = 20;

/** One personless id for API reads that send no browser distinct id, so unique-user counts stay honest. */
export const ANONYMOUS_API_DISTINCT_ID = 'airport-disruption-index:anonymous-api';

type CaptureFn = (event: {
	distinctId: string;
	event: string;
	properties: Record<string, string | number | boolean>;
}) => Promise<void>;

let client: PostHog | null = null;
let clientKey = '';
let windowStart = 0;
let windowCount = 0;
let captureOverride: CaptureFn | null = null;

export function setApiAnalyticsCaptureForTests(capture: CaptureFn | null): void {
	captureOverride = capture;
}

export function resetApiAnalyticsForTests(): void {
	client = null;
	clientKey = '';
	windowStart = 0;
	windowCount = 0;
	captureOverride = null;
}

export function shouldSampleApiUse(
	status: number,
	random: () => number = Math.random,
	now: number = Date.now(),
): boolean {
	if (status < 200 || status >= 300) return false;
	if (now - windowStart >= 60_000) {
		windowStart = now;
		windowCount = 0;
	}
	if (windowCount >= API_MAX_EVENTS_PER_MINUTE) return false;
	if (random() >= API_SAMPLE_RATE) return false;
	windowCount += 1;
	return true;
}

/** Record a successful `/api/v1/*` response. Cron routes never call this. */
export function schedulePublicApiUse(request: Request, endpoint: string, status: number): void {
	try {
		const config = analyticsConfig();
		if (config === null) return;
		if (!endpoint.startsWith('/api/v1/')) return;
		if (!shouldSampleApiUse(status)) return;
		const distinctId = anonymousId(request);
		const send = () => captureApiUse(config, distinctId, endpoint, status);
		try {
			after(() => {
				void send();
			});
		} catch {
			void send();
		}
	} catch {
		// The API response is already built; analytics stays out of the way.
	}
}

export function withPublicApiAnalytics<Args extends unknown[]>(
	endpoint: string,
	handler: (request: Request, ...args: Args) => Promise<Response> | Response,
): (request: Request, ...args: Args) => Promise<Response> {
	return async (request, ...args) => {
		const response = await handler(request, ...args);
		schedulePublicApiUse(request, endpoint, response.status);
		return response;
	};
}

function anonymousId(request: Request): string {
	const header = request.headers.get('x-posthog-distinct-id')?.trim() ?? '';
	if (header !== '' && header.length <= 200 && !header.includes('@')) return header;
	return ANONYMOUS_API_DISTINCT_ID;
}

async function captureApiUse(
	config: AnalyticsConfig,
	distinctId: string,
	endpoint: string,
	status: number,
): Promise<void> {
	try {
		const properties = {
			app: ANALYTICS_APP,
			endpoint,
			status,
			$process_person_profile: false,
			$geoip_disable: true,
		};
		if (captureOverride !== null) {
			await captureOverride({ distinctId, event: 'api_request', properties });
			return;
		}
		const posthog = posthogClient(config);
		posthog.capture({
			distinctId,
			event: 'api_request',
			properties,
			disableGeoip: true,
			options: { process_person_profile: false },
		});
		await posthog.flush();
	} catch {
		// Quota, network or SDK errors must not surface.
	}
}

function posthogClient(config: AnalyticsConfig): PostHog {
	if (client !== null && clientKey === `${config.key}\n${config.host}`) return client;
	client = new PostHog(config.key, {
		host: config.host,
		flushAt: 1,
		flushInterval: 0,
		disableGeoip: true,
	});
	clientKey = `${config.key}\n${config.host}`;
	client.on('error', () => {
		// Background send failures stay inside the SDK.
	});
	return client;
}
