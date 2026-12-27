/**
 * Edits on the Reports page's spreadsheet, as kept with the report.
 *
 * The grid used to be a scratch pad: whatever the operator typed, coloured or
 * inserted was gone on the next visit, and "Export Excel" rebuilt the tables
 * from the report's data, so none of it reached the file either. A sheet the
 * operator changes is now saved whole (sheetModel.ts)
 * (backend/reports/models.py SheetEdit), drawn as it was left, and written by
 * the export as it is (backend/reports/grid_sheet.py).
 */
import { cellsOf, type Cell, type Sheet } from './sheetModel'

/** What a sheet's edit is about: cell contents and looks, sizes, merges,
 *  freezes and the filter. Not the selection or the scroll, which change on
 *  every click and are not an edit. */
const CELL_KEYS = ['bl', 'it', 'un', 'cl', 'fs', 'ff', 'fc', 'bg', 'ht', 'vt', 'tb', 'bd'] as const

function cellKey(v: Cell): unknown[] {
  // A formula's value is worked out, not edited.
  return [v.f ?? null, v.f ? null : v.v ?? null, ...CELL_KEYS.map((k) => v[k] ?? null), v.ct?.fa ?? null]
}

/**
 * A sheet reduced to what an edit changes, as one string: equal for a sheet
 * as the grid first opened it and as it is after some clicking around, so
 * that saves nothing.
 */
export function editProjection(s: Sheet): string {
  const cells = cellsOf(s)
    .map(([r, c, v]) => [r, c, ...cellKey(v)])
  const cfg = s.config ?? {}
  return JSON.stringify([
    cells, cfg.columnlen ?? null, cfg.rowlen ?? null, cfg.merge ?? null,
    cfg.rowhidden ?? null, cfg.colhidden ?? null, s.frozen ?? null, s.filter_select ?? null, s.filters ?? null,
  ])
}

/** A sheet as it is kept: its cells and what draws them, not its place. */
export function packSheet(s: Sheet): Partial<Sheet> {
  return {
    name: s.name,
    celldata: cellsOf(s).map(([r, c, v]) => ({ r, c, v })),
    config: s.config ?? {},
    row: s.row,
    column: s.column,
    frozen: s.frozen,
    filter_select: s.filter_select,
    filters: s.filters,
    filterHidden: s.filterHidden,
    showGridLines: s.showGridLines,
  }
}
