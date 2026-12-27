'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import posthog from 'posthog-js';
import { Suspense, useEffect } from 'react';

import {
	analyticsConfig,
	isApiInterestHref,
	mainFeatureForPath,
	sanitizedPageUrl,
	sanitizedReferrer,
	utmFromSearch,
} from '@/lib/analytics';

const SOURCE_KEY = 'adi_visitor_source';
const FEATURE_KEY = 'adi_main_feature_used';

function capture(event: string, properties?: Record<string, string>): void {
	try {
		if (analyticsConfig() === null) return;
		posthog.capture(event, properties);
	} catch {
		// A failed capture must not break navigation or clicks.
	}
}

function AnalyticsTracker() {
	const pathname = usePathname();
	const searchParams = useSearchParams();
	const search = searchParams.toString();

	useEffect(() => {
		if (analyticsConfig() === null) return;
		const href = `${window.location.origin}${pathname}${search === '' ? '' : `?${search}`}`;
		const pageUrl = sanitizedPageUrl(href);
		const utm = utmFromSearch(search);
		capture('$pageview', { $current_url: pageUrl, ...utm });

		try {
			if (sessionStorage.getItem(SOURCE_KEY) === null) {
				sessionStorage.setItem(SOURCE_KEY, '1');
				const source = sanitizedReferrer(document.referrer);
				capture('visitor_source', {
					...(source ?? {}),
					...utm,
				});
			}
		} catch {
			capture('visitor_source', { ...utm });
		}

		const feature = mainFeatureForPath(pathname);
		if (feature !== null) {
			try {
				if (localStorage.getItem(FEATURE_KEY) === null) {
					localStorage.setItem(FEATURE_KEY, feature);
					capture('main_feature_used', { feature });
				}
			} catch {
				capture('main_feature_used', { feature });
			}
		}

		if (pathname === '/docs/api') capture('api_interest', { source: 'api_docs' });
		if (pathname === '/contact') capture('contact_viewed', { source: 'contact_page' });
	}, [pathname, search]);

	useEffect(() => {
		if (analyticsConfig() === null) return;
		const onClick = (event: MouseEvent) => {
			const target = event.target;
			if (!(target instanceof Element)) return;
			const link = target.closest('a');
			if (link === null) return;
			const href = link.getAttribute('href');
			if (href === null) return;
			if (isApiInterestHref(href)) capture('api_interest', { source: 'link' });
			if (href.startsWith('mailto:')) capture('contact_clicked', { source: 'mailto' });
		};
		document.addEventListener('click', onClick);
		return () => document.removeEventListener('click', onClick);
	}, []);

	return null;
}

/** Page views and a few explicit actions. Renders nothing; missing keys leave it idle. */
export function Analytics() {
	return (
		<Suspense fallback={null}>
			<AnalyticsTracker />
		</Suspense>
	);
}
