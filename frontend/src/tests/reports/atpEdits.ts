/**
 * Edits in the ATP view, cell by cell (backend/reports/models.py AtpEdit).
 *
 * Not the sheet whole, as the app's own sheets are kept (sheetEdits.ts): the
 * ATP workbook is filled anew from the runs each time, and what the operator
 * typed goes on top of it. Each edit says what the app had in the cell, so a
 * reading that arrives later is shown rather than hidden under an old value.
 */
import type { AtpCellEdit, AtpView, ReportCell } from '../../api/reports'
import { cellsOf, type Cell, type Sheet } from './sheetModel'
import { DEFAULT_LOOK } from './univerSheets'

/** The parts of a cell's look the backend can put in the file. */
const LOOK = ['bl', 'it', 'un', 'cl', 'fs', 'ff', 'fc', 'bg', 'ht', 'vt', 'tb', 'bd'] as const

type Cells = Map<string, Cell>
/** Every sheet's cells, by sheet name and then "C5". */
export type Snapshot = Map<string, Cells>

/** Edited in the ATP view and kept with the report. */
export const atpEdited = (view: AtpView | undefined) =>
  Object.values(view?.edits ?? {}).some((cells) => Object.keys(cells).length > 0)

export function cellRef(r: number, c: number): string {
  let col = ''
  for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) col = String.fromCharCode(65 + ((n - 1) % 26)) + col
  return `${col}${r + 1}`
}

export function snapshot(sheets: Sheet[]): Snapshot {
  return new Map(sheets.map((s) => [s.name, new Map(cellsOf(s).map(([r, c, v]) => [cellRef(r, c), v]))]))
}

/** What is in a cell: its formula, else its value. */
const contentOf = (v: Cell | undefined): ReportCell => v?.f || (v?.v ?? null)

/** What the app itself has in a cell of the view it sent. */
const ownOf = (v: Cell | undefined): ReportCell => (v && 'own' in v ? v.own ?? null : contentOf(v))

function lookOf(v: Cell | undefined): Record<string, unknown> {
  const x = (v ?? DEFAULT_LOOK) as Record<string, unknown>
  return { ...Object.fromEntries(LOOK.map((k) => [k, x[k] ?? null])), fa: v?.ct?.fa ?? null }
}

/**
 * What changed in the grid from `before` to `now`, as the backend keeps it.
 *
 * `sent` is the view as it came and `first` as the grid then had it: what the
 * app has in a cell is told in the view's own words, since the grid may write
 * a formula its own way.
 */
export function atpChanges(
  { sent, first }: { sent: Snapshot; first: Snapshot }, before: Snapshot, now: Snapshot,
): Record<string, Record<string, AtpCellEdit>> {
  const out: Record<string, Record<string, AtpCellEdit>> = {}
  for (const [name, cells] of now) {
    const old = before.get(name) ?? new Map<string, Cell>()
    for (const ref of new Set([...old.keys(), ...cells.keys()])) {
      const a = old.get(ref)
      const b = cells.get(ref)
      const typed = contentOf(a) !== contentOf(b)
      const [la, lb] = [lookOf(a), lookOf(b)]
      const look = Object.fromEntries(Object.entries(lb).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(la[k])))
      if (!typed && !Object.keys(look).length) continue
      const from = sent.get(name)?.get(ref)
      const value = contentOf(b)
      const asSent = contentOf(first.get(name)?.get(ref)) === value
      ;(out[name] ??= {})[ref] = { was: ownOf(from), value: asSent ? contentOf(from) : value, look }
    }
  }
  return out
}
