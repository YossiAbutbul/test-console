import { describe, expect, it } from 'vitest'
import type { RowSpectrum } from '../../types/models'
import type { LoadPullResultRow } from '../../store/loadPullPageStore'
import { SUITE_TESTS } from '../fullRun/catalog'
import { loadPullReportEntry } from '../loadPull/reportEntry'

const spectrum: RowSpectrum = {
  dbm: [-80, 14, -80], start_hz: 914.5e6, stop_hz: 915.5e6, capture: 'Peak · single sweep', loss_db: 1.5,
}
// Whatever each test calls its reading.
const measured = { ok: true, measured_dbm: 14, tx_power_dbm: 14, measuredHz: 915e6, verdict: 'pass' }

// Occupied bandwidth's spectrum is its own trace (loraObw/spectra.test.ts).
const tests = SUITE_TESTS.filter((t) => !t.id.includes('obw'))

describe('the spectra of a run measured with the analyzer', () => {
  it.each(tests.map((t) => [t.id, t] as const))('%s adds one per point, named by what was set', (_id, t) => {
    const s = t.resolve({})
    const rows = t.plan(s).map((p) => ({ ...t.blankRow(p), ...measured }))
    expect(rows.length).toBeGreaterThan(0)
    const got = t.report(s, rows.map((r) => ({ ...r, spectrum }))).spectra!
    expect(got).toHaveLength(rows.length)
    expect(got[0]).toMatchObject({ ...spectrum, obw_hz: null })
    expect(got[0].point).toMatch(/^[\d.]+ MHz · /)
    // Two points worded alike would be averaged as one.
    expect(new Set(got.map((g) => g.point)).size).toBe(rows.length)
  })

  it.each(tests.map((t) => [t.id, t] as const))('%s adds none for the power sensor, or without a reading', (_id, t) => {
    const s = t.resolve({})
    const [p] = t.plan(s)
    const blank = t.blankRow(p)
    expect(t.report(s, [{ ...blank, ...measured }]).spectra).toEqual([])
    expect(t.report(s, [{ ...blank, spectrum }]).spectra).toEqual([])
  })

  it('says which supply voltage a Voltage Sweep point ran at', () => {
    for (const t of tests.filter((x) => /supply/.test(x.id))) {
      const s = t.resolve({})
      const p = t.plan(s)
      // Only the last row has a spectrum: it must not take the first's voltage.
      const rows = p.map((x, i) => ({ ...t.blankRow(x), ...measured, ...(i === p.length - 1 ? { spectrum } : {}) }))
      const [only] = t.report(s, rows).spectra!
      expect(only.point).toContain(`supply ${rows[rows.length - 1].supply_v.toFixed(2)} V`)
    }
  })

  it('names a Load Pull point by its position', () => {
    const row = {
      pos_pulses: 300, pos_mm: 1.5, freq_mhz: 915, power_dbm_setting: 14, att_db: 3, power_dbm: 14, error: null, spectrum,
    } as unknown as LoadPullResultRow
    const e = loadPullReportEntry([row], {
      isLte: false, freqSpec: '915', freqUnit: 'MHz', powerSpec: '14', attSpec: '3', paMode: 1,
      powerSource: 'spectrum', settleMs: 400,
    })
    expect(e.spectra![0].point).toBe('915 MHz · 14 dBm · PA mode 1 · 1.5 mm · att 3 dB')
  })
})
