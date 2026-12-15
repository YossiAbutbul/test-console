import { http } from './client'

/** backend/api/app_update.py */
export interface UpdateCheck {
  current: string
  latest: string
  /** The latest release is newer than the running version. */
  newer: boolean
  release_url: string
  notes: string
  published_at: string | null
  /** The Update button can install it here; otherwise `reason` says why
   *  (running from source, a folder it cannot write to, no installer or zip
   *  attached). An unzipped copy updates itself from its flavour's zip. */
  can_install: boolean
  reason: string | null
}

export const appUpdateApi = {
  /** `force` skips the backend's ten-minute cache: a press of Check is a
   *  deliberate ask for now, not for what was true when Settings last opened. */
  check: (force = false) =>
    http<UpdateCheck>(`/app-update/check${force ? '?force=true' : ''}`, { cache: 'no-store' }),
  /** Downloads, verifies and starts the installer; the backend then stops
   *  itself so the installer can replace it, and the installer reopens it. */
  install: () => http<UpdateStarted>('/app-update/install', { method: 'POST' }),
}

/** backend/api/app_update.py */
export interface UpdateStarted {
  version: string
  /** The app is stopping to come back as `version`; false when a source
   *  checkout was pulled but nothing here can restart it. */
  restart: boolean
}

/**
 * Wait for the backend to answer as `version`, then reload the page onto it.
 *
 * A source checkout restarts in its launcher's window and the page stays
 * open across it; without this the operator was left on the old UI talking
 * to the new backend. An installed copy reopens in a new tab, so this tab
 * reloads onto whatever port that copy took only if it is the same one.
 */
export async function reloadWhenUpdated(version: string, timeoutMs = 10 * 60_000): Promise<boolean> {
  const until = Date.now() + timeoutMs
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 2000))
    try {
      const res = await fetch('/health', { cache: 'no-store' })
      if (res.ok && (await res.json()).version === version) {
        window.location.reload()
        return true
      }
    } catch {
      // Down while it restarts or the UI rebuilds: keep waiting.
    }
  }
  return false
}
