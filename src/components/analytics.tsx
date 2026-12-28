'use client';

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';

import { trackClick, trackPage } from '@/lib/browser-analytics';

/** Page views and link clicks. Rendered only when analytics is configured; draws nothing. */
export function Analytics() {
	const pathname = usePathname();
	useEffect(() => trackPage(pathname), [pathname]);
	useEffect(() => {
		document.addEventListener('click', trackClick);
		return () => document.removeEventListener('click', trackClick);
	}, []);
	return null;
}
