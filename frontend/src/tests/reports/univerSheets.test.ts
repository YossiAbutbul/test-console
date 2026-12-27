import { describe, expect, it } from 'vitest'
import type { ICellData, IWorkbookData } from '@univerjs/presets'
import { cellsOf, type Sheet } from './sheetModel'
import { editProjection } from './sheetEdits'
import { fromUniver, toUniver } from './univerSheets'

const noFormula = () => ''
/** As Univer hands a workbook back: styles by id, in a list of their own. */
function handedBack(sheets: Sheet[], change?: (wb: IWorkbookData) => void): Sheet[] {
  const wb = structuredClone({ styles: {}, ...toUniver(sheets) }) as IWorkbookData
  for (const ws of Object.values(wb.sheets)) {
    for (const row of Object.values(ws.cellData ?? {})) {
      for (const x of Object.values(row as Record<number, ICellData>)) {
        const id = `st${Object.keys(wb.styles).length}`
        wb.styles[id] = x.s as object
        x.s = id
      }
    }
  }
  change?.(wb)
  return fromUniver(wb, noFormula)
}

const sheet: Sheet = {
  id: 's1', name: 'LoRa CW', row: 40, column: 12, showGridLines: 0,
  celldata: [
    { r: 0, c: 0, v: { v: 'MAC', bl: 1, bg: '#2B3A4A', fc: '#FFFFFF', ff: 'Calibri', fs: 11, tb: '1' } },
    { r: 1, c: 0, v: { v: '0012', ht: 0, vt: 0, it: 1, un: 1, cl: 1 } },
    { r: 1, c: 1, v: { v: 13.8, ct: { fa: '0.00' }, tb: '2', ht: 2 } },
    { r: 2, c: 1, v: { f: '=SUM(B2:B2)', v: 13.8, bd: { b: { style: 8, color: '#0000FF' } } } },
    { r: 3, c: 1, v: { v: false } },
  ],
  config: {
    columnlen: { 0: 120 }, rowlen: { 0: 22 }, rowhidden: { 5: 0 }, colhidden: { 3: 0 },
    merge: { '4_0': { r: 4, c: 0, rs: 1, cs: 3 } },
  },
  frozen: { type: 'rangeBoth', range: { row_focus: 0, column_focus: 0 } },
  filter_select: { row: [0, 2], column: [0, 1] },
}

describe('a sheet to Univer and back', () => {
  const [back] = handedBack([sheet])
  const at = (r: number, c: number) => cellsOf(back).find(([a, b]) => a === r && b === c)?.[2]

  it('keeps values, looks and formulas', () => {
    for (const [r, c, v] of cellsOf(sheet)) expect(at(r, c)).toMatchObject(v)
    expect(at(1, 0)?.v).toBe('0012')
    expect(at(3, 1)?.v).toBe(false)
  })
  it('keeps sizes, merges, the freeze and the filter', () => {
    expect(back.config).toEqual(sheet.config)
    expect(back.frozen).toEqual(sheet.frozen)
    expect(back.filter_select).toEqual(sheet.filter_select)
  })
  it('is the same again the next time round', () => {
    expect(editProjection(handedBack([back])[0])).toBe(editProjection(back))
  })
  it('says a removed filter is gone, and which rows one hides', () => {
    const [off] = handedBack([sheet], (wb) => { wb.resources = [] })
    expect(off.filter_select).toBeNull()
    const [on] = handedBack([{ ...sheet, filters: [{ colId: 1 }], filterHidden: [2] }])
    expect([on.filters, on.filterHidden]).toEqual([[{ colId: 1 }], [2]])
  })
  it('gives a formatted column to its cells, as far as the data goes', () => {
    const [s] = handedBack([sheet], (wb) => { wb.sheets.s1.columnData![1] = { s: { bg: { rgb: 'rgb(255, 255, 0)' } } } })
    const inB = cellsOf(s).filter(([, c]) => c === 1)
    expect(inB.map(([r, , v]) => [r, v.bg])).toEqual(expect.arrayContaining([[0, '#FFFF00'], [3, '#FFFF00']]))
    expect(Math.max(...inB.map(([r]) => r))).toBe(3)
  })
  it('reads text with line breaks', () => {
    const [s] = handedBack([sheet], (wb) => {
      wb.sheets.s1.cellData![6] = { 0: { p: { id: 'd', documentStyle: {}, body: { dataStream: 'one\rtwo\r\n' } } } }
    })
    expect(cellsOf(s).find(([r]) => r === 6)?.[2].v).toBe('one\ntwo')
  })
})

describe('a sheet kept from the grid before', () => {
  it('opens from its matrix, with the borders its menu drew', () => {
    const wb = toUniver([{
      id: 's0', name: 'Old', data: [[{ v: 'a', ff: 5 }, null], [null, { v: 2 }]],
      config: { borderInfo: [{
        rangeType: 'range', borderType: 'border-outside', style: '8', color: '#FF0000',
        range: [{ row: [0, 1], column: [0, 1] }],
      }] },
    }])
    const cells = wb.sheets!.s0.cellData!
    const red = { s: 8, cl: { rgb: '#FF0000' } }
    expect(cells[0][0]).toMatchObject({ v: 'a', s: { ff: 'Calibri', bd: { t: red, l: red } } })
    expect(cells[1][1]).toMatchObject({ v: 2, s: { bd: { b: red, r: red } } })
    expect(cells[0][1]).toEqual({ s: { ff: 'Calibri', fs: 11, bd: { t: red, r: red } } })
  })
})

describe('what draws over the cells', () => {
  it('goes along: pictures and conditional colours', () => {
    const wb = toUniver([{
      ...sheet, images: [{ id: 'p', src: '/a.svg', left: 5, top: 6, width: 560, height: 320 }],
      conditions: [{ range: [1, 2, 3, 4], formula: '=C2="Fail"', look: { bg: '#FFC7CE' }, stop: true }],
    }])
    const res = (n: string) => JSON.parse(wb.resources!.find((r) => r.name === n)!.data)
    expect(res('SHEET_DRAWING_PLUGIN').s1.data.p.transform).toMatchObject({ left: 5, top: 6, width: 560 })
    expect(res('SHEET_CONDITIONAL_FORMATTING_PLUGIN').s1[0]).toMatchObject({
      stopIfTrue: true, ranges: [{ startRow: 1, startColumn: 2, endRow: 3, endColumn: 4 }],
      rule: { value: '=C2="Fail"', style: { bg: { rgb: '#FFC7CE' } } },
    })
  })
})
