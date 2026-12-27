import type { Metadata } from 'next';

import { DocBody } from '@/components/doc-body';

export const metadata: Metadata = { title: 'Privacy' };

export default function PrivacyPage() {
	return <DocBody name='privacy' now={new Date()} />;
}
