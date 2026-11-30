import { describe, expect, it } from 'vitest'
import type { LoadPullResultRow } from '../../store/loadPullPageStore'
import { LOAD_PULL_REPORT_COLUMNS, loadPullReportEntry } from './reportEntry'

const row = (o: Partial<LoadPullResultRow> = {}): LoadPullResultRow => ({
  pos_pulses: 300, pos_mm: 1.5, freq_mhz: 915, power_dbm_setting: 14,
  power_dbm: 13.2, power_dbm_raw: 33.2, current_a: 0.1205,
  r_ohm: 48.1, x_ohm: -3.2, s11_db: -18.4, error: null, ...o,
})

const settings = {
  isLte: false, freqSpec: '915', freqUnit: 'MHz', powerSpec: '14', attSpec: null,
  paMode: 1, powerSource: 'sensor' as const, settleMs: 400,
}

describe('loadPullReportEntry', () => {
  it('is the export table, row for row', () => {
    const e = loadPullReportEntry([row(), row({ error: 'sensor timeout', s11_db: null, r_ohm: null, x_ohm: null })], settings)
    expect(e.test).toBe('lora-load-pull')
    expect(e.columns).toEqual([...LOAD_PULL_REPORT_COLUMNS])
    // No verdict: the report's summary says "-" for it.
    expect(e.columns.map((c) => c.toLowerCase())).not.toContain('verdict')
    const [first, second] = e.rows
    expect(first.slice(0, 9)).toEqual([1, 1.5, 300, 915, 14, null, 13.2, 33.2, 120.5])
    expect(first[12]).toBeCloseTo(1.27, 2)
    expect(first[13]).toBe('ok')
    expect(second[12]).toBeNull()
    expect(second[13]).toBe('sensor timeout')
  })

  it('leaves VSWR empty at total reflection, which JSON could not carry', () => {
    const [r] = loadPullReportEntry([row({ s11_db: 0.5 })], settings).rows
    expect(r[12]).toBeNull()
  })

  it('names the run by radio, with its settings', () => {
    const lora = loadPullReportEntry([], { ...settings, attSpec: '0-10:2' })
    expect(lora.settings).toEqual([
      ['Frequency', '915 MHz'], ['Power', '14 dBm'], ['Attenuation', '0-10:2 dB'],
      ['PA mode', '1'], ['Power source', 'Power sensor'], ['Settle', '400 ms'],
    ])
    const lte = loadPullReportEntry([], { ...settings, isLte: true, freqSpec: '18900', freqUnit: 'EARFCN', powerSource: 'spectrum' })
    expect(lte.test).toBe('lte-load-pull')
    expect(lte.title).toBe('LTE Load Pull')
    expect(lte.settings).toEqual([
      ['Frequency', '18900 EARFCN'], ['Power', '14 dBm'], ['Power source', 'Spectrum analyzer'], ['Settle', '400 ms'],
    ])
  })
})
