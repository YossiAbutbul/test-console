import { describe, expect, it } from 'vitest'
import type { ReportEntry } from '../../api/reports'
import {
  compareRuns, comparableTests, comparisonCsv, compareWorkbook, defaultX, defaultY, keyColumns, numericColumns, overview,
  runLabels,
  runStats,
} from './compareRuns'

const COLS = ['Freq [MHz]', 'Set [dBm]', 'PA mode', 'Measured [dBm]', 'Raw [dBm]', 'Path loss [dB]', 'Verdict']

function entry(id: string, mac: string, rows: Array<Array<string | number | null>>, extra: Partial<ReportEntry> = {}): ReportEntry {
  return {
    id, test: 'tx-cw-automation', title: 'LoRa CW · 902.3 MHz', columns: COLS, rows,
    dut: { mac }, note: '', operator: '', settings: [], added_at: '2026-12-01T10:00:00Z',
    summary: { points: rows.length, passed: 0, failed: 0 }, ...extra,
  }
}

const a = entry('a', 'AA', [
  [902.3, 14, 2, 14.1, -6, 20, 'pass'],
  [915, 14, 2, 14.3, -6, 20, 'pass'],
  [902.3, 20, 2, 19.8, 0, 20, 'pass'],
])
const b = entry('b', 'BB', [
  [902.3, 14, 2, 13.9, -6, 20, 'pass'],
  [915, 14, 2, 14.9, -6, 20, 'fail'],
  [902.3, 20, 2, 19.6, 0, 20, 'pass'],
])

describe('compareRuns', () => {
  it('compares a frequency error in ppm, not the carrier it was measured on', () => {
    const cols = ['Frequency [MHz]', 'Power [dBm]', 'PA mode', 'Tolerance [± ppm]', 'Measured [MHz]', 'Error [Hz]', 'Error [ppm]']
    const n = [0, 1, 3, 4, 5, 6]
    expect(defaultX(cols, n)).toBe(0)
    expect(defaultY(cols, n, 0)).toBe(6)
    // Power and PA mode tell points apart; the tolerance and the readings
    // ahead of the ppm do not.
    expect(keyColumns(cols, 0, 6)).toEqual([1, 2])
  })

  it('picks frequency across and measured power as the value', () => {
    const n = numericColumns([a, b])
    expect(n).toEqual([0, 1, 2, 3, 4, 5])
    expect(defaultX(COLS, n)).toBe(0)
    expect(defaultY(COLS, n, 0)).toBe(3)
    // Set and PA mode tell points apart; Raw and Path loss do not.
    expect(keyColumns(COLS, 0, 3)).toEqual([1, 2])
  })

  it('lines points up by their settings and frequency, against the average', () => {
    const c = compareRuns([a, b], 0, 3, 'mean')
    expect(c.settings.map((s) => s.label)).toEqual(['Set 14 · PA mode 2', 'Set 20 · PA mode 2'])
    expect(c.points.map((p) => [p.x, p.values])).toEqual([
      [902.3, [14.1, 13.9]], [915, [14.3, 14.9]], [902.3, [19.8, 19.6]],
    ])
    const p915 = c.points[1]
    expect(p915.ref).toBeCloseTo(14.6)
    expect(p915.deltas[0]).toBeCloseTo(-0.3)
    expect(p915.spread).toBeCloseTo(0.6)
  })

  it('reads against one unit, and says how far each run is from it', () => {
    const c = compareRuns([a, b], 0, 3, 0)
    expect(c.points[1].deltas[1]).toBeCloseTo(0.6)
    const s = runStats(c.points, 2)
    expect(s[0]).toEqual({ worst: 0, mean: 0 })
    expect(s[1].worst).toBeCloseTo(0.6)
  })

  it('keeps a point only one run has, and takes a re-measured point once', () => {
    const c3 = entry('c', 'CC', [
      [902.3, 14, 2, 15, -5, 20, 'pass'],
      [902.3, 14, 2, 14.0, -6, 20, 'pass'],
      [930, 14, 2, 13, -7, 20, 'pass'],
    ])
    const c = compareRuns([a, c3], 0, 3, 'median')
    const p930 = c.points.find((p) => p.x === 930)!
    expect(p930.values).toEqual([null, 13])
    expect(p930.spread).toBeNull()
    expect(c.points.find((p) => p.x === 902.3)!.values).toEqual([14.1, 14.0])
  })

  it('does not split points by a column that only restates the frequency (an EARFCN)', () => {
    const cols = ['EARFCN', 'Band', 'Freq [MHz]', 'Set [dBm]', 'Measured [dBm]']
    const lte = (id: string, mac: string, off: number) => entry(id, mac, [
      [18900, 2, 1880, 23, 22.1 + off], [19150, 2, 1905, 23, 22.3 + off], [23095, 12, 707.5, 23, 21.9 + off],
    ], { columns: cols, test: 'lte-cw-automation' })
    const c = compareRuns([lte('l1', 'AA', 0), lte('l2', 'BB', 0.2)], 2, 4, 'mean')
    expect(c.settings.map((s) => s.label)).toEqual(['Set 23'])
    expect(c.points.map((p) => p.x)).toEqual([707.5, 1880, 1905])
  })

  it('reads a sweep at one frequency against the setting that varies (a supply voltage)', () => {
    const cols = ['Supply [V]', 'Freq [MHz]', 'Set [dBm]', 'Measured [dBm]']
    const run = entry('v', 'AA', [[3.24, 915, 14, 13.9], [3.6, 915, 14, 14.1], [3.96, 915, 14, 14.2]], { columns: cols })
    expect(defaultX(cols, [0, 1, 2, 3])).toBe(1)
    expect(defaultX(cols, [0, 1, 2, 3], [run])).toBe(0)
  })

  it('offers the tests with two runs, their tables lined up by column name', () => {
    // The same test from a report's workbook: its own column order, one
    // column fewer.
    const fromFile = entry('d', 'DD', [[13.8, 902.3, 14]], { columns: ['Measured [dBm]', 'Freq [MHz]', 'Set [dBm]'] })
    const single = entry('e', 'EE', [], { test: 'other' })
    const t = comparableTests([a, b, fromFile, single])
    expect(t).toHaveLength(1)
    expect(t[0].runs.map((r) => r.id)).toEqual(['a', 'b', 'd'])
    expect(t[0].title).toBe('LoRa CW')
    expect(t[0].runs[2].columns).toEqual(COLS)
    expect(t[0].runs[2].rows[0]).toEqual([902.3, 14, null, 13.8, null, null, null])
    // And its point lines up with theirs, though it has no PA mode.
    const c = compareRuns(t[0].runs, 0, 3, 'mean')
    expect(c.points.find((p) => p.x === 902.3 && p.setting.startsWith('14'))?.values).toEqual([14.1, 13.9, 13.8])
  })

  it('names a unit with two runs by when each was taken', () => {
    const again = entry('f', 'AA', [], { added_at: '2026-12-02T10:00:00Z' })
    const l = runLabels([a, b, again])
    expect(l[1]).toBe('BB')
    expect(l[0]).not.toBe(l[2])
    expect(l[0].startsWith('AA · ')).toBe(true)
  })

  it('writes the comparison as CSV', () => {
    const c = compareRuns([a, b], 0, 3, 'mean')
    const csv = comparisonCsv(['AA', 'BB'], 'Freq [MHz]', 'Measured [dBm]', c, 'Average').split('\r\n')
    expect(csv[0]).toBe('Freq [MHz],Settings,AA Measured [dBm],BB Measured [dBm],AA Δ,BB Δ,Average,Spread')
    expect(csv[2]).toBe('915,Set 14 · PA mode 2,14.3,14.9,-0.3,0.3,14.6,0.6')
  })
})

describe('overview', () => {
  it('gives each run and all runs of a test type their average, min and max', () => {
    const lines = overview([a, b])
    expect(lines.map((l) => l.unit)).toEqual(['AA', 'BB', null])
    expect(lines[0].value).toBe('Measured [dBm]')
    expect(lines[0].points).toBe(3)
    expect(lines[0].min).toBeCloseTo(14.1)
    expect(lines[0].max).toBeCloseTo(19.8)
    expect(lines[2].points).toBe(6)
    expect(lines[2].mean).toBeCloseTo((14.1 + 14.3 + 19.8 + 13.9 + 14.9 + 19.6) / 6)
    expect(lines[2].spread).toBeCloseTo(19.8 - 13.9)
    // B's 915 MHz point is 0.3 above the two runs' average there.
    expect(lines[1].worst).toBeCloseTo(0.3)
    expect(lines[2].worst).toBeNull()
  })

  it('takes a single run too, and another value when asked', () => {
    const lines = overview([a], { 'tx-cw-automation': 4 })
    // No all-units line for one unit: it would repeat the unit's.
    expect(lines).toHaveLength(1)
    expect(lines[0].value).toBe('Raw [dBm]')
    expect(lines[0].worst).toBeNull()
  })
})

describe('compareWorkbook', () => {
  it('opens on the overview, then a sheet with a graph per compared set of settings', () => {
    const wb = compareWorkbook('Sonata', [a, b])
    expect(wb.sheets.map((s) => s.name)).toEqual(['Overview', 'LoRa CW 1', 'LoRa CW 2'])
    expect(wb.sheets[1].subtitle).toContain('Set 14 · PA mode 2')
    expect(wb.sheets[0].bold_rows).toEqual([2])
    const s = wb.sheets[1]
    expect(s.columns).toEqual(['Freq [MHz]', 'AA', 'BB', 'AA Δ', 'BB Δ', 'Average', 'Spread'])
    expect(s.rows[1]).toEqual([915, 14.3, 14.9, -0.3, 0.3, 14.6, 0.6])
    expect(s.chart).toMatchObject({ x: 0, ys: [1, 2], y_title: 'Measured [dBm]' })
  })

  it('compares as chosen: a unit as reference', () => {
    const wb = compareWorkbook('Sonata', [a, b], { 0: { ref: 1 } })
    expect(wb.sheets[1].columns.at(-2)).toBe('BB (reference)')
    expect(wb.sheets[1].rows[1].slice(3, 5)).toEqual([-0.6, 0])
  })
})
