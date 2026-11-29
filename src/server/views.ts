/** Read models for the public API, shaped for direct rendering. */
import { CURRENT_ADAPTER } from '@/lib/index/adapters';
import {
	collectingRelease,
	dayAt,
	dayWindow,
	effectiveAt,
	elapsedSlots,
	partitionsOf,
	publishBy,
	settlementDay,
	settlesAt,
	slotIndexIn,
	type DayWindow,
	type SettlementDay,
	upcomingRelease,
} from '@/lib/index/calendar';
import { aggregateDay, type SlotState } from '@/lib/index/day';
import {
	FIRST_INDICATIVE_DAY,
	INDICATIVE_SERIES,
	indicativeFreezesAt,
	indicativeReleaseFor,
} from '@/lib/index/indicative';
import {
	identityOf,
	methodologyOf,
	settlementReleaseOrNull,
	type DayTimeZone,
	type Methodology,
} from '@/lib/index/methodology';
import type {
	Correction,
	DailyPrint,
	IndicativePrint,
	RoundReceipt,
	RoundSummary,
	UnrecognizedList,
} from '@/lib/index/schemas';
import { addDays, parseRoundId, utcDateOf, type RoundId, type UtcDate } from '@/lib/index/time';

import {
	type HistoryRead,
	type MisfiledPrints,
	readCorrectionPrints,
	readDayIndex,
	readHistory,
	readDayPrints,
} from './archive';
import {
	type MisfiledIndicative,
	readIndicativeDay,
	readIndicativePrints,
} from './indicative-archive';
import { CACHE, DEPLOYED_COMMIT } from './http';
import type { ObjectStore } from './storage';

export const API_BASE = '/api/v1';
/** The longest span one `/api/v1/history` request returns, in days. */
export const HISTORY_MAX_DAYS = 366;
export const roundUrl = (id: string) => `${API_BASE}/rounds/${id}`;

/**
 * Today's running (provisional) value as of `now`, or, between the last day of one release and
 * the first day of the next, the transition with no value. The collection heartbeat (`asOf`,
 * `lastRound`, the latest stored round whatever day it falls in) is in both shapes.
 */
export async function currentView(store: ObjectStore, now: Date) {
	const at = dayAt(now);
	if (at.kind === 'transition') {
		return {
			status: 'transition' as const,
			asOf: now.toISOString(),
			previousDay: { ...deadlinesOf(at.previous), window: windowOf(at.previous) },
			nextDay: { date: at.next.date, window: windowOf(at.next) },
			lastRound: await heartbeat(store, now),
		};
	}
	return provisionalView(store, at, now);
}

function windowOf(window: DayWindow) {
	return { start: window.start.toISOString(), end: window.end.toISOString() };
}

/**
 * The latest round in today's UTC partition, or, while that is still empty (the first minutes
 * after 00:00Z), in yesterday's.
 */
async function heartbeat(store: ObjectStore, now: Date) {
	const today = utcDateOf(now);
	const latest = lastRoundOf((await readDayIndex(store, today)).rounds);
	return latest ?? lastRoundOf((await readDayIndex(store, addDays(today, -1))).rounds);
}

async function provisionalView(store: ObjectStore, today: SettlementDay, now: Date) {
	const { window } = today;
	const rounds = await readWindowRounds(store, window);
	const day = aggregateDay(today, rounds, now, [identityOf(today.release)]);
	const elapsed = elapsedSlots(window, now);
	// The slot open now: `pending` until its round arrives, then `observed`.
	const latestSlot: SlotState | undefined = day.slots[elapsed];
	if (latestSlot === undefined) throw new Error(`no open slot ${elapsed} on ${window.date}`);
	const deadlines = deadlinesOf(window);
	return {
		date: deadlines.date,
		asOf: now.toISOString(),
		status: 'provisional' as const,
		...settlementEnvelope(today),
		settlesAt: deadlines.settlesAt,
		publishBy: deadlines.publishBy,
		methodologyVersion: day.methodology.parameters.version,
		parameterHash: day.methodology.parameterHash,
		/** Rounds today under another methodology. Non-empty means today will print suspended. */
		foreignMethodologies: day.foreignMethodologies,
		/** Delay_type lists v1 does not know, seen in today's valid rounds. They never count. */
		unrecognizedLists: unrecognizedListsOf(rounds),
		value: day.value,
		groundStopValue: day.groundStopValue,
		airports: day.airports,
		hourly: day.hourly,
		coverage: { ...day.coverage, elapsedSlots: elapsed },
		latestSlot,
		// The collection heartbeat, never the day's window: a day that has just started (the first ET
		// day at 05:00Z) holds no round yet, though collection is live.
		lastRound: await heartbeat(store, now),
	};
}

function deadlinesOf(window: DayWindow) {
	return {
		date: window.date,
		settlesAt: settlesAt(window).toISOString(),
		publishBy: publishBy(window).toISOString(),
	};
}

/** The summaries of every stored round whose slot is in `window`, across its partitions. */
async function readWindowRounds(store: ObjectStore, window: DayWindow): Promise<RoundSummary[]> {
	const read = await Promise.all(
		partitionsOf(window).map(async (date) => ({ date, index: await readDayIndex(store, date) })),
	);
	// A summary counts only in its own partition's index, so a copied one is never a second round.
	return read.flatMap(({ date, index }) =>
		index.rounds.filter((round) => {
			const id = parseRoundId(round.roundId);
			return id !== null && id.partition === date && slotIndexIn(window, id.slotStart) !== null;
		}),
	);
}

/** The most recently fetched of `rounds`, as the heartbeat reports it. */
function lastRoundOf(rounds: readonly RoundSummary[]) {
	const last = rounds.reduce<RoundSummary | null>(
		(latest, round) => (latest === null || round.fetchedAt > latest.fetchedAt ? round : latest),
		null,
	);
	return last === null
		? null
		: {
				roundId: last.roundId,
				fetchedAt: last.fetchedAt,
				status: last.observation.status,
				receiptHash: last.receiptHash,
				url: roundUrl(last.roundId),
			};
}

type UnrecognizedSighting = UnrecognizedList & { rounds: number; lastRoundId: RoundId };

/** Each distinct unrecognized list in `rounds`, with how many rounds carried it and the latest. */
function unrecognizedListsOf(rounds: readonly RoundSummary[]): UnrecognizedSighting[] {
	const sightings = new Map<string, UnrecognizedSighting>();
	for (const round of [...rounds].sort((x, y) => x.roundId.localeCompare(y.roundId))) {
		if (round.observation.status !== 'valid') continue;
		// A list repeated within one round counts that round once.
		const lists = new Map(
			round.observation.unrecognized.map((list) => [
				JSON.stringify([list.element, list.name]),
				list,
			]),
		);
		for (const [key, list] of lists) {
			const seen = sightings.get(key)?.rounds ?? 0;
			sightings.set(key, { ...list, rounds: seen + 1, lastRoundId: round.roundId });
		}
	}
	return [...sightings.values()];
}

/** The zone a settlement day is read in: `UTC` for v1, the IANA zone for a zoned release. */
function dayZoneOf(release: Methodology): 'UTC' | DayTimeZone {
	const { day } = release.parameters;
	return day === 'utc' ? 'UTC' : day.timeZone;
}

/**
 * What every settlement response states beside the data, outside any hashed print (design §5):
 * its standing, the zone its date is read in and the exact window, so a v1 `/1` print, which
 * states neither, keeps its bytes while every client still sees both.
 */
function settlementEnvelope({ release, window }: SettlementDay) {
	return {
		standing: 'settlement' as const,
		methodologyVersion: release.parameters.version,
		day: dayZoneOf(release),
		window: windowOf(window),
	};
}

type SettlementEnvelope = ReturnType<typeof settlementEnvelope>;

export type DayView = SettlementEnvelope & {
	date: string;
	/** Objects for this date no reader serves (a stale write), under `misfiled_print`. */
	misfiled?: MisfiledPrints;
} & (
		| { status: 'settled'; print: DailyPrint; revisions: DailyPrint[] }
		| { status: 'unsettled'; settlesAt: string; publishBy: string }
	);

/** A day's current print (latest revision) with every revision kept visible. */
export async function dayView(store: ObjectStore, date: string): Promise<DayView> {
	const day = settlementDay(date);
	// One read of the day's chain: the revisions served and the objects reported outside them agree.
	const { prints: revisions, misfiled } = await readDayPrints(store, date);
	const stated = {
		date,
		...settlementEnvelope(day),
		...(misfiled === null ? {} : { misfiled }),
	};
	const print = revisions.at(-1);
	if (print === undefined) {
		const deadlines = deadlinesOf(day.window);
		return {
			...stated,
			status: 'unsettled',
			settlesAt: deadlines.settlesAt,
			publishBy: deadlines.publishBy,
		};
	}
	return { ...stated, status: 'settled', print, revisions };
}

export async function historyView(store: ObjectStore, from: UtcDate, to: UtcDate) {
	return historyWindow(await readHistory(store, from, to), from, to);
}

/** The history view of [from, to] from a history already read over a span that covers it. */
export function historyWindow({ days, misfiled }: HistoryRead, from: UtcDate, to: UtcDate) {
	return {
		from,
		to,
		/** In effect on `to` (null before the first release); each print records its own. */
		methodologyVersion: settlementReleaseOrNull(to)?.parameters.version ?? null,
		/** A history object in the range that could not be read: its days are missing here. */
		...(misfiled === null ? {} : { misfiled }),
		days: days
			.filter((day) => day.date >= from && day.date <= to)
			.map((day) => {
				// History lists only days whose release owns them (archive.readHistory).
				const settled = settlementDay(day.date);
				return {
					...day,
					...settlementEnvelope(settled),
					url: `${API_BASE}/days/${day.date}`,
				};
			}),
	};
}

/**
 * What every indicative response carries beside the data, so the series' zone and standing travel
 * with every value: never a settlement value (design §4).
 */
function indicativeEnvelope(release: Methodology) {
	const { day } = release.parameters;
	if (day === 'utc') {
		throw new Error(`${release.parameters.version} has UTC days, not an indicative series`);
	}
	return { series: INDICATIVE_SERIES, standing: 'indicative' as const, day: day.timeZone };
}

type IndicativeEnvelope = ReturnType<typeof indicativeEnvelope>;

export type IndicativeDayView =
	| { status: 'frozen'; body: IndicativeEnvelope & { date: string; print: IndicativePrint } }
	| {
			status: 'pending';
			body: IndicativeEnvelope & {
				date: string;
				status: 'pending';
				window: { start: string; end: string };
				freezesAt: string;
			};
	  }
	/**
	 * No indicative day: before the series starts, after it ends (then see the settlement print),
	 * or never frozen before its release was withdrawn.
	 */
	| { status: 'none'; date: string; reason: 'before_series' | 'series_ended' | 'withdrawn' }
	/** Its key holds something that is not its print: never served, reported (#34). */
	| { status: 'misfiled'; date: string; misfiled: MisfiledIndicative };

/** An indicative ET day: its frozen print, when it will freeze, or why it has none. */
export async function indicativeDayView(
	store: ObjectStore,
	date: string,
): Promise<IndicativeDayView> {
	const release = indicativeReleaseFor(date, { includeWithdrawn: true });
	if (release === null) {
		return {
			status: 'none',
			date,
			reason: date >= FIRST_INDICATIVE_DAY ? 'series_ended' : 'before_series',
		};
	}
	const envelope = indicativeEnvelope(release);
	const stored = await readIndicativeDay(store, date);
	if (stored.kind === 'frozen') {
		return { status: 'frozen', body: { ...envelope, date, print: stored.print } };
	}
	if (stored.kind === 'misfiled') {
		return {
			status: 'misfiled',
			date,
			misfiled: { problem: 'misfiled_indicative', objects: [stored.key] },
		};
	}
	// A withdrawn release freezes nothing more: only its published prints stay.
	if (release.withdrawn) return { status: 'none', date, reason: 'withdrawn' };
	const window = dayWindow(release, date);
	return {
		status: 'pending',
		body: {
			...envelope,
			date,
			status: 'pending',
			window: { start: window.start.toISOString(), end: window.end.toISOString() },
			freezesAt: indicativeFreezesAt(release, date).toISOString(),
		},
	};
}

/** Frozen indicative days in [from, to], with the series' zone and standing on every entry. */
export async function indicativeHistoryView(store: ObjectStore, from: string, to: string) {
	const { prints, misfiled } = await readIndicativePrints(store, from, to);
	return {
		series: INDICATIVE_SERIES,
		standing: 'indicative' as const,
		from,
		to,
		/** Stored objects in the range that are not their day's print: never listed, reported. */
		...(misfiled === null ? {} : { misfiled }),
		days: prints.map((print) => {
			const settled = print.result.status === 'suspended' ? null : print.result;
			const release = methodologyOf(print.methodologyVersion, print.parameterHash);
			if (release === null) throw new Error(`${print.date} records an unknown methodology`);
			return {
				date: print.date,
				...indicativeEnvelope(release),
				window: print.window,
				status: print.result.status,
				value: settled === null ? null : settled.value,
				groundStopValue: settled === null ? null : settled.groundStopValue,
				coveragePercent: print.coverage.percent,
				methodologyVersion: print.methodologyVersion,
				printHash: print.printHash,
				url: `${API_BASE}/indicative/days/${print.date}`,
			};
		}),
	};
}

export type CorrectionEntry = Correction &
	SettlementEnvelope & {
		date: string;
		revision: number;
		printHash: string;
		url: string;
	};

/** Every stored correction print (revision 2 or later), most recently issued first. */
export async function correctionsView(store: ObjectStore): Promise<CorrectionEntry[]> {
	return (await readCorrectionPrints(store))
		.flatMap(({ date, revision, printHash, correction }) =>
			correction === null
				? []
				: [
						{
							date,
							...settlementEnvelope(settlementDay(date)),
							revision,
							printHash,
							...correction,
							url: `${API_BASE}/days/${date}`,
						},
					],
		)
		.sort((x, y) => y.issuedAt.localeCompare(x.issuedAt));
}

/** A valid receipt is never replaced, so it caches forever; an invalid one never caches. */
export function roundCache(receipt: RoundReceipt): string {
	return receipt.observation.status === 'valid' ? CACHE.immutable : CACHE.none;
}

/**
 * The methodology in effect at `now`, the source adapter collecting now, and during a notice
 * period the upcoming release (design §5): the `upcoming` key is present only then, so outside
 * one the response is exactly the one earlier releases served. An adapter fix can change the
 * address fetched without a methodology release, so `parameters.source` is the source as of the
 * release; each receipt records the address it fetched.
 */
export function methodologyView(now: Date) {
	const { parameters, parameterHash } = collectingRelease(now);
	const upcoming = upcomingRelease(now);
	return {
		version: parameters.version,
		parameterHash,
		parameterHashAlgorithm:
			'sha256 of the canonical JSON (sorted keys, no whitespace) of parameters',
		deployedCommit: DEPLOYED_COMMIT,
		parameters,
		activeAdapter: { version: CURRENT_ADAPTER.version, url: CURRENT_ADAPTER.url },
		...(upcoming === null
			? {}
			: {
					upcoming: {
						version: upcoming.parameters.version,
						parameterHash: upcoming.parameterHash,
						effectiveFrom: upcoming.effectiveFrom,
						effectiveAt: effectiveAt(upcoming).toISOString(),
						announcedAt: upcoming.announcedAt,
					},
				}),
		notes: {
			'parameters.source':
				'the source as of this release (hashed); the address fetched now is activeAdapter.url, and each receipt records its own sourceUrl and adapterVersion',
		},
	};
}
