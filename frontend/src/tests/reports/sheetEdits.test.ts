import { describe, expect, it } from 'vitest'
import type { Sheet } from '@fortune-sheet/core'
import type { ReportSheets } from '../../api/reports'
import { editProjection, packSheet } from './sheetEdits'
import { toWorkbook } from './sheetView'

const rs: ReportSheets = {
  product: 'Sonata', notes: '', facts: [['Product', 'Sonata']],
  summary_columns: ['Run', 'Result'], summary_rows: [[1, 'Pass']],
  sheets: [{
    test: 'tx-cw-automation', name: 'LoRa CW', title: 'LoRa CW automation', entry_ids: ['a'],
    columns: ['MAC', 'Measured [dBm]'], rows: [['80E127FAA9F9', 13.8]],
  }],
  bases: { Summary: 'b0', 'LoRa CW': 'b1' }, edits: {},
}

/** The sheet as the grid hands it back: a matrix, not celldata. */
function asMatrix(s: Sheet): Sheet {
  const data: Sheet['data'] = []
  for (const { r, c, v } of s.celldata ?? []) {
    while (data.length <= r) data.push([])
    data[r][c] = v
  }
  // The grid fills its rows out with empty cells.
  data.forEach((row) => { for (let c = 0; c < 6; c++) row[c] ??= null })
  return { ...s, data, celldata: undefined, luckysheet_select_save: [{ row: [3, 3], column: [1, 1] }] }
}

describe('sheet edits', () => {
  it('sees no change in a sheet handed back untouched, whatever is selected', () => {
    const [, lora] = toWorkbook(rs)
    expect(editProjection(asMatrix(lora))).toBe(editProjection(lora))
  })

  it('sees a typed value, a format and a resized column as changes', () => {
    const [, lora] = toWorkbook(rs)
    const base = editProjection(lora)
    const typed = asMatrix(lora)
    typed.data![1][1] = { ...typed.data![1][1], v: 14.1, m: '14.10' }
    expect(editProjection(typed)).not.toBe(base)
    const bold = asMatrix(lora)
    bold.data![1][0] = { ...bold.data![1][0], bl: 1 }
    expect(editProjection(bold)).not.toBe(base)
    const wide = { ...lora, config: { ...lora.config, columnlen: { 0: 400 } } }
    expect(editProjection(wide)).not.toBe(base)
  })

  it('keeps a packed sheet drawable: the same cells, as celldata', () => {
    const [, lora] = toWorkbook(rs)
    const typed = asMatrix(lora)
    typed.data![3] = [{ v: 'Checked by Noy', m: 'Checked by Noy' }]
    const packed = packSheet(typed) as unknown as Sheet
    expect(packed.celldata?.find((x) => x.r === 3)?.v?.v).toBe('Checked by Noy')
    expect(editProjection(packed)).toBe(editProjection(typed))
  })

  it('draws an edited sheet as it was left, in its own place', () => {
    const [, lora] = toWorkbook(rs)
    const typed = asMatrix(lora)
    typed.data![3] = [{ v: 'note', m: 'note' }]
    const sheets = toWorkbook({ ...rs, edits: { 'LoRa CW': packSheet(typed) } })
    expect(sheets.map((s) => s.name)).toEqual(['Summary', 'LoRa CW'])
    expect(sheets[1].order).toBe(1)
    expect(sheets[1].celldata?.some((x) => x.v?.v === 'note')).toBe(true)
    expect(sheets[0].celldata).toEqual(toWorkbook(rs)[0].celldata)
  })
})
