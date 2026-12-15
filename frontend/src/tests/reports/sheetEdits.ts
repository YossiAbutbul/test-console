/**
 * Edits on the Reports page's spreadsheet, as kept with the report.
 *
 * The grid used to be a scratch pad: whatever the operator typed, coloured or
 * inserted was gone on the next visit, and "Export Excel" rebuilt the tables
 * from the report's data, so none of it reached the file either. A sheet the
 * operator changes is now saved as FortuneSheet's own sheet
 * (backend/reports/models.py SheetEdit), drawn as it was left, and written by
 * the export as it is (backend/reports/fortune.py).
 */
import type { Cell, Sheet } from '@fortune-sheet/core'

/** What a sheet's edit is about: cell contents and looks, sizes, merges,
 *  freezes and the filter. Not the selection or the scroll, which change on
 *  every click and are not an edit. */
const CELL_KEYS = ['v', 'm', 'f', 'mc', 'bl', 'it', 'un', 'cl', 'fs', 'ff', 'fc', 'bg', 'ht', 'vt', 'tb', 'tr'] as const

function cellsOf(s: Sheet): Array<[number, number, Cell]> {
  const out: Array<[number, number, Cell]> = []
  if (s.data?.length) {
    s.data.forEach((row, r) => row?.forEach((v, c) => { if (v) out.push([r, c, v]) }))
  } else {
    for (const x of s.celldata ?? []) if (x.v) out.push([x.r, x.c, x.v])
  }
  return out
}

function cellKey(v: Cell): unknown[] {
  const rec = v as Record<string, unknown>
  return [...CELL_KEYS.map((k) => rec[k] ?? null), v.ct?.fa ?? null]
}

/**
 * A sheet reduced to what an edit changes, as one string: equal for a sheet
 * as it was given to the grid and as the grid hands it back untouched, so
 * opening a report and clicking around saves nothing.
 */
export function editProjection(s: Sheet): string {
  const cells = cellsOf(s)
    // An empty cell the grid materialised is not an edit.
    .filter(([, , v]) => cellKey(v).some((x) => x != null && x !== ''))
    .map(([r, c, v]) => [r, c, ...cellKey(v)])
  const cfg = s.config ?? {}
  return JSON.stringify([
    cells, cfg.columnlen ?? null, cfg.rowlen ?? null, cfg.merge ?? null,
    cfg.rowhidden ?? null, cfg.colhidden ?? null, s.frozen ?? null, s.filter_select ?? null,
  ])
}

/** A sheet as it is kept: its cells as `celldata` (what the grid is given,
 *  and smaller than the matrix it hands back) and what draws them. */
export function packSheet(s: Sheet): Record<string, unknown> {
  return {
    name: s.name,
    celldata: cellsOf(s).map(([r, c, v]) => ({ r, c, v })),
    config: s.config ?? {},
    row: s.row,
    column: s.column,
    frozen: s.frozen,
    filter_select: s.filter_select,
    showGridLines: s.showGridLines,
  }
}
