/**
 * "Update available", once, a little after the app starts.
 *
 * Settings > Updates only checked when pressed, so a new release sat unseen
 * until someone thought to look, and the operator went on reinstalling from
 * a downloaded Setup (a second shortcut, the driver pages again) rather than
 * the in-place update the installed app already had. This asks GitHub once
 * per start and, if there is a newer release this copy can install, says so
 * in a notice with the key that installs it. Nothing installs unless pressed.
 *
 * Silent when there is nothing to do: no newer release, a copy that cannot
 * update itself (run from source, a read-only folder), or GitHub not answering -- a
 * bench PC with no internet should not be told so at every start. Renders
 * nothing; the notice is the whole of it.
 */
import { useEffect, useRef } from 'react'
import { appUpdateApi, reloadWhenUpdated, type UpdateCheck } from '../api/appUpdate'
import { ApiError } from '../api/client'
import { useNotify } from '../context/NotifyContext'

const KEY = 'app-update'
/** After start-up settles: the first seconds belong to the backend coming
 *  up and the pages' own first requests, and a check failing then because
 *  the backend was not up yet would be silent and never retried. */
const DELAY_MS = 8000

const errText = (e: unknown) => (e instanceof ApiError ? e.detail : e instanceof Error ? e.message : String(e))

export function UpdateWatch() {
  const notify = useNotify()
  // Once per start, however often the shell re-renders.
  const done = useRef(false)

  useEffect(() => {
    if (done.current) return
    let cancelled = false

    const offer = (info: UpdateCheck) => {
      notify.notice(KEY, 'info',
        `Version ${info.latest} is out (this is ${info.current}). Installing closes the app, updates it in place and reopens it.`,
        'Update available',
        { label: `Install ${info.latest}`, onClick: () => void install(info) })
    }

    const install = async (info: UpdateCheck) => {
      notify.notice(KEY, 'info', `Downloading ${info.latest}…`, 'Updating',
        { label: 'Installing', onClick: () => {}, busy: true })
      try {
        const { version, restart } = await appUpdateApi.install()
        if (!restart) {
          notify.notice(KEY, 'info', `Pulled ${version}. Restart the backend to use it.`, 'Update downloaded')
          return
        }
        notify.notice(KEY, 'info', `Installing ${version}. The app restarts and this page reloads when it is done.`, 'Updating')
        void reloadWhenUpdated(version)
      } catch (e) {
        // A run in progress is the usual one: the backend refuses to close
        // the app under it. The key stays, to try again once it is done.
        notify.notice(KEY, 'warning', errText(e), 'Update not installed',
          { label: 'Try again', onClick: () => void install(info) })
      }
    }

    const id = window.setTimeout(async () => {
      done.current = true
      try {
        const info = await appUpdateApi.check()
        if (!cancelled && info.newer && info.can_install) offer(info)
      } catch {
        // Offline, rate-limited or the backend still starting: Settings >
        // Updates can still be asked by hand.
      }
    }, DELAY_MS)
    return () => { cancelled = true; window.clearTimeout(id) }
  }, [notify])

  return null
}
