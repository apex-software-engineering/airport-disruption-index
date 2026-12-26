import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { IndicativeIncomplete } from './indicative-incomplete';

describe('the indicative series when stored objects cannot be served (Sol #38 r1, finding 3)', () => {
	it('says how many objects were not served and where they are named', () => {
		const html = renderToStaticMarkup(
			<IndicativeIncomplete
				misfiled={{ problem: 'misfiled_indicative', objects: ['indicative/2.0.0/2026-11-21.json'] }}
			/>,
		);
		expect(html.replace(/<[^>]*>/g, '')).toContain(
			'One stored indicative object could not be served as its day’s print. A day with no other print is not shown. The object is listed as',
		);
		expect(html).toContain('href="/api/v1/indicative/history"');
	});

	it('says nothing when every stored day was read', () => {
		expect(renderToStaticMarkup(<IndicativeIncomplete misfiled={undefined} />)).toBe('');
	});
});
