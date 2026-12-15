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
  install: () => http<{ version: string }>('/app-update/install', { method: 'POST' }),
}
