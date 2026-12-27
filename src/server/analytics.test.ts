import { afterEach, describe, expect, it, vi } from 'vitest';

import { POSTHOG_HOST_VAR, POSTHOG_KEY_VAR } from '@/lib/analytics';

import {
	ANONYMOUS_API_DISTINCT_ID,
	API_MAX_EVENTS_PER_MINUTE,
	resetApiAnalyticsForTests,
	schedulePublicApiUse,
	setApiAnalyticsCaptureForTests,
	shouldSampleApiUse,
	withPublicApiAnalytics,
} from './analytics';

afterEach(() => {
	resetApiAnalyticsForTests();
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
});

describe('shouldSampleApiUse', () => {
	it('records only successful responses, and only a sample of those', () => {
		expect(shouldSampleApiUse(404, () => 0)).toBe(false);
		expect(shouldSampleApiUse(200, () => 0.99)).toBe(false);
		expect(shouldSampleApiUse(200, () => 0)).toBe(true);
	});

	it('stops once the per-minute cap is reached', () => {
		const now = 1_000_000;
		for (let i = 0; i < API_MAX_EVENTS_PER_MINUTE; i += 1) {
			expect(shouldSampleApiUse(200, () => 0, now)).toBe(true);
		}
		expect(shouldSampleApiUse(200, () => 0, now)).toBe(false);
		expect(shouldSampleApiUse(200, () => 0, now + 60_000)).toBe(true);
	});
});

describe('schedulePublicApiUse', () => {
	it('sends nothing when PostHog is not configured', async () => {
		const capture = vi.fn();
		setApiAnalyticsCaptureForTests(capture);
		schedulePublicApiUse(new Request('http://test/api/v1/current'), '/api/v1/current', 200);
		await Promise.resolve();
		expect(capture).not.toHaveBeenCalled();
	});

	it('never records cron paths', async () => {
		vi.stubEnv(POSTHOG_KEY_VAR, 'phc_test');
		vi.stubEnv(POSTHOG_HOST_VAR, 'https://example.invalid');
		vi.spyOn(Math, 'random').mockReturnValue(0);
		const capture = vi.fn();
		setApiAnalyticsCaptureForTests(capture);
		schedulePublicApiUse(new Request('http://test/api/cron/collect'), '/api/cron/collect', 200);
		await Promise.resolve();
		expect(capture).not.toHaveBeenCalled();
	});

	it('sends a sampled api_request with the app tag and no personal data', async () => {
		vi.stubEnv(POSTHOG_KEY_VAR, 'phc_test');
		vi.stubEnv(POSTHOG_HOST_VAR, 'https://example.invalid');
		vi.spyOn(Math, 'random').mockReturnValue(0);
		const capture = vi.fn().mockResolvedValue(undefined);
		setApiAnalyticsCaptureForTests(capture);
		const GET = withPublicApiAnalytics('/api/v1/current', async () => new Response('{}'));
		const response = await GET(
			new Request('http://test/api/v1/current', {
				headers: { 'x-posthog-distinct-id': 'anon-123' },
			}),
		);
		expect(response.status).toBe(200);
		await vi.waitFor(() => expect(capture).toHaveBeenCalledOnce());
		expect(capture.mock.calls[0]?.[0]).toMatchObject({
			distinctId: 'anon-123',
			event: 'api_request',
			properties: {
				app: 'airport-disruption-index',
				endpoint: '/api/v1/current',
				status: 200,
				$process_person_profile: false,
				$geoip_disable: true,
			},
		});
		const payload = JSON.stringify(capture.mock.calls[0]?.[0]);
		expect(payload).not.toMatch(/@/);
		expect(payload).not.toContain('$ip');
	});

	it('reuses one aggregate id when no browser distinct id is sent', async () => {
		vi.stubEnv(POSTHOG_KEY_VAR, 'phc_test');
		vi.stubEnv(POSTHOG_HOST_VAR, 'https://example.invalid');
		vi.spyOn(Math, 'random').mockReturnValue(0);
		const capture = vi.fn().mockResolvedValue(undefined);
		setApiAnalyticsCaptureForTests(capture);
		schedulePublicApiUse(new Request('http://test/api/v1/current'), '/api/v1/current', 200);
		schedulePublicApiUse(new Request('http://test/api/v1/history'), '/api/v1/history', 200);
		await vi.waitFor(() => expect(capture).toHaveBeenCalledTimes(2));
		expect(capture.mock.calls.map((call) => call[0]?.distinctId)).toEqual([
			ANONYMOUS_API_DISTINCT_ID,
			ANONYMOUS_API_DISTINCT_ID,
		]);
	});

	it('keeps a provided browser distinct id', async () => {
		vi.stubEnv(POSTHOG_KEY_VAR, 'phc_test');
		vi.stubEnv(POSTHOG_HOST_VAR, 'https://example.invalid');
		vi.spyOn(Math, 'random').mockReturnValue(0);
		const capture = vi.fn().mockResolvedValue(undefined);
		setApiAnalyticsCaptureForTests(capture);
		schedulePublicApiUse(
			new Request('http://test/api/v1/current', {
				headers: { 'x-posthog-distinct-id': 'browser-anon-9' },
			}),
			'/api/v1/current',
			200,
		);
		await vi.waitFor(() => expect(capture).toHaveBeenCalledOnce());
		expect(capture.mock.calls[0]?.[0]?.distinctId).toBe('browser-anon-9');
	});

	it('still returns the handler response when capture throws', async () => {
		vi.stubEnv(POSTHOG_KEY_VAR, 'phc_test');
		vi.stubEnv(POSTHOG_HOST_VAR, 'https://example.invalid');
		vi.spyOn(Math, 'random').mockReturnValue(0);
		setApiAnalyticsCaptureForTests(async () => {
			throw new Error('posthog down');
		});
		const GET = withPublicApiAnalytics('/api/v1/methodology', async () => new Response('ok'));
		await expect(GET(new Request('http://test/api/v1/methodology'))).resolves.toMatchObject({
			status: 200,
		});
	});
});
