import posthog from 'posthog-js';

import { ANALYTICS_APP, analyticsConfig, BROWSER_POSTHOG_OPTIONS } from '@/lib/analytics';

const config = analyticsConfig();
if (config !== null) {
	try {
		posthog.init(config.key, {
			api_host: config.host,
			defaults: '2026-08-30',
			...BROWSER_POSTHOG_OPTIONS,
		});
		posthog.register({ app: ANALYTICS_APP });
	} catch {
		// Analytics must never keep the site from loading.
	}
}
