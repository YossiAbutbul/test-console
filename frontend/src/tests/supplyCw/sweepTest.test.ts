/**
 * LoRa Voltage Sweep's plan: the CW points repeated per supply voltage,
 * voltage by voltage, held to the DC supply limit, and wired as the backend's
 * SupplyCwPoint (backend/sequence/models.py).
 */
import { describe, expect, it } from 'vitest'
import { wireStep } from '../engine/sweepTest'
import {
  parseSupplyCsv, supplyCwTest, toSupplyCsvBody, voltagesOf, CSV_HEADER_SUPPLY, type SupplyCwSettings,
} from './sweepTest'

const settings = (over: Partial<SupplyCwSettings> = {}): SupplyCwSettings => ({
  ...supplyCwTest.resolve({
    rows: [{ freq: '902.3,915', power: '14', paMode: 2, marginDb: '1' }],
    supply: { nominalV: '3.6', percent: '10', supplySettleMs: 500 },
  }),
  maxV: 5,
  ...over,
})

describe('LoRa Voltage Sweep plan', () => {
  it('steps nominal ± the swing, low to high', () => {
    expect(voltagesOf('3.6', '10')).toEqual([3.24, 3.6, 3.96])
    expect(voltagesOf('3.6', '0')).toEqual([3.6])
    expect(voltagesOf('', '10')).toEqual([])
    expect(voltagesOf('3.6', '80')).toEqual([])
  })

  it('repeats the CW points at each voltage, voltage by voltage', () => {
    const plan = supplyCwTest.plan(settings())
    expect(plan.map((p) => [p.supplyV, p.freq])).toEqual([
      [3.24, 902.3], [3.24, 915], [3.6, 902.3], [3.6, 915], [3.96, 902.3], [3.96, 915],
    ])
  })

  it('refuses a voltage above the DC supply limit, and runs once it is raised', () => {
    expect(supplyCwTest.problem(settings({ nominalV: '4.8' })))
      .toBe('5.28 V is above the 5 V DC supply limit (Settings)')
    expect(supplyCwTest.problem(settings({ nominalV: '4.8', maxV: 6 }))).toBeNull()
  })

  it('refuses an unusable nominal or swing rather than planning nothing', () => {
    expect(supplyCwTest.problem(settings({ nominalV: '' }))).toMatch(/nominal supply voltage/)
    expect(supplyCwTest.problem(settings({ percent: '-5' }))).toMatch(/swing/)
  })

  it('wires each point with its supply voltage, and the step with its limit', () => {
    const w = wireStep(supplyCwTest, settings())
    expect(w.test).toBe('supply-cw')
    expect(w.points[0]).toEqual({ freq_mhz: 902.3, power_dbm: 14, pa_mode: 2, margin_db: 1, supply_v: 3.24 })
    expect(w.supply).toEqual({ settle_ms: 500, max_v: 5, nominal_v: 3.6 })
  })

  it('reads back what it exports, supply voltage included', () => {
    const rows = [3.24, 3.96].map((v) => ({
      ...supplyCwTest.blankRow({ freq: 915, pow: 14, paMode: 2, marginDb: 1, supplyV: v }),
      measured_dbm: 13.6, measured_dbm_raw: -6.4, current_a: 0.12, voltage_v: v, ok: true, verdict: 'pass' as const,
    }))
    const csv = [CSV_HEADER_SUPPLY.join(','), ...toSupplyCsvBody(rows).map((r) => r.join(','))].join('\n')
    const back = parseSupplyCsv(csv)
    expect(back.map((r) => [r.supply_v, r.freq_mhz, r.measured_dbm, r.verdict])).toEqual([
      [3.24, 915, 13.6, 'pass'], [3.96, 915, 13.6, 'pass'],
    ])
  })

  it('says what is missing from a CW export imported here', () => {
    expect(() => parseSupplyCsv('Freq [MHz],Set [dBm],Measured [dBm]\n915,14,13')).toThrow(/missing Supply \[V\]/)
  })
})
