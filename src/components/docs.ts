/**
 * The repo's docs/*.md files are the single source of truth for the methodology, sources,
 * incident-log and legal prose; the site renders them as they are. Cross-links between docs become site
 * routes, and headings get GitHub-style ids so `methodology.md#source` lands on the same section.
 * A methodology notice's passages are gated to its instant, and a release's description to when it
 * takes effect (`gateNotices`).
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { Marked, type Tokens } from 'marked';

import { effectiveAt } from '@/lib/index/calendar';
import { isActiveIn, isNoticePublished, type Methodology } from '@/lib/index/methodology';
import { RELEASES } from '@/lib/index/releases';

/** Each rendered doc and the route that renders it. */
export const DOC_ROUTES = {
	methodology: '/methodology',
	sources: '/sources',
	incidents: '/incidents',
	terms: '/terms',
	privacy: '/privacy',
	disclaimer: '/disclaimer',
	independence: '/independence',
} as const;
export type DocName = keyof typeof DOC_ROUTES;

const DOCS_DIR = path.join(process.cwd(), 'docs');

/** GitHub's heading anchor: lowercase, punctuation dropped, spaces to hyphens. */
export function headingId(text: string): string {
	return text
		.trim()
		.toLowerCase()
		.replace(/[^\p{Letter}\p{Number}\s_-]/gu, '')
		.replace(/\s/g, '-');
}

function isDocName(name: string): name is DocName {
	return Object.hasOwn(DOC_ROUTES, name);
}

export const DOC_NAMES: readonly DocName[] = Object.keys(DOC_ROUTES).filter(isDocName);

/** Absolute and in-page links pass through; a link to another doc becomes its route. */
export function siteHref(href: string): string {
	if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('#') || href.startsWith('/'))
		return href;
	const [file = '', hash] = href.split('#');
	const name = file.replace(/^\.\//, '').replace(/\.md$/, '');
	if (!file.endsWith('.md') || !isDocName(name)) {
		throw new Error(`docs link ${href} has no page on the site; link a URL or another doc`);
	}
	return hash === undefined ? DOC_ROUTES[name] : `${DOC_ROUTES[name]}#${hash}`;
}

const escapeAttribute = (value: string) =>
	value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

const marked = new Marked({
	gfm: true,
	renderer: {
		heading({ tokens, depth, text }: Tokens.Heading) {
			return `<h${depth} id="${escapeAttribute(headingId(text))}">${this.parser.parseInline(tokens)}</h${depth}>\n`;
		},
		link({ href, title, tokens }: Tokens.Link) {
			const titleAttribute = title ? ` title="${escapeAttribute(title)}"` : '';
			return `<a href="${escapeAttribute(siteHref(href))}"${titleAttribute}>${this.parser.parseInline(tokens)}</a>`;
		},
	},
});

/** `<!-- include FILE -->`, or `<!-- include FILE annex VERSION -->`, alone on its line. */
const INCLUDE = /^<!-- include ([\w-]+\.md)(?: annex (\S+))? -->$/gm;

/**
 * A doc's markdown with its includes resolved. `<!-- include FILE -->` is replaced by docs/FILE,
 * so one text can sit in two places: the v1.0.0 description in place until v2.0.0 takes effect,
 * and in the annex from then. FILE is a plain name in docs/ (the deployment ships only that
 * folder), and an included file includes nothing. Anything else that looks like an include is an
 * error, so a mistyped one can never drop its text quietly. Links the file writes as
 * `methodology.md#…`, which are right where it is read on its own, become in-page links.
 */
export async function readDoc(name: DocName): Promise<string> {
	const doc = await readFile(path.join(DOCS_DIR, `${name}.md`), 'utf8');
	return resolveIncludes(doc, `docs/${name}.md`, (file) =>
		readFile(path.join(DOCS_DIR, file), 'utf8'),
	);
}

/** `readDoc`'s include resolution, over any reader of docs/ files (`read` gets a plain name). */
export async function resolveIncludes(
	doc: string,
	where: string,
	read: (file: string) => Promise<string>,
): Promise<string> {
	const files = new Map<string, string>();
	for (const [, file] of doc.matchAll(INCLUDE)) {
		if (file === undefined || files.has(file)) continue;
		const text = await read(file);
		if (/<!--\s*include\b/.test(text)) throw new Error(`docs/${file} includes another file`);
		files.set(file, text.trimEnd().replaceAll('](methodology.md#', '](#'));
	}
	const resolved = doc.replace(INCLUDE, (_, file: string, annexOf: string | undefined) => {
		const text = files.get(file);
		if (text === undefined) throw new Error(`docs/${file} was not read`);
		return annexOf === undefined ? text : asAnnex(text, annexOf);
	});
	if (/<!--\s*include\b/.test(resolved))
		throw new Error(`${where} holds an include that is not \`<!-- include FILE.md -->\``);
	return resolved;
}

/**
 * `text` as an annex: each heading one level down and marked "(VERSION)", so its ids never collide
 * with the text it was replaced by, and each link to one of its own headings retargeted to the
 * renamed one, so the annex's links stay inside the annex.
 */
function asAnnex(text: string, version: string): string {
	const renamed = new Map<string, string>();
	const headed = text.replace(/^(#{2,5}) (.*)$/gm, (_, hashes: string, title: string) => {
		const annexTitle = `${title} (${version})`;
		renamed.set(headingId(title), headingId(annexTitle));
		return `#${hashes} ${annexTitle}`;
	});
	return headed.replace(/\]\(#([^)\s]+)\)/g, (link: string, id: string) => {
		const target = renamed.get(id);
		return target === undefined ? link : `](#${target})`;
	});
}

/**
 * A notice's passages, marked in the markdown with HTML comments (invisible on GitHub), appear on
 * the site together at the release's `noticePublishedAt`, with everything else the notice gates:
 * - `<!-- notice 2.0.0 -->…<!-- /notice -->` from that instant, while the release stands;
 * - `<!-- before-notice 2.0.0 -->…<!-- /before-notice -->` otherwise: until the instant, and again
 *   once the release is withdrawn, so withdrawn rules are never shown as upcoming;
 * - `<!-- log 2.0.0 -->…<!-- /log -->` from that instant for good: the incident log never drops
 *   an entry, a withdrawn release's announcement included.
 * And by when the release takes effect, so the page describes the version in effect at every
 * instant:
 * - `<!-- upcoming 2.0.0 -->…<!-- /upcoming -->` from the notice instant, while the release stands,
 *   until it takes effect: what only the notice period says ("scheduled for…");
 * - `<!-- effect 2.0.0 -->…<!-- /effect -->` from the release's `effectiveAt`, once its cutover is
 *   activated (announced, not withdrawn): a postponement moves the instant with it;
 * - `<!-- before-effect 2.0.0 -->…<!-- /before-effect -->` otherwise.
 * And `<!-- repo 2.0.0 -->…<!-- /repo -->` never: a note for readers of the source file, who see
 * every passage at once (the markers are invisible there).
 * Malformed markers are an error, never silently shown or hidden (`checkNoticeMarkers`).
 */
export function gateNotices(markdown: string, now: Date): string {
	return gateNoticesIn(markdown, now, RELEASES);
}

/** `gateNotices` over a given registry. */
export function gateNoticesIn(
	markdown: string,
	now: Date,
	releases: readonly Methodology[],
): string {
	checkNoticeMarkers(markdown, releases);
	const gated = markdown.replace(PASSAGE, (_, kind: string, version: string, passage: string) => {
		const release = releases.find((candidate) => candidate.parameters.version === version);
		if (release === undefined) throw new Error(`docs mark a notice of ${version}, no release`);
		const published = isNoticePublished(release, now);
		const standing = published && !release.withdrawn;
		const inEffect = isActiveIn(releases)(release) && now >= effectiveAt(release, releases);
		const shown = {
			notice: standing,
			'before-notice': !standing,
			log: published,
			upcoming: standing && !inEffect,
			effect: inEffect,
			'before-effect': !inEffect,
			repo: false,
		}[kind];
		if (shown === undefined) throw new Error(`docs mark an unknown passage kind ${kind}`);
		return shown ? passage : '';
	});
	// Every marker was strict and so was consumed: anything marker-like left over is an error.
	if (MARKER_LIKE.test(gated))
		throw new Error('docs leave a notice marker the gate did not consume');
	return gated;
}

/** Every passage kind `gateNoticesIn` knows, as a regex alternation. */
const KINDS = 'notice|before-notice|log|upcoming|effect|before-effect|repo';

/** A passage, from its opening marker to its closing one. */
const PASSAGE = new RegExp(`<!-- (${KINDS}) (\\S+) -->\n([\\s\\S]*?)<!-- \\/\\1 -->\n?`, 'g');

/** Where anything marker-like begins, whether or not it is ever closed by `-->`. */
const MARKER_START = new RegExp(`<!--\\s*\\/?\\s*(?:${KINDS})\\b`);

/** Anything that looks like a notice marker, in whatever spacing. */
const MARKER_LIKE = new RegExp(`${MARKER_START.source}[^]*?-->`);

/** The one form a marker may take: `<!-- kind version -->` opens, `<!-- /kind -->` closes. */
const STRICT_MARKER = new RegExp(`^<!-- (\\/?)(${KINDS})(?: (\\S+))? -->$`);

/**
 * Every notice marker, checked as a structure before anything is hidden. Each must be in the one
 * strict form on a line of its own (LF line ends); each opener names a registered release and is
 * closed, by the matching closer, before the next opener. Any other spacing, nesting, a stray or
 * mismatched closer, or an opener left open throws, so no malformed marker can show a passage early.
 */
function checkNoticeMarkers(markdown: string, releases: readonly Methodology[]): void {
	// Every marker-like opening must start a complete marker: one with no `-->` is never consumed by
	// the gate, so it would leave what follows it shown.
	const complete = new Set(
		[...markdown.matchAll(new RegExp(MARKER_LIKE.source, 'g'))].map((match) => match.index),
	);
	for (const start of markdown.matchAll(new RegExp(MARKER_START.source, 'g'))) {
		if (!complete.has(start.index))
			throw new Error(`docs hold an unterminated notice marker at offset ${start.index}`);
	}
	let open: { kind: string; version: string } | null = null;
	for (const match of markdown.matchAll(new RegExp(MARKER_LIKE.source, 'g'))) {
		const marker = match[0];
		const strict = STRICT_MARKER.exec(marker);
		const before = match.index === 0 ? '\n' : markdown[match.index - 1];
		const after = markdown[match.index + marker.length];
		if (strict === null || before !== '\n' || (after !== '\n' && after !== undefined))
			throw new Error(
				`docs hold ${JSON.stringify(marker)}, not a notice marker on a line of its own`,
			);
		const [, closing, kind, version] = strict;
		if (closing === '/') {
			if (open === null || open.kind !== kind || version !== undefined)
				throw new Error(`docs close ${JSON.stringify(marker)} with no matching open marker`);
			open = null;
		} else {
			if (open !== null)
				throw new Error(`docs open ${JSON.stringify(marker)} inside ${open.kind} ${open.version}`);
			if (version === undefined || kind === undefined)
				throw new Error(`docs open ${JSON.stringify(marker)} without a version`);
			if (!releases.some((release) => release.parameters.version === version))
				throw new Error(`docs mark a notice of ${version}, no release`);
			open = { kind, version };
		}
	}
	if (open !== null) throw new Error(`docs leave ${open.kind} ${open.version} unclosed`);
}

/** A doc as the site renders it at `now`. */
export async function renderDoc(name: DocName, now: Date): Promise<string> {
	return marked.parse(gateNotices(await readDoc(name), now), { async: true });
}
