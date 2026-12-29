import { withPublicApiAnalytics } from '@/server/analytics';
import { CACHE, json } from '@/server/http';
import { storeFromEnv } from '@/server/storage';
import { currentView } from '@/server/views';

export const dynamic = 'force-dynamic';

export const GET = withPublicApiAnalytics('/api/v1/current', async () => {
	return json(await currentView(storeFromEnv(), new Date()), CACHE.live);
});
