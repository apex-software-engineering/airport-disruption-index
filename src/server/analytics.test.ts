import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { API_MAX_EVENTS_PER_HOUR, API_SAMPLE_RATE, withPublicApiAnalytics } from './analytics';

const { after } = vi.hoisted(() => ({ after: vi.fn<(send: () => Promise<void>) => void>() }));
vi.mock('next/server', () => ({ after }));

const posthog = vi.fn<typeof fetch>();
const GET = withPublicApiAnalytics('/api/v1/days/{date}', () => new Response('{}'));
let hours = 0;

beforeEach(() => {
	vi.stubEnv('NEXT_PUBLIC_POSTHOG_KEY', 'phc_test');
	vi.stubEnv('NEXT_PUBLIC_POSTHOG_HOST', 'https://posthog.test');
	vi.stubGlobal('fetch', posthog.mockResolvedValue(new Response()));
	vi.spyOn(Math, 'random').mockReturnValue(0);
	// Each test starts in an hour of its own, with the whole hourly allowance.
	vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2027, 0, 1, ++hours) });
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	after.mockReset();
	posthog.mockReset();
});

describe('withPublicApiAnalytics', () => {
	it('sends nothing without a key', async () => {
		vi.stubEnv('NEXT_PUBLIC_POSTHOG_KEY', undefined);
		await GET();
		expect(after).not.toHaveBeenCalled();
	});

	it('sends only the endpoint, under one shared ID, after the response', async () => {
		await GET();
		expect(posthog).not.toHaveBeenCalled();
		await after.mock.calls[0]?.[0]();
		expect(posthog).toHaveBeenCalledOnce();
		const [url, init] = posthog.mock.calls[0] ?? [];
		expect(String(url)).toBe('https://posthog.test/i/v0/e/');
		expect(JSON.parse(String(init?.body))).toEqual({
			api_key: 'phc_test',
			event: 'api_request',
			distinct_id: 'airport-disruption-index:api',
			properties: {
				app: 'airport-disruption-index',
				endpoint: '/api/v1/days/{date}',
				$process_person_profile: false,
				$ip: '0.0.0.0',
				$geoip_disable: true,
			},
		});
	});

	it('hands after() a promise that settles only when the event is sent', async () => {
		const sent = Promise.withResolvers<Response>();
		posthog.mockReturnValue(sent.promise);
		await GET();
		let settled = false;
		const sending = Promise.resolve(after.mock.calls[0]?.[0]()).then(() => (settled = true));
		await new Promise((resolve) => setImmediate(resolve));
		expect(settled).toBe(false);
		sent.resolve(new Response());
		await sending;
	});

	it('logs the status when PostHog refuses the event', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});
		posthog.mockResolvedValue(new Response(null, { status: 401 }));
		await GET();
		await after.mock.calls[0]?.[0]();
		expect(log).toHaveBeenCalledWith('PostHog refused an API event: 401');
	});

	it('swallows a failing PostHog and a missing request scope', async () => {
		posthog.mockRejectedValue(new Error('down'));
		await GET();
		await expect(after.mock.calls[0]?.[0]()).resolves.toBeUndefined();
		after.mockImplementation(() => {
			throw new Error('outside a request scope');
		});
		expect((await GET()).status).toBe(200);
	});

	it('records successful responses only, sampled and capped per hour', async () => {
		await withPublicApiAnalytics('/x', () => new Response(null, { status: 404 }))();
		vi.mocked(Math.random).mockReturnValue(API_SAMPLE_RATE);
		await GET();
		expect(after).not.toHaveBeenCalled();
		vi.mocked(Math.random).mockReturnValue(0);
		for (let i = 0; i < API_MAX_EVENTS_PER_HOUR + 3; i++) await GET();
		expect(after).toHaveBeenCalledTimes(API_MAX_EVENTS_PER_HOUR);
		vi.setSystemTime(Date.now() + 3_600_000);
		await GET();
		expect(after).toHaveBeenCalledTimes(API_MAX_EVENTS_PER_HOUR + 1);
	});
});
