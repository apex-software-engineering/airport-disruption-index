import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { DocBody } from './doc-body';

describe('a doc rendered at its page’s one instant (Sol #39 r1, finding 3)', () => {
	it('shows the version in effect at the instant it is given, never by the clock', async () => {
		const at = async (instant: string) =>
			renderToStaticMarkup(await DocBody({ name: 'methodology', now: new Date(instant) }));
		expect(await at('2026-12-31T23:59:59.999Z')).not.toContain(
			'The sections below describe v2.0.0',
		);
		expect(await at('2027-01-01T00:00:00.000Z')).toContain('The sections below describe v2.0.0');
	});
});
