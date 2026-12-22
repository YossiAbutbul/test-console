import { describe, expect, it } from 'vitest'
import { DEFAULT_BANDS } from '../../lib/earfcn'
import { bleObwRows, bleObwTest, lteObwRows, lteObwTest } from '../radioObw/radioObwTests'
import type { ObwResultRow } from '../../store/obwPageStore'
import { obwTest } from './sweepTest'

const measured = {
  ok: true, status: 0, trace_dbm: [-60, 18, -60], trace_start_hz: 1e6, trace_stop_hz: 3e6,
  peak_dbm: 20.004, channel_power_dbm: 21.5, obw_hz: 1.1e6, verdict: 'pass' as const,
}

describe('the spectra an OBW test adds to a report', () => {
  const s = lteObwTest.resolve({ rows: lteObwRows('mhz'), unit: 'mhz', bands: DEFAULT_BANDS })
  const blank = lteObwTest.blankRow(lteObwTest.plan(s)[1])

  it('names the point and the capture by what was set, with the path loss apart', () => {
    const [sp] = lteObwTest.report(s, [{ ...blank, ...measured }]).spectra!
    expect(sp).toMatchObject({ freq_mhz: 1732.5, loss_db: 2, dbm: [-60, 18, -60], start_hz: 1e6, stop_hz: 3e6, obw_hz: 1.1e6, power_dbm: 21.5 })
    expect(sp.point).toMatch(/^1732\.5 MHz · -?\d+ dBm · 5 MHz · MCS \d+ · 6 RB$/)
    expect(sp.capture).toBe('Peak · max hold 10 s, span 10000 kHz, RBW 30 kHz, VBW 100 kHz')
  })
  it('leaves out a row that was not measured, or has no trace', () => {
    const rows = [
      { ...blank, ...measured, ok: false }, { ...blank, ...measured, error: 'read late' },
      { ...blank, ...measured, trace_dbm: null }, blank,
    ]
    expect(lteObwTest.report(s, rows).spectra).toEqual([])
  })
  it('is carried by BLE and LoRa as well', () => {
    const b = bleObwTest.resolve({ rows: bleObwRows('channel'), unit: 'channel' })
    const [ble] = bleObwTest.report(b, [{ ...bleObwTest.blankRow(bleObwTest.plan(b)[0]), ...measured, peak_dbm: 18.004 }]).spectra!
    expect(ble.point).toMatch(/^2402 MHz · ch 0 · param/)
    expect(ble.loss_db).toBe(0)
    const l = obwTest.resolve({})
    const [lora] = obwTest.report(l, [{ ...obwTest.blankRow(obwTest.plan(l)[0]), ...measured } as ObwResultRow]).spectra!
    expect(lora.point).toMatch(/MHz · -?\d+ dBm · \d+ kHz · SF\d+$/)
  })
})
