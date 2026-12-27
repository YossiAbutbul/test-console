import { describe, expect, it } from 'vitest'
import type { Cell, Sheet } from './sheetModel'
import { atpChanges, cellRef, snapshot } from './atpEdits'
import { DEFAULT_LOOK } from './univerSheets'

const sheets = (cells: Record<string, Cell>): Sheet[] => [{
  id: 'a', name: 'Power',
  celldata: Object.entries(cells).map(([at, v]) => {
    const [r, c] = at.split(',').map(Number)
    return { r, c, v: { ...DEFAULT_LOOK, ...v } }
  }),
}]
const view = { '0,0': { v: 13.8 }, '0,1': { f: '=IF(A1>10,"Pass","Fail")', v: 'Pass' }, '0,2': { v: -9, own: -0.4 } }
const sent = snapshot(sheets(view))
const first = sent
const changes = (now: Record<string, Cell>, before = first) => atpChanges({ sent, first }, before, snapshot(sheets(now)))

describe('edits in the ATP view', () => {
  it('names cells as Excel does', () => {
    expect([cellRef(0, 0), cellRef(24, 25), cellRef(9, 26), cellRef(0, 702)]).toEqual(['A1', 'Z25', 'AA10', 'AAA1'])
  })
  it('are none for a formula that only came out differently', () => {
    expect(changes({ ...view, '0,1': { ...view['0,1'], v: 'Fail' } })).toEqual({})
  })
  it('say what the app had, also under one typed before', () => {
    expect(changes({ ...view, '0,0': { v: 9 }, '0,2': { v: 1 }, '3,3': { v: 'note' } })).toEqual({ Power: {
      A1: { was: 13.8, value: 9, look: {} }, C1: { was: -0.4, value: 1, look: {} },
      D4: { was: null, value: 'note', look: {} },
    } })
  })
  it('hold only the look that changed, null for a setting taken off', () => {
    const bold = { ...view, '0,0': { v: 13.8, bl: 1, ct: { fa: '0.0' } } }
    expect(changes(bold)).toEqual({ Power: { A1: { was: 13.8, value: 13.8, look: { bl: 1, fa: '0.0' } } } })
    expect(changes(view, snapshot(sheets(bold))).Power.A1.look).toEqual({ bl: null, fa: null })
  })
  it('put back what was cleared, and clear what was typed', () => {
    const cleared = { '0,1': view['0,1'], '0,2': view['0,2'] }
    expect(changes(cleared).Power.A1).toEqual({ was: 13.8, value: null, look: {} })
    expect(changes(view, snapshot(sheets(cleared))).Power.A1.value).toBe(13.8)
  })
  it('tell the app its own formula as it wrote it', () => {
    const spaced = snapshot(sheets({ ...view, '0,1': { f: '=IF(A1>10, "Pass", "Fail")', v: 'Pass' } }))
    const typed = snapshot(sheets({ ...view, '0,1': { v: 'Waived' } }))
    expect(atpChanges({ sent, first: spaced }, typed, spaced).Power.B1.value).toBe(view['0,1'].f)
  })
})
