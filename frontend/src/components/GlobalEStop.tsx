/**
 * The toolbar's E-Stop on every page, and its keyboard shortcut (Shift+Esc).
 *
 * Hidden where the page draws its own (Load Pull), but the shortcut works
 * there too: it fires the app-wide stop, which also tells Load Pull to clear
 * its jog and prompt (`ESTOP_EVENT`). Shift+Esc rather than a single key: Esc
 * alone closes menus and dialogs every few seconds, and an E-Stop that fired
 * on a stray Esc would end runs nobody meant to end. It is deliberately live
 * inside text fields, where an operator under stress is most likely to be.
 */
import { useCallback, useEffect, useState } from 'react'
import { useLog } from '../context/LogContext'
import { useNotify } from '../context/NotifyContext'
import { emergencyStop } from '../lib/emergencyStop'
import { EmergencyStop } from '../ui'

export const ESTOP_SHORTCUT = 'Shift+Esc'

export function GlobalEStop({ showKey }: { showKey: boolean }) {
  const { log } = useLog()
  const notify = useNotify()
  const [busy, setBusy] = useState(false)

  const fire = useCallback(() => {
    setBusy(true)
    log('DUT', 'EMERGENCY STOP: motor halted, runs cancelled, RF off', 'error')
    void emergencyStop().then(({ failed }) => {
      // Most failures are expected (that instrument is not connected), so they
      // go to the log; only a failed motor stop is worth interrupting for.
      for (const f of failed) log('DUT', `E-Stop: ${f.what} did not answer: ${f.message}`, 'warn')
      const motorFailed = failed.find((f) => f.what === 'motor stop' && !/not connected/i.test(f.message))
      if (motorFailed) notify.error(motorFailed.message, { title: 'Emergency stop: motor' })
    }).finally(() => setBusy(false))
  }, [log, notify])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault()
        fire()
      }
    }
    // Capture, so a dialog or menu that swallows Escape cannot swallow this.
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [fire])

  return showKey ? <EmergencyStop onStop={fire} busy={busy} /> : null
}
