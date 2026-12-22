/**
 * The open tab, kept while the grid is made anew.
 *
 * FortuneSheet takes its data once, so a run added or removed mounts a fresh
 * grid, and it opened on the first sheet: removing a run while looking at its
 * graphs left the operator on the Overview, not seeing whether they went.
 */
import { useMemo, useState } from 'react'
import type { Sheet } from '@fortune-sheet/core'

/** The sheets with `name` the open one; as they were if it is not there. */
export function openAt(sheets: Sheet[], name: string): Sheet[] {
  if (!sheets.some((s) => s.name === name)) return sheets
  return sheets.map((s) => ({ ...s, status: s.name === name ? 1 : 0 }))
}

/** `tab` is read once, when the grid mounts; `onTab` must keep its identity. */
export function useSheetTab(build: () => Sheet[], tab: string, onTab: (name: string) => void) {
  // Once per mount, as the grid itself takes it.
  const [data] = useState(() => openAt(build(), tab))
  const hooks = useMemo(() => ({
    // Not afterActivateSheet: a click on a tab does not call it. This one
    // runs on every change of sheet, the selection being the sheet's own.
    afterSelectionChange: (id: string) => {
      const name = data.find((s) => s.id === id)?.name
      if (name) onTab(name)
    },
  }), [data, onTab])
  return { data, hooks }
}
