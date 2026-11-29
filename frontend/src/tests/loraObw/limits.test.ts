import { describe, expect, it } from 'vitest'
import { DEFAULT_LIMITS, etsiSubBand, limitsProblem, pointProblem, resolveLimits } from './limits'
import { DEFAULT_ROWS, etsiCaptureProblem, obwTest, resolveObw } from './sweepTest'
import { CSV_HEADER, parseObwCsv, toCsvBody } from './csv'
import type { ObwLimitSettings } from '../../store/obwPageStore'

const L = (patch: Partial<ObwLimitSettings>): ObwLimitSettings => ({ ...DEFAULT_LIMITS, ...patch })

describe('OBW limit profiles', () => {
  it('FCC judges 125/250 kHz by the 20 dB width and 500 kHz by the 6 dB width', () => {
    const hop = resolveLimits(L({ profile: 'fcc' }), 915, 0)
    expect(hop).toMatchObject({ x_db: 20, xdb_max_hz: 500e3, xdb_min_hz: null, obw_max_hz: null })
    expect(hop.limit_label).toBe('FCC 15.247(a)(1) · 20 dB BW ≤ 500 kHz')
    const dts = resolveLimits(L({ profile: 'fcc' }), 903, 2)
    expect(dts).toMatchObject({ x_db: 6, xdb_min_hz: 500e3, xdb_max_hz: null })
    expect(resolveLimits(L({ profile: 'fcc', fccHopMaxKhz: '250' }), 915, 1).xdb_max_hz).toBe(250e3)
  })

  it('ETSI puts the 99 % edges inside the operating channel, held in the sub-band', () => {
    expect(etsiSubBand(868.1)).toEqual({ lo: 868, hi: 868.6 })
    expect(etsiSubBand(868.0)).toEqual({ lo: 868, hi: 868.6 })
    expect(etsiSubBand(869.3)).toBeNull()
    // fc ± OCW/2, the OCW the LoRa bandwidth unless typed.
    const ch = resolveLimits(L({ profile: 'etsi' }), 868.1, 0)
    expect(ch).toMatchObject({ edge_lo_mhz: 868.0375, edge_hi_mhz: 868.1625 })
    expect(ch.limit_label).toBe('ETSI EN 300 220 · 99 % in 125 kHz channel')
    expect(resolveLimits(L({ profile: 'etsi', etsiOcwKhz: '200' }), 868.1, 0))
      .toMatchObject({ edge_lo_mhz: 868.0, edge_hi_mhz: 868.2 })
    // A channel overhanging its sub-band is clipped to it, and says so.
    const clip = resolveLimits(L({ profile: 'etsi' }), 868.55, 1)
    expect(clip).toMatchObject({ edge_lo_mhz: 868.425, edge_hi_mhz: 868.6 })
    expect(clip.limit_label).toMatch(/868 to 868\.6 MHz/)
    // In no sub-band (US 915): judged on its channel alone.
    expect(pointProblem(L({ profile: 'etsi' }), 915)).toBeNull()
    expect(resolveLimits(L({ profile: 'etsi' }), 915, 2)).toMatchObject({ edge_lo_mhz: 914.75, edge_hi_mhz: 915.25 })
    const typed = L({ profile: 'etsi', etsiLoMhz: '914.9', etsiHiMhz: '915.1' })
    expect(pointProblem(typed, 915)).toBeNull()
    expect(pointProblem(typed, 916)).toMatch(/outside the typed sub-band/)
    expect(resolveLimits(typed, 915, 0)).toMatchObject({ edge_lo_mhz: 914.9375, edge_hi_mhz: 915.0625 })
    expect(limitsProblem(L({ profile: 'etsi', etsiLoMhz: '868' }))).toMatch(/both/)
    expect(limitsProblem(L({ profile: 'etsi', etsiLoMhz: '869', etsiHiMhz: '868' }))).toMatch(/low < high/)
    expect(limitsProblem(L({ profile: 'etsi', etsiOcwKhz: '0' }))).toMatch(/channel width/)
  })

  it('custom takes any blank as not judged', () => {
    const c = resolveLimits(L({ profile: 'custom', customPercent: '95', customXdb: '26', customXdbMaxKhz: '200' }), 915, 0)
    expect(c).toMatchObject({ percent: 95, x_db: 26, xdb_max_hz: 200e3, obw_max_hz: null, obw_min_hz: null })
    expect(c.limit_label).toBe('Custom · 26 dB BW ≤ 200 kHz')
    expect(limitsProblem(L({ profile: 'custom', customPercent: '100' }))).toMatch(/percentage/)
    expect(limitsProblem(L({ profile: 'custom', customObwMinKhz: '200', customObwMaxKhz: '100' }))).toMatch(/above/)
    expect(limitsProblem(L({ profile: 'custom', customObwMaxKhz: 'abc' }))).toMatch(/not a number/)
  })

  it('none judges nothing', () => {
    expect(resolveLimits(L({ profile: 'none' }), 915, 0)).toMatchObject({
      xdb_max_hz: null, xdb_min_hz: null, obw_max_hz: null, edge_lo_mhz: null, limit_label: '',
    })
  })
})

describe('OBW sweep test', () => {
  it('plans the default rows with the capture their bandwidth calls for', () => {
    const s = resolveObw({})
    expect(s.rows).toEqual(DEFAULT_ROWS)
    const plan = obwTest.plan(s)
    expect(plan).toHaveLength(7)
    expect(plan[0]).toMatchObject({ freq: 902.3, bandwidth: 0, datarate: 7, span_hz: 500e3, rbw_hz: 3e3, vbw_hz: 10e3 })
    expect(plan[6]).toMatchObject({ freq: 903, bandwidth: 2, span_hz: 1.5e6, rbw_hz: 10e3, x_db: 6 })
    expect(obwTest.problem(s)).toBeNull()
    expect(obwTest.instruments(s)).toEqual(['spectrum'])
    const wired = obwTest.wire(s, plan)
    expect(wired.obw).toEqual({ hold_s: 10, detector: 'POS' })
    expect(wired.points[0]).toMatchObject({ freq_mhz: 902.3, power_dbm: 14, xdb_max_hz: 500e3 })
  })

  it('captures ETSI points the EN 300 220-1 way: RMS, RBW 1-3 % of the channel', () => {
    const s = { ...resolveObw({}), limits: L({ profile: 'etsi' }) }
    const plan = obwTest.plan(s)
    expect(plan[0]).toMatchObject({ span_hz: 500e3, rbw_hz: 3e3, vbw_hz: 10e3 })
    expect(plan[6]).toMatchObject({ span_hz: 1.5e6, rbw_hz: 10e3, vbw_hz: 30e3 })
    expect(obwTest.problem(s)).toBeNull()
    expect(obwTest.wire(s, plan).obw).toEqual({ hold_s: 10, detector: 'RMS' })
    // The FCC set is untouched, and its 250 kHz RBW would not do for ETSI.
    expect(s.capture.byBw[1].rbwKhz).toBe('10')
    expect(s.capture.etsiByBw[1]).toEqual({ spanKhz: '750', rbwKhz: '3', vbwKhz: '10' })
    expect(etsiCaptureProblem(s.capture.byBw[1], 250e3)).toMatch(/1 to 3 % of the 250 kHz channel/)
    expect(etsiCaptureProblem({ spanKhz: '200', rbwKhz: '3', vbwKhz: '10' }, 125e3)).toMatch(/at least 250 kHz/)
    const rows = [{ ...s.rows[0], bandwidth: 1 }]
    const wide = { ...s, rows, capture: { ...s.capture, etsiByBw: s.capture.byBw } }
    expect(obwTest.problem(wide)).toMatch(/EN 300 220 at 250 kHz: RBW/)
    expect(obwTest.wire(resolveObw({}), obwTest.plan(resolveObw({}))).obw?.detector).toBe('POS')
  })

  it('refuses a bad SF, capture or hold before anything is keyed', () => {
    const s = resolveObw({})
    expect(obwTest.problem({ ...s, rows: [{ ...s.rows[0], datarate: 13 }] })).toMatch(/an SF outside/)
    expect(obwTest.problem({ ...s, capture: { ...s.capture, holdS: '0' } })).toMatch(/hold/)
    const byBw = s.capture.byBw.map((b, i) => (i === 0 ? { ...b, rbwKhz: '' } : b))
    expect(obwTest.problem({ ...s, capture: { ...s.capture, byBw } })).toMatch(/125 kHz/)
  })

  it('exports and reads back its results, without the trace', () => {
    const s = resolveObw({})
    const row = {
      ...obwTest.blankRow(obwTest.plan(s)[0]),
      obw_hz: 124_300, obw_low_hz: 902_237_900, obw_high_hz: 902_362_200, center_offset_hz: 50,
      xdb_hz: 140_200, xdb_low_hz: 902_229_900, xdb_high_hz: 902_370_100, peak_dbm: 12.3,
      channel_power_dbm: 13.1, rbw_hz: 3000, trace_dbm: [-80, -10, -80],
      verdict: 'pass' as const, ok: true, status: 0, note: '',
    }
    const csv = [CSV_HEADER.join(','), ...toCsvBody([row]).map((r) => r.map((c) => `"${c}"`).join(','))].join('\n')
    const [back] = parseObwCsv(csv)
    expect(back).toMatchObject({
      freq_mhz: 902.3, bandwidth: 0, datarate: 7, obw_hz: 124_300, xdb_hz: 140_200, verdict: 'pass',
      limit_label: row.limit_label, trace_dbm: null,
    })
    expect(back.obw_low_hz).toBeCloseTo(902_237_900, 0)
    expect(() => parseObwCsv('a,b\n1,2')).toThrow(/Not an Occupied BW export/)
  })
})
