/** LTE and BLE Occupied BW: what each sends the backend, its limits, and the
 *  export read back. */
import { describe, expect, it } from 'vitest'
import { DEFAULT_BANDS } from '../../lib/earfcn'
import { powerSourceOfResolved, wireStep } from '../engine/sweepTest'
import type { RadioObwRow } from './makeObwTest'
import {
  bleObwRows, bleObwTest, lteObwRows, lteObwTest, parseBleObwCsv, parseLteObwCsv, type LteObwSignal,
} from './radioObwTests'

const lte = (obw = {}) => lteObwTest.resolve({ rows: lteObwRows('mhz'), unit: 'mhz', bands: DEFAULT_BANDS, obw })
const ble = (obw = {}) => bleObwTest.resolve({ rows: bleObwRows('channel'), unit: 'channel', obw })
const csvText = (c: { header: string[]; body: unknown[][] }) => [c.header, ...c.body].map((r) => r.join(',')).join('\n')

describe('LTE Occupied BW', () => {
  it("opens on the ATP's channels and its limit", () => {
    const w = wireStep(lteObwTest, lte())
    expect(lteObwTest.problem(lte())).toBeNull()
    expect(w).toMatchObject({ test: 'lte-obw', setup: 'main', obw: { hold_s: 10, detector: 'POS' } })
    expect(w.points.map((p) => [p.earfcn, p.band, p.freq_mhz])).toEqual([[23095, 12, 707.5], [20175, 4, 1732.5], [18900, 2, 1880]])
    expect(w.points[0]).toMatchObject({ percent: 99, obw_max_hz: 1_200_000, obw_min_hz: null, margin_db: null, span_hz: 10_000_000 })
  })
  it('is the same channels typed as EARFCNs', () => {
    const s = lteObwTest.resolve({ rows: lteObwRows('earfcn'), unit: 'earfcn', bands: DEFAULT_BANDS })
    expect(lteObwTest.plan(s).map((p) => p.earfcn)).toEqual([23095, 20175, 18900])
  })
  it('refuses a span the channel does not fit in, and asks no power source', () => {
    expect(lteObwTest.problem(lte({ spanKhz: '3000' }))).toMatch(/span of at least 5000 kHz/)
    // Exactly the channel's width is enough.
    expect(lteObwTest.problem(lte({ spanKhz: '5000' }))).toBeNull()
    expect(lteObwTest.problem(lte({ holdS: '' }))).toMatch(/hold time/)
    expect(powerSourceOfResolved(lte())).toBeUndefined()
  })
  it('reads its own export back', () => {
    const s = lte()
    const row: RadioObwRow<LteObwSignal> = {
      ...lteObwTest.blankRow(lteObwTest.plan(s)[2]), obw_hz: 1_094_200, xdb_hz: 1_250_000, verdict: 'pass', ok: true, status: 0,
    }
    expect(parseLteObwCsv(csvText(lteObwTest.csv([row])))[0]).toMatchObject({
      earfcn: 18900, band: 2, freq_mhz: 1880, bandwidth: 2, rb_count: row.rb_count, obw_hz: 1_094_200, verdict: 'pass',
    })
    expect(() => parseBleObwCsv(csvText(lteObwTest.csv([row])))).toThrow(/Channel/)
  })
})

describe('BLE Occupied BW', () => {
  it("opens on the ATP's channels and its limit, with the packets", () => {
    const w = wireStep(bleObwTest, ble())
    expect(w).toMatchObject({ test: 'ble-obw', setup: 'ble', obw: { hold_s: 10, detector: 'POS' } })
    expect(w.ble_packets).toBeTruthy()
    expect(w.points.map((p) => p.freq_mhz)).toEqual([2402, 2446, 2480])
    expect(w.points[0]).toMatchObject({ obw_min_hz: 500_000, obw_max_hz: null, min_dbm: null, max_dbm: null })
  })
  it('allows the transmission, which outlasts the hold, in its time', () => {
    const s = ble()
    // 0.x s settle + 10 s hold, rounded up, + 8 s: at least 18 s a point.
    expect(bleObwTest.estimateMs(s, bleObwTest.plan(s))).toBeGreaterThan(3 * 18_000)
    expect(bleObwTest.stepTimeoutMs(s)).toBeGreaterThan(18_000)
  })
})
