/**
 * Matching for the Ctrl+Shift+K page switcher (components/QuickSwitcher.tsx).
 *
 * Every word typed has to start a word of the page's section or name, so
 * "lte cw" finds LTE › CW and "volt" finds all three Voltage Sweeps. Word
 * starts rather than any substring: the same few names repeat under LoRa,
 * LTE and BLE, and "cw" matching inside another word would bury the three
 * pages actually called CW. Results keep the sidebar's order, so a page is
 * always found in the same place in the list.
 */

export interface PageEntry {
  id: string
  label: string
  /** The sidebar section it sits under: LoRa, LTE, BLE, Runs & Reports, Components. */
  section: string
}

const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)

export function matchPages<T extends PageEntry>(entries: T[], query: string): T[] {
  const typed = words(query)
  if (!typed.length) return entries
  return entries.filter((e) => {
    const own = words(`${e.section} ${e.label}`)
    return typed.every((t) => own.some((w) => w.startsWith(t)))
  })
}

/** As the tooltip names it. Lives here, not in QuickSwitcher, so the sidebar
 *  can show it without importing the switcher (which imports the sidebar).
 *
 *  Ctrl+Shift+K rather than the usual Ctrl+K: Chrome keeps Ctrl+K for its own
 *  search box, and the console runs in Chrome. */
export const QUICK_SWITCHER_SHORTCUT = typeof navigator !== 'undefined' && navigator.platform?.startsWith('Mac') ? '⌘⇧K' : 'Ctrl+Shift+K'

/** Ctrl+Shift+K (Cmd+Shift+K on a Mac), no Alt. Matched on the physical key
 *  as well as the letter, so it still works with a Hebrew layout, where that
 *  key types "ל" instead. */
export function isQuickSwitcherKey(e: Pick<KeyboardEvent, 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'key' | 'code'>): boolean {
  return (e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && (e.code === 'KeyK' || e.key.toLowerCase() === 'k')
}
