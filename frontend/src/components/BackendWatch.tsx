/**
 * A standing notice while the backend does not answer.
 *
 * Every run belongs to the backend, so when it is restarted or crashes a run
 * page kept showing its last "running" state and its ETA kept counting, with
 * nothing anywhere to say the numbers had stopped meaning anything. Renders
 * nothing; the notice is the whole of it, and it clears itself on recovery.
 */
import { useEffect, useRef } from 'react'
import { useNotify } from '../context/NotifyContext'
import { useBackendDown } from '../lib/useRunStatus'

const KEY = 'backend-down'

export function BackendWatch() {
  const down = useBackendDown()
  const notify = useNotify()
  const since = useRef<string | null>(null)
  useEffect(() => {
    if (down) {
      since.current ??= new Date().toLocaleTimeString()
      notify.notice(KEY, 'error',
        // Two short facts: since when, and what happens to a run. The full
        // account (picked back up by its page, lost on a restart) ran to
        // three lines in a corner notice.
        `No answer since ${since.current}. A running test resumes when it answers, unless it was restarted.`,
        'Backend not answering')
    } else if (since.current) {
      since.current = null
      notify.notice(KEY, 'error', null)
    }
  }, [down, notify])
  return null
}
