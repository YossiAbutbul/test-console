/**
 * A sheet as the reports keep and send it, whatever grid draws it.
 *
 * The shape is FortuneSheet's, the grid before Univer: reports hold sheets
 * edited in it, and the backend writes it to Excel
 * (backend/reports/grid_sheet.py) and builds the ATP view in it
 * (atp_view.py). univerSheets.ts turns it into what Univer opens, and back.
 */
import type { ReportCell } from '../../api/reports'

export interface BorderSide {
  /** 1 thin … 8 medium … 13 thick; Univer numbers them the same. */
  style: number
  color: string
}

export type Borders = Partial<Record<'l' | 'r' | 't' | 'b', BorderSide | null>>

export interface Cell {
  v?: string | number | boolean
  /** The value as shown, where whoever built the cell worked it out. */
  m?: string
  /** A formula, "=SUM(A1:A3)". */
  f?: string
  /** `fa`: the Excel number format. */
  ct?: { fa?: string; t?: string; s?: Array<{ v?: string }> }
  bl?: number
  it?: number
  un?: number
  cl?: number
  fs?: number
  ff?: string | number
  fc?: string
  bg?: string
  /** 0 centre, 1 left, 2 right. */
  ht?: number
  /** 0 middle, 1 top, 2 bottom. */
  vt?: number
  /** '0' cut, '1' overflow, '2' wrap. */
  tb?: string
  bd?: Borders
  /** ATP view: what the app has in a cell typed over (null: nothing). */
  own?: ReportCell
}

export interface CellAt { r: number; c: number; v: Cell | null }

export interface Merge { r: number; c: number; rs: number; cs: number }

export interface SheetConfig {
  columnlen?: Record<string, number>
  rowlen?: Record<string, number>
  merge?: Record<string, Merge>
  rowhidden?: Record<string, number>
  colhidden?: Record<string, number>
  borderInfo?: BorderInfo[]
}

/** Borders beside the cells: one cell's (the ATP view), or a range's as the
 *  old grid's border menu left them in a kept sheet. */
export type BorderInfo =
  | { rangeType: 'cell'; value: { row_index: number; col_index: number } & Borders }
  | {
    rangeType: 'range'; borderType: string; style: number | string; color: string
    range: Array<{ row: number[]; column: number[] }>
  }

export interface SheetPicture { id: string; src: string; left: number; top: number; width: number; height: number }

/** A conditional format: `formula` as it reads in the range's first cell. */
export interface Condition {
  range: [number, number, number, number]
  formula: string
  look: Pick<Cell, 'bg' | 'fc' | 'bl'>
  stop: boolean
}

export interface Sheet {
  id: string
  name: string
  order?: number
  color?: string
  /** What the sheet is given as; a kept one from the old grid may have the
   *  whole matrix in `data` instead. */
  celldata?: CellAt[]
  data?: Array<Array<Cell | null>>
  config?: SheetConfig
  row?: number
  column?: number
  defaultRowHeight?: number
  defaultColWidth?: number
  frozen?: { type: string; range?: { row_focus: number; column_focus: number } }
  /** The auto-filter's range, and its columns' criteria in Univer's form. */
  filter_select?: { row: number[]; column: number[] } | null
  filters?: unknown[]
  /** Rows those hide. */
  filterHidden?: number[]
  showGridLines?: number | boolean
  images?: SheetPicture[]
  /** By "row_column": the sheet a click there opens. */
  hyperlink?: Record<string, { linkAddress: string }>
  conditions?: Condition[]
}

/** Every cell with something in it. */
export function cellsOf(s: Sheet): Array<[number, number, Cell]> {
  const out: Array<[number, number, Cell]> = []
  if (s.data?.length) {
    s.data.forEach((row, r) => row?.forEach((v, c) => { if (v) out.push([r, c, v]) }))
  } else {
    for (const x of s.celldata ?? []) if (x.v) out.push([x.r, x.c, x.v])
  }
  return out
}

/** Each cell's borders out of `borderInfo`, later ones over earlier, as they
 *  were drawn. */
export function bordersOf(infos: BorderInfo[]): Map<string, Borders> {
  const out = new Map<string, Borders>()
  const put = (r: number, c: number, b: Borders) => out.set(`${r}_${c}`, { ...out.get(`${r}_${c}`), ...b })
  for (const info of infos) {
    if (info.rangeType === 'cell') {
      const { l, r, t, b } = info.value
      put(info.value.row_index, info.value.col_index, {
        ...(l && { l }), ...(r && { r }), ...(t && { t }), ...(b && { b }),
      })
      continue
    }
    const kind = info.borderType?.replace('border-', '')
    const side: BorderSide = { style: Number(info.style) || 1, color: info.color || '#000000' }
    for (const { row: [r0, r1], column: [c0, c1] } of info.range ?? []) {
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          if (kind === 'none') { out.delete(`${r}_${c}`); continue }
          const b: Borders = {}
          const outer = kind === 'all' || kind === 'outside'
          const across = kind === 'all' || kind === 'inside' || kind === 'horizontal'
          const down = kind === 'all' || kind === 'inside' || kind === 'vertical'
          if (r === r0 ? outer || kind === 'top' : across) b.t = side
          if (r === r1 ? outer || kind === 'bottom' : across) b.b = side
          if (c === c0 ? outer || kind === 'left' : down) b.l = side
          if (c === c1 ? outer || kind === 'right' : down) b.r = side
          put(r, c, b)
        }
      }
    }
  }
  return out
}
