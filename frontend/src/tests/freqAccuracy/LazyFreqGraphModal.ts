import { lazyOnOpen } from '../../lib/lazyOnOpen'

/** `FreqGraphModal`, loaded on first open: it pulls in recharts, as the CW
 *  pages' graph does (power/LazyResultsGraphModal). */
export const FreqGraphModal = lazyOnOpen(() => import('./FreqGraphModal'), 'FreqGraphModal')
