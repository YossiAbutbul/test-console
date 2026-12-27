/**
 * Sheets as the reports keep them (sheetModel.ts) into what Univer opens, and
 * what Univer holds back into those.
 *
 * Types only from Univer, and its codes written out below: the converters are
 * plain data in and out, tested without loading the grid.
 */
import type { IBorderData, ICellData, IStyleData, IWorkbookData, IWorksheetData } from '@univerjs/presets'
import { bordersOf, cellsOf, type Borders, type Cell, type CellAt, type Sheet, type SheetConfig } from './sheetModel'

/** Excel's long-standing default face and size, for cells that name none. */
export const SHEET_FONT = 'Calibri'
export const SHEET_FONT_PT = 11
const DEFAULT_STYLE: IStyleData = { ff: SHEET_FONT, fs: SHEET_FONT_PT }

const FILTER = 'SHEET_FILTER_PLUGIN'
const DRAWING = 'SHEET_DRAWING_PLUGIN'
const CONDITIONS = 'SHEET_CONDITIONAL_FORMATTING_PLUGIN'

/** Univer's CellValueType. */
const TEXT = 1
const NUMBER = 2
const BOOL = 3

// Alignment and wrap: ours by index, Univer's as the value.
const HT = [2, 1, 3]
const VT = [2, 1, 3]
const TB = [2, 1, 3]

type Range = { startRow: number; endRow: number; startColumn: number; endColumn: number }
interface FilterModel { ref: Range; filterColumns?: unknown[]; cachedFilteredOut?: number[] }

// --- into Univer -----------------------------------------------------------

function toStyle(v: Cell, bd: Borders | undefined): IStyleData {
  const s: IStyleData = {}
  // The old grid also had fonts by number, in a list of its own.
  s.ff = typeof v.ff === 'string' ? v.ff : SHEET_FONT
  s.fs = v.fs ?? SHEET_FONT_PT
  if (v.bl) s.bl = 1
  if (v.it) s.it = 1
  if (v.un) s.ul = { s: 1 }
  if (v.cl) s.st = { s: 1 }
  if (v.fc) s.cl = { rgb: v.fc }
  if (v.bg) s.bg = { rgb: v.bg }
  if (v.ht != null) s.ht = HT[Number(v.ht)]
  if (v.vt != null) s.vt = VT[Number(v.vt)]
  if (v.tb != null) s.tb = TB[Number(v.tb)]
  if (v.ct?.fa && v.ct.fa !== 'General') s.n = { pattern: v.ct.fa }
  const b = { ...bd, ...v.bd }
  const sides: IBorderData = {}
  for (const k of ['l', 'r', 't', 'b'] as const) {
    const x = b[k]
    if (x) sides[k] = { s: x.style, cl: { rgb: x.color } }
  }
  if (Object.keys(sides).length) s.bd = sides
  return s
}

function toCell(v: Cell, bd: Borders | undefined): ICellData {
  const out: ICellData = { s: toStyle(v, bd) }
  if (v.f) out.f = v.f
  // Text in several styles, in a sheet the old grid kept: its words.
  const value = v.v ?? v.ct?.s?.map((x) => x.v ?? '').join('')
  if (value != null && value !== '') {
    out.v = typeof value === 'boolean' ? (value ? 1 : 0) : value
    out.t = typeof value === 'number' ? NUMBER : typeof value === 'boolean' ? BOOL : TEXT
  }
  return out
}

function sizes(len: Record<string, number> | undefined, hidden: Record<string, number> | undefined, key: 'h' | 'w') {
  const out: Record<number, Record<string, number>> = {}
  for (const [i, px] of Object.entries(len ?? {})) out[Number(i)] = { [key]: px }
  for (const i of Object.keys(hidden ?? {})) out[Number(i)] = { ...out[Number(i)], hd: 1 }
  return out
}

function toWorksheet(s: Sheet): Partial<IWorksheetData> {
  const cellData: Record<number, Record<number, ICellData>> = {}
  const borders = bordersOf(s.config?.borderInfo ?? [])
  for (const [r, c, v] of cellsOf(s)) {
    (cellData[r] ??= {})[c] = toCell(v, borders.get(`${r}_${c}`))
    borders.delete(`${r}_${c}`)
  }
  // Borders round cells with nothing else in them.
  for (const [at, bd] of borders) {
    const [r, c] = at.split('_').map(Number)
    ;(cellData[r] ??= {})[c] = { s: toStyle({}, bd) }
  }
  const f = s.frozen
  const along = (dim: 'row' | 'column') => {
    if (!f || !(f.type === dim || f.type === 'both' || f.type === 'rangeBoth'
      || f.type === (dim === 'row' ? 'rangeRow' : 'rangeColumn'))) return 0
    return ((dim === 'row' ? f.range?.row_focus : f.range?.column_focus) ?? 0) + 1
  }
  const rows = along('row')
  const cols = along('column')
  return {
    id: s.id, name: s.name, cellData,
    rowCount: s.row ?? 60, columnCount: s.column ?? 26,
    tabColor: s.color ?? '',
    defaultStyle: DEFAULT_STYLE,
    defaultRowHeight: s.defaultRowHeight ?? 20, defaultColumnWidth: s.defaultColWidth ?? 73,
    showGridlines: s.showGridLines === 0 || s.showGridLines === false ? 0 : 1,
    mergeData: Object.values(s.config?.merge ?? {}).map((m) => ({
      startRow: m.r, startColumn: m.c, endRow: m.r + m.rs - 1, endColumn: m.c + m.cs - 1,
    })),
    rowData: sizes(s.config?.rowlen, s.config?.rowhidden, 'h'),
    columnData: sizes(s.config?.columnlen, s.config?.colhidden, 'w'),
    freeze: { ySplit: rows, xSplit: cols, startRow: rows || -1, startColumn: cols || -1 },
  }
}

export function toUniver(sheets: Sheet[]): Partial<IWorkbookData> {
  const filters: Record<string, FilterModel> = {}
  const drawings: Record<string, { data: Record<string, unknown>; order: string[] }> = {}
  const conditions: Record<string, unknown[]> = {}
  for (const s of sheets) {
    const fs = s.filter_select
    if (fs) {
      filters[s.id] = {
        ref: { startRow: fs.row[0], endRow: fs.row[1], startColumn: fs.column[0], endColumn: fs.column[1] },
        filterColumns: s.filters ?? [], cachedFilteredOut: s.filterHidden ?? [],
      }
    }
    if (s.images?.length) {
      const at = { column: 0, columnOffset: 0, row: 0, rowOffset: 0 }
      drawings[s.id] = {
        order: s.images.map((p) => p.id),
        data: Object.fromEntries(s.images.map((p) => [p.id, {
          unitId: WORKBOOK_ID, subUnitId: s.id, drawingId: p.id, drawingType: 0, imageSourceType: 'URL', source: p.src,
          transform: { left: p.left, top: p.top, width: p.width, height: p.height, angle: 0 },
          // Placed by `transform` alone; the cell markers are required, unused.
          anchorType: '2', sheetTransform: { from: at, to: at }, axisAlignSheetTransform: { from: at, to: at },
        }])),
      }
    }
    if (s.conditions?.length) {
      conditions[s.id] = s.conditions.map((x, i) => ({
        cfId: `${s.id}-${i}`, stopIfTrue: x.stop,
        ranges: [{ startRow: x.range[0], startColumn: x.range[1], endRow: x.range[2], endColumn: x.range[3] }],
        rule: {
          type: 'highlightCell', subType: 'formula', value: x.formula,
          style: {
            ...(x.look.bg && { bg: { rgb: x.look.bg } }), ...(x.look.fc && { cl: { rgb: x.look.fc } }),
            ...(x.look.bl && { bl: 1 }),
          },
        },
      }))
    }
  }
  return {
    id: WORKBOOK_ID, name: 'Report',
    sheetOrder: sheets.map((s) => s.id),
    sheets: Object.fromEntries(sheets.map((s) => [s.id, toWorksheet(s)])),
    resources: [
      { name: FILTER, data: JSON.stringify(filters) },
      { name: DRAWING, data: JSON.stringify(drawings) },
      { name: CONDITIONS, data: JSON.stringify(conditions) },
    ],
  }
}

export const WORKBOOK_ID = 'report'

// --- out of Univer ---------------------------------------------------------

/** "#RRGGBB" of a colour, which Univer's pickers may give as rgb(...). */
function hex(color: string | null | undefined | void): string | undefined {
  if (!color) return undefined
  const m = /^rgba?\(\s*(\d+)\D+(\d+)\D+(\d+)/i.exec(color)
  return m ? `#${m.slice(1, 4).map((x) => Number(x).toString(16).padStart(2, '0')).join('').toUpperCase()}` : color
}

function fromStyle(s: IStyleData): Cell {
  const out: Cell = {}
  if (s.ff) out.ff = s.ff
  if (s.fs) out.fs = s.fs
  if (s.bl) out.bl = 1
  if (s.it) out.it = 1
  if (s.ul?.s) out.un = 1
  if (s.st?.s) out.cl = 1
  const fc = hex(s.cl?.rgb)
  if (fc) out.fc = fc
  const bg = hex(s.bg?.rgb)
  if (bg) out.bg = bg
  // 0 is Univer's "unspecified".
  if (s.ht && HT.includes(s.ht)) out.ht = HT.indexOf(s.ht)
  if (s.vt && VT.includes(s.vt)) out.vt = VT.indexOf(s.vt)
  if (s.tb && TB.includes(s.tb)) out.tb = String(TB.indexOf(s.tb))
  if (s.n?.pattern && s.n.pattern !== 'General') out.ct = { fa: s.n.pattern }
  const bd: Borders = {}
  for (const k of ['l', 'r', 't', 'b'] as const) {
    const x = s.bd?.[k]
    if (x?.s) bd[k] = { style: x.s, color: hex(x.cl?.rgb) ?? '#000000' }
  }
  if (Object.keys(bd).length) out.bd = bd
  return out
}

/** How a cell nobody formatted looks. */
export const DEFAULT_LOOK: Cell = fromStyle(DEFAULT_STYLE)

function valueOf(x: ICellData): Cell['v'] {
  // Text with line breaks or styles of its own is a small document.
  const text = x.p?.body?.dataStream
  if (text) return text.replace(/\r\n$/, '').replace(/\r/g, '\n')
  if (x.v == null || x.v === '') return undefined
  if (x.t === BOOL) return x.v === true || Number(x.v) === 1
  if (x.t === NUMBER && Number.isFinite(Number(x.v))) return Number(x.v)
  return x.v
}

/** `formulaAt`: a cell's formula where Univer keeps it only by reference to
 *  the one it was filled from. */
export function fromUniver(
  wb: IWorkbookData, formulaAt: (sheetId: string, r: number, c: number) => string,
): Sheet[] {
  const styleOf = (s: ICellData['s']): IStyleData => (typeof s === 'string' ? wb.styles[s] : s) ?? {}
  const filters = JSON.parse(wb.resources?.find((x) => x.name === FILTER)?.data || '{}') as Record<string, FilterModel>
  return wb.sheetOrder.map((id, order) => {
    const ws = wb.sheets[id]
    const rowData = ws.rowData ?? {}
    const columnData = ws.columnData ?? {}
    const cells = (ws.cellData ?? {}) as Record<number, Record<number, ICellData | null>>
    const celldata: CellAt[] = []
    const add = (r: number, c: number, x: ICellData) => {
      const look = fromStyle({ ...DEFAULT_STYLE, ...styleOf(columnData[c]?.s), ...styleOf(rowData[r]?.s), ...styleOf(x.s) })
      const v = valueOf(x)
      const f = x.f || (x.si ? formulaAt(id, r, c) : '')
      celldata.push({ r, c, v: { ...look, ...(v !== undefined && { v }), ...(f && { f }) } })
    }
    let lastRow = 0
    let lastCol = 0
    for (const [r, row] of Object.entries(cells)) {
      for (const [c, x] of Object.entries(row ?? {})) {
        if (!x) continue
        add(Number(r), Number(c), x)
        lastRow = Math.max(lastRow, Number(r))
        lastCol = Math.max(lastCol, Number(c))
      }
    }
    // A whole row or column formatted is kept on the row or column; the
    // cells of it nothing is in get that look here, as far as the data goes.
    const rows = Object.keys(rowData).map(Number).filter((r) => rowData[r]?.s && r <= lastRow)
    const cols = Object.keys(columnData).map(Number).filter((c) => columnData[c]?.s && c <= lastCol)
    const blank = (r: number, c: number) => {
      if (cells[r]?.[c]) return
      ;(cells[r] ??= {})[c] = {}
      add(r, c, {})
    }
    for (const r of rows) for (let c = 0; c <= lastCol; c++) blank(r, c)
    for (const c of cols) for (let r = 0; r <= lastRow; r++) blank(r, c)

    const config: SheetConfig = {}
    const put = (k: 'rowlen' | 'columnlen' | 'rowhidden' | 'colhidden', i: string, n: number) => { (config[k] ??= {})[i] = n }
    for (const [r, x] of Object.entries(rowData)) {
      // Fitted to its text (`ia`), a row's height is in `ah`.
      const h = x?.ia && x.ah ? x.ah : x?.h
      if (h != null) put('rowlen', r, h)
      if (x?.hd) put('rowhidden', r, 0)
    }
    for (const [c, x] of Object.entries(columnData)) {
      if (x?.w != null) put('columnlen', c, x.w)
      if (x?.hd) put('colhidden', c, 0)
    }
    for (const m of ws.mergeData ?? []) {
      (config.merge ??= {})[`${m.startRow}_${m.startColumn}`] = {
        r: m.startRow, c: m.startColumn, rs: m.endRow - m.startRow + 1, cs: m.endColumn - m.startColumn + 1,
      }
    }
    const fr = ws.freeze?.ySplit ? ws.freeze.startRow - 1 : -1
    const fc = ws.freeze?.xSplit ? ws.freeze.startColumn - 1 : -1
    const filter = filters[id]
    return {
      id, name: ws.name ?? id, order, celldata, config,
      row: ws.rowCount, column: ws.columnCount,
      showGridLines: ws.showGridlines ? 1 : 0,
      ...((fr >= 0 || fc >= 0) && {
        frozen: {
          type: fr >= 0 && fc >= 0 ? 'rangeBoth' : fr >= 0 ? 'rangeRow' : 'rangeColumn',
          range: { row_focus: Math.max(fr, 0), column_focus: Math.max(fc, 0) },
        },
      }),
      // null, not left out: a filter taken off must not come back with the
      // sheet the edit is laid over.
      filter_select: filter
        ? { row: [filter.ref.startRow, filter.ref.endRow], column: [filter.ref.startColumn, filter.ref.endColumn] }
        : null,
      ...(filter?.filterColumns?.length && { filters: filter.filterColumns, filterHidden: filter.cachedFilteredOut ?? [] }),
    }
  })
}
