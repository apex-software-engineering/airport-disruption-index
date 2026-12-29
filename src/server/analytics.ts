/** Sampled, anonymous PostHog events for public API use. A failure never reaches the caller. */
import { after } from 'next/server';

import { ANALYTICS_APP, analyticsConfig, EVENT_PRIVACY } from '@/lib/analytics';

/**
 * One successful response in ten that reaches the server (CDN hits do not), and at most this many
 * an hour per server process: 10 processes busy all month send 5 × 10 × 730 = 36,500 events. Five
 * sites doing that send 182,500 of the 1M a month their shared free plan allows.
 */
export const API_SAMPLE_RATE = 0.1;
export const API_MAX_EVENTS_PER_HOUR = 5;
/** How long a slow PostHog may keep the function running, after the response has been sent. */
const SEND_TIMEOUT_MS = 2_000;

let hour = 0;
let sentThisHour = 0;

function isSampled(): boolean {
	if (Math.random() >= API_SAMPLE_RATE) return false;
	const now = Math.floor(Date.now() / 3_600_000);
	if (now !== hour) {
		hour = now;
		sentThisHour = 0;
	}
	if (sentThisHour >= API_MAX_EVENTS_PER_HOUR) return false;
	sentThisHour += 1;
	return true;
}

/** `handler`, recording its successful responses under the fixed `endpoint` label. */
export function withPublicApiAnalytics<Args extends unknown[]>(
	endpoint: string,
	handler: (...args: Args) => Promise<Response> | Response,
): (...args: Args) => Promise<Response> {
	return async (...args) => {
		const response = await handler(...args);
		if (response.ok) recordApiUse(endpoint);
		return response;
	};
}

function recordApiUse(endpoint: string): void {
	const config = analyticsConfig();
	if (config === null || !isSampled()) return;
	const send = async () => {
		try {
			const response = await fetch(new URL('/i/v0/e/', config.host), {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					api_key: config.key,
					event: 'api_request',
					// One ID for all API use: nothing about the caller is recorded.
					distinct_id: `${ANALYTICS_APP}:api`,
					properties: { app: ANALYTICS_APP, endpoint, ...EVENT_PRIVACY },
				}),
				cache: 'no-store',
				signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
			});
			if (!response.ok) console.error(`PostHog refused an API event: ${response.status}`);
		} catch {
			// PostHog is down, slow or misconfigured: the event is lost, nothing else.
		}
	};
	try {
		// Runs once the response has been sent; Next keeps the function alive until it settles.
		after(send);
	} catch {
		// No request scope to run after.
	}
}
