import { parseRoundId, parseUtcDate } from '@/lib/index/time';
import { readIndicativeRound } from '@/server/indicative-archive';
import { withPublicApiAnalytics } from '@/server/analytics';
import { json, problem } from '@/server/http';
import { storeFromEnv } from '@/server/storage';
import { roundCache } from '@/server/views';

export const dynamic = 'force-dynamic';

/**
 * A round as evidence for one frozen indicative print: served only if that print lists it, with
 * the hash it lists. This is the only place a receipt from a release this code does not know is
 * served (by shape and hash), because the indicative print listed it as foreign; the default
 * round endpoint never serves one.
 */
async function getIndicativeRound(
	_request: Request,
	context: { params: Promise<{ date: string; id: string }> },
) {
	const { date, id } = await context.params;
	if (parseUtcDate(date) === null) return problem(400, `invalid date ${date}`);
	if (parseRoundId(id) === null) return problem(400, `invalid round id ${id}`);
	const round = await readIndicativeRound(storeFromEnv(), date, id);
	switch (round.kind) {
		case 'not_listed':
			return problem(404, `the indicative print of ${date} lists no round ${id}`);
		case 'unservable':
			return problem(404, round.reason);
		case 'receipt':
			return json(round.receipt, roundCache(round.receipt));
	}
}

export const GET = withPublicApiAnalytics(
	'/api/v1/indicative/days/{date}/rounds/{id}',
	getIndicativeRound,
);
