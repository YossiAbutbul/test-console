/**
 * Which instrument reads power on each page, as the page last showed it:
 * the "Measure power from" choice. The Test setup drawing reads it so it
 * draws only the instrument actually cabled -- the sensor and the analyzer
 * take the same cable, so the one not chosen is not on the bench at all.
 *
 * Kept outside the pages because each holds its choice in its own state
 * (manual tab, automation panel, the Run dialog); they report here as it
 * changes, against the page they sit on (`PageIdContext`, context/tabBadges).
 */
import { useSyncExternalStore } from 'react'
import type { PowerSource } from './powerSource'

const chosen = new Map<string, PowerSource>()
const listeners = new Set<() => void>()

export function noteBenchPower(pageId: string, source: PowerSource): void {
  if (!pageId) return  // rendered outside a page
  if (chosen.get(pageId) === source) return
  chosen.set(pageId, source)
  listeners.forEach((l) => l())
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => { listeners.delete(l) }
}

/** The page's choice, or null before it has shown one (Test Sequence, whose
 *  steps can each differ, never reports). */
export function useBenchPower(pageId: string): PowerSource | null {
  return useSyncExternalStore(subscribe, () => chosen.get(pageId) ?? null)
}
