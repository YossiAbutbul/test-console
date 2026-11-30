import { lazyOnOpen } from '../../lib/lazyOnOpen'

/** `BleGraphModal`, loaded on first open: it pulls in recharts, as the other
 *  CW pages' graph does (power/LazyResultsGraphModal). */
export const BleGraphModal = lazyOnOpen(() => import('./BleGraphModal'), 'BleGraphModal')
