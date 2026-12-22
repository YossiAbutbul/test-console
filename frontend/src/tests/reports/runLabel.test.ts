import { describe, expect, it } from 'vitest'
import type { ReportEntry } from '../../api/reports'
import { differing, measured, runsByTest } from './runLabel'
import { openAt } from './sheetTab'

function run(id: string, over: Partial<ReportEntry> = {}): ReportEntry {
  return {
    id, test: 'tx-cw-automation', title: 'LoRa CW automation', added_at: '2026-12-22T14:31:43', note: '', operator: '',
    dut: { mac: '80E127FAB3F6', nickname: null }, settings: [], temperature: '',
    columns: ['Freq [MHz]', 'Set [dBm]', 'Measured [dBm]'], rows: [[902.3, 14, 13.8]],
    summary: { points: 1, passed: 1, failed: 0 }, ...over,
  } as ReportEntry
}

describe('what tells runs apart', () => {
  it('says what was measured', () => {
    expect(measured(run('a', { temperature: '-20' }))).toBe('902.3 MHz · 14 dBm · -20 °C')
    expect(measured(run('a', { columns: ['Frequency [MHz]'], rows: [[1], [3], [2], [4], [4]] }))).toBe('1 to 4 MHz (4)')
    expect(measured(run('a', { columns: ['X'], rows: [[1]] }))).toBe('')
  })
  it('says only the settings the runs differ by', () => {
    const a = run('a', { settings: [['RBW', '100'], ['Loss', '1.5']] })
    const b = run('b', { settings: [['RBW', '300'], ['Loss', '1.5']] })
    expect(differing(a, [a, b])).toBe('RBW: 100')
    expect(differing(a, [a])).toBe('')
  })
  it('groups by test, named without the sheets', () => {
    const g = runsByTest([run('a'), run('b', { test: 'x', title: 'Other' }), run('c')])
    expect(g.map((x) => [x.title, x.runs.map((r) => r.id)])).toEqual([['LoRa CW automation', ['a', 'c']], ['Other', ['b']]])
  })
})

describe('the open tab', () => {
  const sheets = [{ name: 'A', status: 1 }, { name: 'B', status: 0 }]
  it('is kept in a new grid, or the first when it is gone', () => {
    expect(openAt(sheets, 'B').map((s) => s.status)).toEqual([0, 1])
    expect(openAt(sheets, 'gone')).toBe(sheets)
  })
})
