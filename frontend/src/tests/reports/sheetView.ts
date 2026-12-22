/**
 * A report's sheets as the in-app spreadsheet (FortuneSheet) draws them.
 *
 * Laid out and styled as the exported workbook is (backend/reports/sheets.py
 * and backend/workbook.py): the Summary sheet's title and facts above its
 * table, the header row in white on the workbooks' dark slate, every other
 * row banded, who-and-when columns in grey, numbers to two decimals
 * (frequencies up to four), a verdict in Excel's light red or green, and no
 * gridlines. So the page and the .xlsx read alike.
 */
import type { Cell, CellWithRowAndCol, Sheet } from '@fortune-sheet/core'
import type { ReportCell, ReportGraphs, ReportSheets } from '../../api/reports'

/** backend/workbook.py: HEADER_BG, BAND_FILL, INK, MUTED, BAD_*, GOOD_*. */
export const HEADER_BG = '#2B3A4A'
const HEADER_FC = '#FFFFFF'
export const BAND_BG = '#F5F7FA'
const INK = '#1F2A37'
const MUTED = '#5E6672'
export const BAD_BG = '#FFC7CE'
export const BAD_FC = '#9C0006'
export const GOOD_BG = '#E3F4E8'
const GOOD_FC = '#1E7B34'
/** backend/reports/sheets.py: _CONTEXT. */
const CONTEXT = new Set(['MAC', 'Unit', 'Run', 'Added', 'Temp [°C]'])

export const SUMMARY = 'Summary'

/** Excel's long-standing default face and size. FortuneSheet's own default is
 *  the first of its font list, Times New Roman, which read as a document
 *  rather than a sheet. Calibri ships with Windows; elsewhere the canvas
 *  falls back to Helvetica / Arial. */
export const SHEET_FONT = 'Calibri'
export const SHEET_FONT_PT = 11

/** Every cell's face; text that would be cut at the next column flows over
 *  it while that cell is empty, as Excel does (`tb` 1: overflow). */
const BASE = { ff: SHEET_FONT, fs: SHEET_FONT_PT, tb: '1' } as const

/** Empty rows and columns beyond the data, so the grid reads as a sheet
 *  rather than a table that stops at its last cell. */
const SPARE_ROWS = 30
const MIN_COLS = 26

/** Integers as they are; other numbers to two decimals, frequencies up to
 *  four (a 902.3125 MHz channel shown as 902.31 names another channel). */
export function cellText(column: string, v: ReportCell): string {
  if (v == null) return ''
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'
  if (typeof v === 'string') return v
  if (!Number.isFinite(v)) return String(v)
  if (column.startsWith('Freq')) return v.toFixed(4).replace(/0{1,2}$/, '')
  if (Number.isInteger(v)) return String(v)
  return v.toFixed(2)
}

/** The Excel number format the workbook gives the cell (backend/workbook.py's
 *  number_format), shown in the spreadsheet's format box. */
function numberFormat(column: string, v: number): string {
  if (column.startsWith('Freq')) return '0.00##'
  return Number.isInteger(v) ? '0' : '0.00'
}

function isPass(v: ReportCell): boolean {
  return typeof v === 'string' && v.trim().toLowerCase().startsWith('pass')
}

export function isFail(v: ReportCell): boolean {
  return typeof v === 'string' && v.trim().toLowerCase().startsWith('fail')
}

/** A reading that arrived as text ("15.78") as the number it is, as the
 *  workbook writes it (backend/reports/sheets.py's as_number). Not MAC: an
 *  all-digit MAC is an id and would lose its leading zeros. */
function asNumber(column: string, v: ReportCell): ReportCell {
  if (typeof v !== 'string' || column === 'MAC') return v
  const t = v.trim()
  return t !== '' && Number.isFinite(Number(t)) ? Number(t) : v
}

function valueCell(column: string, raw: ReportCell): Cell | null {
  const v = asNumber(column, raw)
  if (v == null || v === '') return null
  if (typeof v === 'number') {
    return { ...BASE, v, m: cellText(column, v), ct: { fa: numberFormat(column, v), t: 'n' } }
  }
  const text = cellText(column, v)
  return { ...BASE, v: text, m: text, ct: { fa: '@', t: 's' } }
}

/** Pixel width of a column: its longest text, as a sheet autofits it. */
function widthOf(texts: string[]): number {
  const chars = Math.max(6, ...texts.map((t) => t.length))
  return Math.min(320, Math.round(chars * 7.6 + 20))
}

interface Table {
  columns: string[]
  rows: ReportCell[][]
  /** Row the header sits on. */
  top: number
}

function tableCells(t: Table): CellWithRowAndCol[] {
  const out: CellWithRowAndCol[] = []
  t.columns.forEach((name, c) => {
    out.push({ r: t.top, c, v: { ...BASE, v: name, m: name, bl: 1, bg: HEADER_BG, fc: HEADER_FC, ct: { fa: '@', t: 's' } } })
  })
  const verdictCol = t.columns.findIndex((c) => c === 'Verdict' || c === 'Result')
  t.rows.forEach((row, i) => {
    t.columns.forEach((name, c) => {
      const v = row[c] ?? null
      // A banded row's empty cells carry the band too, or it breaks up.
      const cell = valueCell(name, v) ?? (i % 2 ? { ...BASE } : null)
      if (!cell) return
      if (i % 2) cell.bg = BAND_BG
      cell.fc = CONTEXT.has(name) ? MUTED : INK
      if (c === verdictCol && isFail(v)) Object.assign(cell, { bg: BAD_BG, fc: BAD_FC })
      else if (c === verdictCol && isPass(v)) Object.assign(cell, { bg: GOOD_BG, fc: GOOD_FC })
      out.push({ r: t.top + 1 + i, c, v: cell })
    })
  })
  return out
}

function columnWidths(t: Table, extra: string[][] = []): Record<string, number> {
  const len: Record<string, number> = {}
  t.columns.forEach((name, c) => {
    const texts = [name, ...t.rows.map((r) => cellText(name, r[c] ?? null)), ...extra.map((x) => x[c] ?? '')]
    // Room for the filter button over the header's right edge.
    len[String(c)] = widthOf(texts) + 14
  })
  return len
}

function sheetOf(name: string, order: number, t: Table, celldata: CellWithRowAndCol[],
  widths: Record<string, number>): Sheet {
  const lastRow = t.top + t.rows.length
  const lastCol = Math.max(t.columns.length - 1, 0)
  return {
    name,
    id: `s${order}`,
    order,
    status: order === 0 ? 1 : 0,
    // A1 selected, as a workbook opens; without one the name box read
    // "A1:NaN".
    luckysheet_select_save: [{ row: [0, 0], column: [0, 0], row_focus: 0, column_focus: 0 }],
    celldata,
    row: lastRow + 1 + SPARE_ROWS,
    column: Math.max(MIN_COLS, t.columns.length + 4),
    // The header row's height, and the Summary title's, as the workbook's.
    config: { columnlen: widths, rowlen: { [String(t.top)]: 22, ...(order === 0 ? { 0: 32 } : {}) } },
    // As the workbook: a formatted report, not a blank grid.
    showGridLines: 0,
    // The header stays in view; on a test sheet the MAC column does too, as
    // the workbook's B2 freeze.
    frozen: order === 0
      ? { type: 'rangeRow', range: { row_focus: t.top, column_focus: 0 } }
      : { type: 'rangeBoth', range: { row_focus: 0, column_focus: 0 } },
    // The workbook's auto-filter, drawn as Excel's header drop-downs.
    filter_select: { row: [t.top, Math.max(lastRow, t.top)], column: [0, lastCol] },
  }
}

/** A graph's size and the gap to the next, as the workbook has them
 *  (backend/reports/spectrum_charts.py CHART_*, GAP). */
const CHART_W = 560
const CHART_H = 320
const CHART_GAP = 14
/** The grid's row height (ReportsPage `defaultRowHeight`), and the line
 *  FortuneSheet draws after every row and column on top of its size. */
const ROW_PX = 20
const LINE_PX = 1
/** Row heights by the kind of line in them: the Summary title's, and a table
 *  header's. */
const LINE_H: Record<string, number | undefined> = { title: 32, head: 22 }

/** The average-spectrum graphs' sheet: laid out by the backend, so the page
 *  and the workbook agree on what is where. */
function graphsSheet(g: ReportGraphs, order: number): Sheet {
  const rowlen: Record<string, number> = {}
  const celldata: CellWithRowAndCol[] = []
  for (const { row, kind, text } of g.lines) {
    const h = LINE_H[kind]
    if (h) rowlen[String(row)] = h
    const look = kind === 'title' ? { bl: 1, fs: 18, fc: INK }
      : kind === 'head' ? { bl: 1, bg: HEADER_BG, fc: HEADER_FC } : { fc: MUTED }
    celldata.push({ r: row, c: 0, v: { ...BASE, v: text, m: text, ...look, ct: { fa: '@', t: 's' } } })
    // The heading's band spans both graphs.
    if (kind === 'head') celldata.push({ r: row, c: 1, v: { ...BASE, bg: HEADER_BG } })
  }
  const topOf = (row: number) => {
    let y = 0
    for (let r = 0; r < row; r++) y += (rowlen[String(r)] ?? ROW_PX) + LINE_PX
    return y
  }
  const last = Math.max(...g.pictures.map((p) => p.row))
  return {
    name: g.name, id: `s${order}`, order, status: 0,
    luckysheet_select_save: [{ row: [0, 0], column: [0, 0], row_focus: 0, column_focus: 0 }],
    celldata,
    row: last + Math.ceil(CHART_H / ROW_PX) + SPARE_ROWS,
    column: 6,
    config: { columnlen: { 0: CHART_W + CHART_GAP, 1: CHART_W + CHART_GAP }, rowlen },
    showGridLines: 0,
    images: g.pictures.map((p, i) => ({
      id: `s${order}-graph${i}`, src: p.url, width: CHART_W, height: CHART_H,
      left: p.col * (CHART_W + CHART_GAP + LINE_PX), top: topOf(p.row),
    })),
  }
}

/** Every sheet, Summary first, in the workbook's order. */
export function toWorkbook(rs: ReportSheets): Sheet[] {
  // Summary: title, facts, a blank row, then the runs table.
  const facts = rs.facts
  const top = facts.length + 2
  const summary: Table = { columns: rs.summary_columns, rows: rs.summary_rows, top }
  const head: CellWithRowAndCol[] = [
    { r: 0, c: 0, v: { ...BASE, v: `${rs.product} test report`, m: `${rs.product} test report`, bl: 1, fs: 18, fc: INK } },
    ...facts.flatMap(([k, v], i): CellWithRowAndCol[] => [
      { r: i + 1, c: 0, v: { ...BASE, v: k, m: k, fc: MUTED, ct: { fa: '@', t: 's' } } },
      { r: i + 1, c: 1, v: { ...BASE, v, m: v, fc: INK, ct: { fa: '@', t: 's' } } },
    ]),
  ]
  const sheets = [sheetOf(SUMMARY, 0, summary, [...head, ...tableCells(summary)], columnWidths(summary))]
  rs.sheets.forEach((s, i) => {
    const t: Table = { columns: s.columns, rows: s.rows, top: 0 }
    sheets.push(sheetOf(s.name, i + 1, t, tableCells(t), columnWidths(t)))
  })
  // A sheet the operator edited is drawn as they left it (sheetEdits.ts).
  // Its place, id and the A1 selection stay the built sheet's.
  const shown = sheets.map((s) => {
    const edited = rs.edits?.[s.name] as Partial<Sheet> | undefined
    return edited ? { ...s, ...edited, name: s.name, id: s.id, order: s.order, status: s.status,
      luckysheet_select_save: s.luckysheet_select_save } : s
  })
  return rs.graphs ? [...shown, graphsSheet(rs.graphs, shown.length)] : shown
}
