/** The browser's PostHog events. The layout renders their only caller, and only with a key. */
import type { PostHogConfig } from 'posthog-js';

import { allowedEvent, ANALYTICS_APP, analyticsConfig } from './analytics';

/**
 * Explicit events only. The PostHog project is shared with other apps, so everything its settings
 * could switch on is off here, and no remote config or script is loaded.
 */
const OPTIONS: Partial<PostHogConfig> = {
	defaults: '2026-08-30',
	before_send: allowedEvent,
	person_profiles: 'identified_only',
	// The visitor ID is this site's own. The cookie stays on this host, and its name differs from the
	// default (the key all apps share), so another app's cookie on apexsofteng.com is not read.
	cross_subdomain_cookie: false,
	persistence_name: ANALYTICS_APP,
	autocapture: false,
	capture_pageview: false,
	capture_pageleave: false,
	capture_dead_clicks: false,
	capture_exceptions: false,
	capture_heatmaps: false,
	capture_performance: false,
	rageclick: false,
	disable_session_recording: true,
	disable_surveys: true,
	advanced_disable_flags: true,
	disable_external_dependency_loading: true,
};

async function start() {
	const config = analyticsConfig();
	if (config === null) return null;
	const { default: posthog } = await import('posthog-js');
	posthog.init(config.key, { api_host: config.host, ...OPTIONS });
	return posthog;
}

let started: ReturnType<typeof start> | undefined;

/** Never throws and never waits: a blocked or failing SDK only loses the event. */
function capture(event: string, properties?: Record<string, string>): void {
	started ??= start();
	started.then((posthog) => posthog?.capture(event, properties)).catch(() => {});
}

const FEATURES: Partial<Record<string, string>> = {
	'/': 'index_chart',
	'/methodology': 'methodology',
	'/docs/api': 'api_docs',
};
const FEATURE_KEY = 'adi_main_feature_used';
let featureUsed = false;

/** True once per browser, or once per page load where the visitor blocks site data. */
function isFirstFeatureUse(): boolean {
	if (featureUsed) return false;
	featureUsed = true;
	try {
		if (localStorage.getItem(FEATURE_KEY) !== null) return false;
		localStorage.setItem(FEATURE_KEY, '1');
	} catch {
		// Blocked storage: count it for this page load.
	}
	return true;
}

export function trackPage(pathname: string): void {
	capture('$pageview', { $current_url: window.location.href });
	const feature = FEATURES[pathname];
	if (feature !== undefined && isFirstFeatureUse()) capture('main_feature_used', { feature });
}

export function trackClick({ target }: MouseEvent): void {
	const link = target instanceof Element ? target.closest('a') : null;
	if (!(link instanceof HTMLAnchorElement)) return;
	if (link.protocol === 'mailto:') capture('contact_clicked', { source: 'mailto' });
	if (link.origin !== window.location.origin) return;
	if (link.pathname === '/docs/api' || link.pathname.startsWith('/api/v1/'))
		capture('api_interest', { source: 'link' });
}
