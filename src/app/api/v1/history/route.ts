import { latestSettledDay } from '@/lib/index/calendar';
import { addDays, dayStartMs, parseUtcDate } from '@/lib/index/time';
import { withPublicApiAnalytics } from '@/server/analytics';
import { CACHE, json, problem } from '@/server/http';
import { storeFromEnv } from '@/server/storage';
import { HISTORY_MAX_DAYS, historyView } from '@/server/views';

export const dynamic = 'force-dynamic';

const DEFAULT_DAYS = 30;

/** Settled days in [from, to]. Defaults to the 30 days ending with the latest day settled. */
async function getHistory(request: Request) {
	const params = new URL(request.url).searchParams;
	const to = params.get('to') ?? latestSettledDay(new Date());
	if (to === null) return problem(404, 'no settlement day has settled yet');
	if (parseUtcDate(to) === null) return problem(400, `invalid to ${to}`);
	const from = params.get('from') ?? addDays(to, 1 - DEFAULT_DAYS);
	if (parseUtcDate(from) === null) return problem(400, `invalid from ${from}`);
	const days = (dayStartMs(to) - dayStartMs(from)) / 86_400_000 + 1;
	if (days < 1 || days > HISTORY_MAX_DAYS) {
		return problem(400, `range must be 1 to ${HISTORY_MAX_DAYS} days`);
	}
	return json(await historyView(storeFromEnv(), from, to), CACHE.live);
}

export const GET = withPublicApiAnalytics('/api/v1/history', getHistory);
