import { describe, expect, it } from 'vitest';

import { METHODOLOGY_V1, METHODOLOGY_V2, RELEASES, release } from '@/lib/index/releases';
import { addDays } from '@/lib/index/time';
import { noticeDate, noticeHeadline } from '@/lib/notice-readback';

import {
	DOC_NAMES,
	DOC_ROUTES,
	gateNotices,
	gateNoticesIn,
	headingId,
	readDoc,
	renderDoc,
	resolveIncludes,
	siteHref,
} from './docs';

/** Either side of v2.0.0's notice instant (noticePublishedAt). */
const BEFORE = new Date('2026-11-28T23:59:59.999Z');
const FROM = new Date('2026-11-29T00:00:00.000Z');
/** Either side of v2.0.0's effective instant, the one instant the docs still change at. */
const LAST_V1 = new Date('2026-12-31T23:59:59.999Z');
const E_AT = new Date('2027-01-01T00:00:00.000Z');
const INSTANTS = [
	['just before v2.0.0 takes effect', LAST_V1],
	['from the instant it does', E_AT],
] as const;

describe('docs rendering', () => {
	it('gives headings GitHub-style ids', () => {
		expect(headingId('History / backfill')).toBe('history--backfill');
		expect(headingId('Carry/suspend ladder')).toBe('carrysuspend-ladder');
		expect(headingId('Source')).toBe('source');
	});

	it('maps doc links to site routes and leaves other links alone', () => {
		expect(siteHref('sources.md')).toBe('/sources');
		expect(siteHref('independence.md')).toBe('/independence');
		expect(siteHref('privacy.md')).toBe('/privacy');
		expect(siteHref('methodology.md#source')).toBe('/methodology#source');
		expect(siteHref('https://aspm.faa.gov/x.html')).toBe('https://aspm.faa.gov/x.html');
		expect(siteHref('#versioning')).toBe('#versioning');
		expect(() => siteHref('../fixtures/feed/README.md')).toThrow(/no page on the site/);
	});

	it.each(DOC_NAMES.flatMap((name) => INSTANTS.map(([when, now]) => [name, when, now] as const)))(
		'renders docs/%s.md %s, with one title',
		async (name, _, now) => {
			expect((await renderDoc(name, now)).match(/<h1 id=/g)).toHaveLength(1);
		},
	);

	it.each(INSTANTS)(
		'shows both versions’ settlement rules and the indicative proof %s, under a versionless title',
		async (_, now) => {
			const page = await renderDoc('methodology', now);
			expect(page).toContain('>Airport Disruption Index — methodology</h1>');
			expect(page).toContain('id="settlement-rules-v200-et-days-from-2027-01-01"');
			expect(page).toContain('id="settlement-rules-v100-utc-days-2026-11-17-to-2026-12-31"');
			expect(page).toContain('npm run reproduce -- --indicative &lt;date&gt; --dir attestations');
			expect(page).toContain('00:00 America/New_York under v2.0.0 rule 4');
			expect(page).toContain('Deploy a cutover before it takes effect, and never late.');
		},
	);

	it('gates no passage of any doc on v2.0.0’s notice, which can no longer change (#52)', async () => {
		for (const name of DOC_NAMES) {
			expect(await readDoc(name), name).not.toMatch(
				/<!-- (?:before-notice|notice|upcoming|log) 2\.0\.0 -->/,
			);
		}
	});

	it('records the deployment that activated v2.0.0’s cutover on its incidents entry', async () => {
		const log = (await renderDoc('incidents', E_AT)).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ');
		const entry = log.slice(log.indexOf('methodology v2.0.0 announced'), log.indexOf('issue #11'));
		expect(entry).toContain('conditional on two things, and both were met.');
		expect(entry).toContain(
			'at commit 1f9541d00edd3338d555d9052e27c34947d27b8f, production deployment ready at 2026-11-29T09:10:35Z',
		);
	});

	it('reads the same on the incident log before and after v2.0.0 takes effect (#52)', async () => {
		const log = await renderDoc('incidents', LAST_V1);
		expect(await renderDoc('incidents', E_AT)).toBe(log);
		const text = log.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ');
		expect(text).toContain('v2.0.0&#39;s effective instant is 00:00Z of a UTC day');
		expect(text).toContain('Neither was, so v2 can no longer be postponed or withdrawn');
		// The notice period's own tense, wrong from the effective instant on.
		expect(text).not.toMatch(
			/v2(?:\.0\.0)? (?:still )?takes effect|it takes effect|holds only if|is scheduled|Until then|v1\.0\.0 continues/,
		);
	});

	it('states each announced release’s N on its incidents entry, as the registry has it', async () => {
		const incidents = await renderDoc('incidents', FROM);
		for (const later of RELEASES.slice(1)) {
			if (later.announcedAt === null) continue;
			expect(incidents).toContain(`It was public from\n${later.announcedAt}</strong>`);
		}
	});

	it('refuses nested, stray or mismatched notice markers before hiding anything (Sol #39 r1, finding 4)', () => {
		for (const malformed of [
			// An unclosed outer block around a closed inner one: its tail must never leak early.
			'<!-- notice 2.0.0 -->\na\n<!-- notice 2.0.0 -->\nb\n<!-- /notice -->\nsecret\n',
			'<!-- notice 2.0.0 -->\na\n<!-- before-notice 2.0.0 -->\nb\n<!-- /before-notice -->\n<!-- /notice -->\n',
			'text\n<!-- /notice -->\n',
			'<!-- notice 2.0.0 -->\na\n<!-- /before-notice -->\n',
		]) {
			expect(() => gateNotices(malformed, BEFORE), malformed).toThrow();
		}
	});

	it('shows a withdrawn release’s passages as before its notice, but keeps its log entry (Opus #39 r1, finding 5)', () => {
		const doc =
			'<!-- before-notice 2.0.0 -->\nv1 only\n<!-- /before-notice -->\n' +
			'<!-- notice 2.0.0 -->\nv2 rules\n<!-- /notice -->\n' +
			'<!-- log 2.0.0 -->\nannounced\n<!-- /log -->\n';
		const registry = (withdrawn: boolean) => [
			release(METHODOLOGY_V1, '2026-11-17'),
			release(METHODOLOGY_V2, '2027-01-01', {
				noticePublishedAt: '2026-11-29T00:00:00.000Z',
				withdrawn,
			}),
		];
		expect(gateNoticesIn(doc, FROM, registry(false))).toBe('v2 rules\nannounced\n');
		expect(gateNoticesIn(doc, FROM, registry(true))).toBe('v1 only\nannounced\n');
		expect(gateNoticesIn(doc, BEFORE, registry(false))).toBe('v1 only\n');
	});

	it('dates each notice with its instant’s UTC date, in the log and the version history (Opus #39 r1, finding 1)', async () => {
		const history = (await readDoc('methodology')).replace(/\s+/g, ' ');
		for (const notified of RELEASES.filter((r) => r.noticePublishedAt !== null)) {
			expect(history).toContain(`announced ${noticeDate(notified)}`);
			expect(noticeHeadline(notified).startsWith(`${noticeDate(notified)}: `)).toBe(true);
		}
	});

	it.each([
		['a trailing space', '<!-- notice 2.0.0 --> \nhidden\n<!-- /notice -->\n'],
		['CRLF line ends', '<!-- notice 2.0.0 -->\r\nhidden\r\n<!-- /notice -->\r\n'],
		['a double space after the opener', '<!--  notice 2.0.0 -->\nhidden\n<!-- /notice -->\n'],
		['a double space before the version', '<!-- notice  2.0.0 -->\nhidden\n<!-- /notice -->\n'],
		['a closer without spaces', '<!-- notice 2.0.0 -->\nhidden\n<!--/notice-->\n'],
		['a closer with a double space', '<!-- log 2.0.0 -->\nhidden\n<!-- /log  -->\n'],
	])('refuses a marker in any form but the exact one: %s (Opus #39 r2, finding 1)', (_, doc) => {
		expect(() => gateNotices(doc, BEFORE)).toThrow();
	});

	it('refuses a notice marker naming no release, or left unclosed', () => {
		expect(() => gateNotices('<!-- notice 9.9.9 -->\nx\n<!-- /notice -->\n', FROM)).toThrow(
			'docs mark a notice of 9.9.9, no release',
		);
		expect(() => gateNotices('<!-- notice 2.0.0 -->\nx\n', FROM)).toThrow('unclosed');
	});

	it('documents every registered version, with its parameter hash, in the version history', async () => {
		const doc = await readDoc('methodology');
		const history = doc.slice(
			doc.indexOf('## Version history'),
			doc.indexOf('## What is published'),
		);
		for (const release of RELEASES) {
			expect(history).toContain(`v${release.parameters.version}`);
			expect(history).toContain(release.parameterHash);
		}
	});

	it('publishes no provisional rule (design §7)', async () => {
		expect(await readDoc('methodology')).not.toContain('PROVISIONAL');
	});

	it('announces each published notice with the headline its readback looks for', async () => {
		const log = (await renderDoc('incidents', FROM)).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ');
		for (const release of RELEASES.filter((r) => r.noticePublishedAt !== null)) {
			expect(log).toContain(noticeHeadline(release));
			expect(log).toContain(release.parameterHash);
		}
	});

	it.each(INSTANTS)(
		'resolves every in-site anchor to a heading of the target doc %s',
		async (_, now) => {
			const rendered = Object.fromEntries(
				await Promise.all(
					DOC_NAMES.map(async (name) => [DOC_ROUTES[name], await renderDoc(name, now)] as const),
				),
			);
			for (const html of Object.values(rendered)) {
				for (const [, route, hash] of html.matchAll(/href="(\/[a-z]+)#([^"]+)"/g)) {
					expect(rendered[route ?? ''], `${route}#${hash}`).toContain(`id="${hash}"`);
				}
			}
		},
	);
});

describe('the methodology described by the version in effect', () => {
	const FIRST_ET_DAY = new Date('2027-01-01T05:00:00.000Z');
	const doc =
		'<!-- before-effect 2.0.0 -->\nv1 runs\n<!-- /before-effect -->\n' +
		'<!-- effect 2.0.0 -->\nv2 runs\n<!-- /effect -->\n';
	const registry = (
		schedule: { announcedAt?: string | null; withdrawn?: boolean },
		effectiveFrom = '2027-01-01',
	) => [
		release(METHODOLOGY_V1, '2026-11-17', {
			effectiveUntil: schedule.announcedAt === null ? null : addDays(effectiveFrom, -1),
		}),
		release(METHODOLOGY_V2, effectiveFrom, {
			noticePublishedAt: '2026-11-29T00:00:00.000Z',
			announcedAt: '2026-11-29T00:16:53.625Z',
			announcedProofAt: '2026-11-29T00:29:04.000Z',
			announcedProofHeight: 978002,
			...schedule,
		}),
	];

	it('switches at the effective instant, not at the notice instant or the first ET day', () => {
		expect(gateNotices(doc, FROM)).toBe('v1 runs\n');
		expect(gateNotices(doc, LAST_V1)).toBe('v1 runs\n');
		expect(gateNotices(doc, E_AT)).toBe('v2 runs\n');
		expect(gateNotices(doc, FIRST_ET_DAY)).toBe('v2 runs\n');
	});

	it('keeps v1 described while v2 is not announced, once it is withdrawn, and until a postponed day', () => {
		expect(gateNoticesIn(doc, E_AT, registry({ announcedAt: null }))).toBe('v1 runs\n');
		expect(gateNoticesIn(doc, E_AT, registry({ withdrawn: true }))).toBe('v1 runs\n');
		const postponed = registry({}, '2027-02-01');
		expect(gateNoticesIn(doc, E_AT, postponed)).toBe('v1 runs\n');
		expect(gateNoticesIn(doc, new Date('2027-02-01T00:00:00.000Z'), postponed)).toBe('v2 runs\n');
	});

	it('shows the notice period’s own passages only from the notice until the release takes effect', () => {
		const upcoming = '<!-- upcoming 2.0.0 -->\nscheduled\n<!-- /upcoming -->\n';
		expect(gateNotices(upcoming, BEFORE)).toBe('');
		expect(gateNotices(upcoming, FROM)).toBe('scheduled\n');
		expect(gateNotices(upcoming, LAST_V1)).toBe('scheduled\n');
		expect(gateNotices(upcoming, E_AT)).toBe('');
		expect(gateNoticesIn(upcoming, LAST_V1, registry({ withdrawn: true }))).toBe('');
		expect(gateNoticesIn(upcoming, E_AT, registry({}, '2027-02-01'))).toBe('scheduled\n');
	});

	it('states the versions as scheduled until E, and as in effect from it (#51, checklist 1)', async () => {
		const flat = async (now: Date) => (await renderDoc('methodology', now)).replace(/\s+/g, ' ');
		const scheduled = await flat(LAST_V1);
		expect(scheduled).toContain('is scheduled to govern the US Eastern');
		expect(scheduled).toContain('v2.0.0, scheduled for ET day 2027-01-01');
		for (const now of [E_AT, FIRST_ET_DAY]) {
			const page = await flat(now);
			// The annex keeps v1's own words ("the scheduled run"); the description above it does not.
			const inEffect = page.slice(0, page.indexOf('id="annex-methodology-v100'));
			expect(inEffect).toContain('The sections below describe v2.0.0');
			expect(inEffect).toContain('v2.0.0, ET days from 2027-01-01, announced 2026-11-29');
			expect(inEffect).not.toContain('scheduled');
			expect(inEffect).not.toMatch(/if v2\.0\.0 takes effect|if it is postponed/);
		}
	});

	it('refuses malformed or nested effect markers', () => {
		for (const malformed of [
			// Not at the start of its line, so it is not a marker on a line of its own (Sol #51 r1, finding 6).
			'text <!-- effect 2.0.0 -->\nv2\n<!-- /effect -->\n',
			// Never closed by `-->`, which would leave what follows it shown (Sol #51 r1, finding 6).
			'<!-- before-effect 2.0.0 -->\nv1\n<!-- /before-effect -->\n<!-- effect 2.0.0\nv2 before E\n',
			'<!-- effect 2.0.0 -->\na\n',
			'<!--effect 2.0.0 -->\na\n<!-- /effect -->\n',
			'<!-- effect 2.0.0 -->\na\n<!-- /before-effect -->\n',
			'<!-- notice 2.0.0 -->\n<!-- effect 2.0.0 -->\na\n<!-- /effect -->\n<!-- /notice -->\n',
			'<!-- effect 9.9.9 -->\na\n<!-- /effect -->\n',
		]) {
			expect(() => gateNotices(malformed, E_AT), malformed).toThrow();
		}
	});

	it('names the cutover’s dates as the registry has them, so changing those fails here first (Sol #51 r1, finding 3)', () => {
		// docs/methodology.md and methodology-v1.md state these dates in prose (the transition, the
		// gap pin, the annex's range). A postponement or withdrawal changes them in the registry, and
		// must change that prose in the same PR: this fails the moment the registry moves.
		const [v1, v2] = RELEASES;
		expect([v1?.effectiveUntil, v2?.effectiveFrom, v2?.announcedAt, v2?.announcedProofAt]).toEqual([
			'2026-12-31',
			'2027-01-01',
			'2026-11-29T00:16:53.625Z',
			'2026-11-29T00:29:04.000Z',
		]);
		expect(v2?.withdrawn).toBe(false);
	});

	it('shows no note meant for readers of the source file', async () => {
		for (const now of [LAST_V1, E_AT]) {
			expect(await renderDoc('methodology', now)).not.toContain('Reading this file on GitHub');
		}
	});

	it('describes v1 until 2027-01-01T00:00Z and v2 from then, with v1 in its annex', async () => {
		// Whitespace collapsed, so a phrase that wraps in the source still matches.
		const flat = async (now: Date) => (await renderDoc('methodology', now)).replace(/\s+/g, ' ');
		const before = await flat(LAST_V1);
		expect(before).toContain('The day is the <strong>UTC</strong> day');
		expect(before).not.toContain('Annex: methodology v1.0.0');
		expect(before).not.toContain('ET day D settles');
		for (const now of [E_AT, FIRST_ET_DAY]) {
			const from = await flat(now);
			const annex = from.indexOf('id="annex-methodology-v100-utc-days-2026-11-17-to-2026-12-31"');
			expect(annex).toBeGreaterThan(0);
			const body = from.slice(0, annex);
			expect(body).toContain('per US Eastern (America/New_York) day');
			expect(body).toContain('ET day D settles <strong>30 minutes after it ends</strong>');
			expect(body).toContain('a9fa10889b35417090d909d4f60d9cb9b429a9703d1b626c1c0a95182b7a76e6');
			expect(body).not.toContain('The day is the <strong>UTC</strong> day');
			expect(body).not.toContain('D+1 00:30Z');
			expect(from.slice(annex)).toContain('The day is the <strong>UTC</strong> day');
		}
	});

	it('keeps the v1 description verbatim in the annex, only its headings renamed (Opus #51 r1, finding 1)', async () => {
		const markdown = await readDoc('methodology');
		const v1 = [
			...markdown.matchAll(
				/<!-- before-effect 2\.0\.0 -->\n\n([\s\S]*?)\n\n<!-- \/before-effect -->/g,
			),
		].map((match) => match[1] ?? '');
		const [intro, , body, , , attestations, cutoff] = v1;
		expect(body?.startsWith('## What is published')).toBe(true);
		expect(attestations?.startsWith('At 01:45Z the attest workflow')).toBe(true);
		expect(cutoff?.startsWith('**Publication cutoff.**')).toBe(true);
		const annexStart = markdown.indexOf('## Annex: methodology v1.0.0');
		const annex = markdown.slice(annexStart, markdown.indexOf('<!-- /effect -->', annexStart));
		// Headings renamed, and links to them retargeted, exactly as the annex include does.
		const renamed = (body ?? '')
			.replace(/^(#{2,3}) (.*)$/gm, '#$1 $2 (v1.0.0)')
			.replaceAll('](#revisions)', '](#revisions-v100)');
		expect(annex).toContain(`${intro}\n\n${renamed}`);
		expect(annex).toContain('[Revisions](#revisions-v100)');
		expect(annex).not.toContain('](#revisions)');
		expect(annex).toContain(`### Attestations (v1.0.0)\n\n${attestations}\n\n${cutoff}`);
		expect(annex).not.toMatch(/PROVISIONAL/);
	});

	it.each([LAST_V1, E_AT, FIRST_ET_DAY])('gives every heading a unique id at %s', async (now) => {
		const ids = [...(await renderDoc('methodology', now)).matchAll(/<h\d id="([^"]+)"/g)].map(
			(match) => match[1],
		);
		expect(new Set(ids).size).toBe(ids.length);
	});
});

describe('includes and links (Sol #51 r2, findings 1 and 2; Opus findings 1 and 3)', () => {
	const read = async (file: string) => {
		if (file === 'part.md')
			return '## Part\n\nSee [Part](#part) and [rules](methodology.md#settlement-rules).\n';
		throw new Error(`no ${file}`);
	};

	it('includes a plain docs/ name, in place or as an annex with its own links retargeted', async () => {
		expect(await resolveIncludes('<!-- include part.md -->\n', 'doc', read)).toBe(
			'## Part\n\nSee [Part](#part) and [rules](#settlement-rules).\n',
		);
		expect(await resolveIncludes('<!-- include part.md annex v1.0.0 -->\n', 'doc', read)).toBe(
			'### Part (v1.0.0)\n\nSee [Part](#part-v100) and [rules](#settlement-rules).\n',
		);
	});

	it('refuses a path outside docs/ and any include it does not understand', async () => {
		for (const doc of [
			'<!-- include ../README.md -->\n',
			'<!-- include  part.md -->\n',
			'<!-- include part.md -->trailing\n',
			'<!--include part.md -->\n',
		]) {
			await expect(resolveIncludes(doc, 'doc', read), doc).rejects.toThrow(/include/);
		}
	});

	it.each([
		new Date('2026-12-31T23:59:59.999Z'),
		new Date('2027-01-01T00:00:00.000Z'),
		new Date('2027-01-01T05:00:00.000Z'),
	])(
		'gives every in-page link of the methodology a target at %s, and keeps the annex’s inside it',
		async (now) => {
			const html = await renderDoc('methodology', now);
			const ids = new Set([...html.matchAll(/ id="([^"]+)"/g)].map((match) => match[1]));
			const links = [...html.matchAll(/href="#([^"]+)"/g)].map((match) => match[1]);
			expect(links.filter((id) => !ids.has(id))).toEqual([]);
			const annex = html.indexOf('id="annex-methodology-v100');
			if (annex < 0) return;
			expect(html.slice(annex)).toContain('href="#revisions-v100"');
			expect(html.slice(annex)).not.toContain('href="#revisions"');
		},
	);
});
