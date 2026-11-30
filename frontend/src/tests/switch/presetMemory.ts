/**
 * The angle each servo preset was last stored at from this console.
 *
 * The preset itself lives on the Arduino, which has no command to read it
 * back, so before this the Store confirm could not say what it was about to
 * overwrite. Kept per browser: a preset stored from another PC, or with the
 * Arduino's own button, is not known here, and the confirm says so rather
 * than showing a figure that may be stale.
 */
import type { ServoTarget } from '../../api/servo'

// Not in STORAGE_KEYS: it is this page's alone, and read in one place.
const KEY = 'servo-preset-angles-v1'

export type PresetAngles = Partial<Record<ServoTarget, number>>

export function loadPresetAngles(): PresetAngles {
  try {
    const raw = localStorage.getItem(KEY)
    const v = raw ? JSON.parse(raw) : {}
    return v && typeof v === 'object' ? v as PresetAngles : {}
  } catch {
    return {}
  }
}

export function savePresetAngle(target: ServoTarget, angle: number): PresetAngles {
  const next = { ...loadPresetAngles(), [target]: angle }
  try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* private mode: the confirm just knows less */ }
  return next
}
