/**
 * The OBW point being held right now (backend/obw/live.py), polled while this
 * page's run goes, so the chart shows the max hold filling in rather than
 * only the finished trace.
 */
import { useQuery } from '@tanstack/react-query'
import { http } from '../../api/client'
import type { ObwMeasured, ObwResultRow } from '../../store/obwPageStore'

export interface ObwLive<R extends ObwMeasured = ObwResultRow> {
  uid: string
  seq: number
  held_s: number
  hold_s: number
  row: R
}

/** Twice a second: the backend reads the trace every 0.5 s of the hold. */
const LIVE_POLL_MS = 500

export function useObwLive<R extends ObwMeasured = ObwResultRow>(running: boolean, uid: string): ObwLive<R> | null {
  const data = useQuery({
    queryKey: ['sequence', 'obw-live'],
    queryFn: () => http<Partial<ObwLive<R>>>('/sequence/obw-live'),
    enabled: running,
    refetchInterval: running ? LIVE_POLL_MS : false,
    refetchIntervalInBackground: true,
  }).data
  return running && data?.uid === uid && data.row ? (data as ObwLive<R>) : null
}
