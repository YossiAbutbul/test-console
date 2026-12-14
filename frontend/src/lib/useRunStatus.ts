/**
 * The backend's run state, shared by every page that shows or starts a run.
 *
 * One query per question, so the five sweep panels -- all mounted, each on its
 * own page -- poll once between them, not five times over.
 */
import { useQuery } from '@tanstack/react-query'
import { runsApi, sequenceApi } from '../api/sequence'

/** While a run goes; and while none does, to notice one started elsewhere. */
export const POLL_RUNNING_MS = 1000
export const POLL_IDLE_MS = 4000

export const SEQUENCE_STATUS_KEY = ['sequence', 'status'] as const

/** The Test Sequence runner's status. A sweep page's run is a one-step
 *  sequence, so this is that run's status too. */
export function useSequenceStatus() {
  return useQuery({
    queryKey: SEQUENCE_STATUS_KEY,
    queryFn: sequenceApi.status,
    refetchInterval: (q) => (q.state.data?.state === 'running' ? POLL_RUNNING_MS : POLL_IDLE_MS),
    // A run keeps going whether or not anyone is watching; so does its poll.
    refetchIntervalInBackground: true,
  }).data
}

/**
 * The run holding the rig, of any kind ("Test Sequence", "Load Pull",
 * "Mode Sweep", "Frequency Accuracy"), or null. The backend refuses a second
 * run and a manual DUT command while one goes; this is for saying so before
 * the operator presses anything.
 */
export function useActiveRun(): string | null {
  return useQuery({
    queryKey: ['runs', 'active'],
    queryFn: runsApi.active,
    refetchInterval: (q) => (q.state.data?.run ? POLL_RUNNING_MS : POLL_IDLE_MS),
  }).data?.run ?? null
}

/**
 * Whether the backend has stopped answering the run-status poll. Shares the
 * poll above (same query key), so it costs no requests of its own.
 *
 * While the backend is away the last status is kept, so a run reads as still
 * going with its ETA counting; without this the operator could not tell
 * "running", "hung" and "lost" apart.
 *
 * Down means the last answer was a failure, by the two timestamps -- not
 * `isError`. A query that has never succeeded (the app opened with the
 * backend already away) is put back to `pending`, error cleared, at the start
 * of every refetch, so `isError` went false on each poll and true again when
 * it failed: the "not answering" notice cleared and re-posted every 4 s for
 * as long as the backend was gone. The timestamps survive a refetch.
 */
export function useBackendDown(): boolean {
  const q = useQuery({
    queryKey: SEQUENCE_STATUS_KEY,
    queryFn: sequenceApi.status,
    refetchInterval: (q) => (q.state.data?.state === 'running' ? POLL_RUNNING_MS : POLL_IDLE_MS),
    refetchIntervalInBackground: true,
  })
  return q.errorUpdatedAt > q.dataUpdatedAt
}
