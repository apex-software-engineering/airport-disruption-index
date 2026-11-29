import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { GET } from './route';

let root: string;

beforeEach(async () => {
	root = await mkdtemp(path.join(tmpdir(), 'adi-history-'));
	vi.stubEnv('ADI_DATA_DIR', root);
});
afterEach(async () => {
	vi.unstubAllEnvs();
	await rm(root, { recursive: true, force: true });
});

it('returns an empty history, not an error, for a range entirely before the first release', async () => {
	const response = await GET(
		new Request('http://test/api/v1/history?from=2026-10-01&to=2026-10-31'),
	);
	expect(response.status).toBe(200);
	expect(await response.json()).toEqual({
		from: '2026-10-01',
		to: '2026-10-31',
		methodologyVersion: null,
		days: [],
	});
});

it('names the methodology in effect at the end of a range that reaches it', async () => {
	const response = await GET(
		new Request('http://test/api/v1/history?from=2026-11-01&to=2026-11-20'),
	);
	expect(response.status).toBe(200);
	expect(await response.json()).toMatchObject({ methodologyVersion: '1.0.0', days: [] });
});

it('ends the default range at the latest day whose cutoff has passed, across the cutover (Sol #44 r1, finding 4)', async () => {
	const defaultTo = async (now: string) => {
		vi.useFakeTimers({ now: new Date(now), toFake: ['Date'] });
		try {
			return (
				(await (await GET(new Request('http://test/api/v1/history'))).json()) as { to: string }
			).to;
		} finally {
			vi.useRealTimers();
		}
	};
	// v1: a UTC day settles at 00:30Z the next day.
	expect(await defaultTo('2026-11-29T00:29:59Z')).toBe('2026-11-27');
	expect(await defaultTo('2026-11-29T00:30:00Z')).toBe('2026-11-28');
	// The cutover: 2026-12-31 (v1) settles at 00:30Z on 01-01; ET day 2027-01-01 at 05:30Z on 01-02.
	expect(await defaultTo('2027-01-01T03:00:00Z')).toBe('2026-12-31');
	expect(await defaultTo('2027-01-02T00:01:00Z')).toBe('2026-12-31');
	expect(await defaultTo('2027-01-02T05:29:59Z')).toBe('2026-12-31');
	expect(await defaultTo('2027-01-02T05:30:00Z')).toBe('2027-01-01');
});
