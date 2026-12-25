import { Notice } from '@/components/ui';
import type { MisfiledIndicative } from '@/server/indicative-archive';

/**
 * Said beside the indicative series when stored indicative objects could not be served as their
 * day's print. It counts objects, not days: a stray object can sit beside a day that is shown
 * (#40), so it never says a day is missing. The objects are named in the API, never hidden.
 */
export function IndicativeIncomplete({ misfiled }: { misfiled: MisfiledIndicative | undefined }) {
	if (misfiled === undefined) return null;
	const count = misfiled.objects.length;
	return (
		<div className='mb-4'>
			<Notice>
				{count === 1 ? 'One stored indicative object' : `${count} stored indicative objects`} could
				not be served as {count === 1 ? 'its day’s print' : 'their days’ prints'}.{' '}
				{count === 1 ? 'It is' : 'They are'} listed as <code>misfiled_indicative</code> at{' '}
				<a href='/api/v1/indicative/history'>/api/v1/indicative/history</a>.
			</Notice>
		</div>
	);
}
