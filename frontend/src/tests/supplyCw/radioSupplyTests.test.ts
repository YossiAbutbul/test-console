/**
 * LTE and BLE Voltage Sweep: each radio's CW points repeated per supply
 * voltage, wired as the backend's LteSupplyPoint and BleSupplyPoint
 * (backend/sequence/models.py), with the Supply column in front of the
 * radio's own in exports and reports.
 */
import { describe, expect, it } from 'vitest'
import { wireStep } from '../engine/sweepTest'
import { bleSupplyTest, lteSupplyTest, parseBleSupplyCsv } from './radioSupplyTests'

const supply = { nominalV: '3.6', percent: '10', supplySettleMs: 500 }

describe('LTE Voltage Sweep', () => {
  const s = { ...lteSupplyTest.resolve({
    rows: [{ earfcn: '18900', power: '20', marginDb: '1' }], unit: 'earfcn', bands: [2], supply,
  }), maxV: 5 }

  it('repeats the LTE CW points at each voltage, and wires each with its voltage', () => {
    const plan = lteSupplyTest.plan(s)
    expect(plan.map((p) => p.supplyV)).toEqual([3.24, 3.6, 3.96])
    const w = wireStep(lteSupplyTest, s)
    expect(w.test).toBe('lte-supply-cw')
    expect(w.setup).toBe('main')
    expect(w.points.map((p) => [p.earfcn, p.supply_v])).toEqual([[18900, 3.24], [18900, 3.6], [18900, 3.96]])
    expect(w.supply).toEqual({ settle_ms: 500, max_v: 5, nominal_v: 3.6 })
    expect(lteSupplyTest.instruments(s)).toContain('dc-analyzer')
  })

  it('holds the voltages to the DC supply limit before the radio is asked', () => {
    expect(lteSupplyTest.problem({ ...s, nominalV: '4.8' })).toMatch(/above the 5 V DC supply limit/)
  })
})

describe('BLE Voltage Sweep', () => {
  const s = { ...bleSupplyTest.resolve({
    rows: [{ channel: '19', power: '31', minDbm: '', maxDbm: '' }], unit: 'channel', supply,
  }), maxV: 5 }

  it('runs on the BLE bench setup, with the Supply column in front of its own', () => {
    const w = wireStep(bleSupplyTest, s)
    expect(w.test).toBe('ble-supply-cw')
    expect(w.setup).toBe('ble')
    expect(w.points.map((p) => [p.channel, p.supply_v])).toEqual([[19, 3.24], [19, 3.6], [19, 3.96]])

    const rows = bleSupplyTest.plan(s).map((p) => ({
      ...bleSupplyTest.blankRow(p), measured_dbm: 4.2, ok: true,
    }))
    const { header, body } = bleSupplyTest.csv(rows)
    expect(header[0]).toBe('Supply [V]')
    expect(header).toContain('Channel')
    const report = bleSupplyTest.report(s, rows)
    expect(report.test).toBe('ble-voltage-sweep')
    expect(report.columns[0]).toBe('Supply [V]')
    expect(report.settings?.[0]).toEqual(['Supply', '3.24, 3.6, 3.96 V (3.6 V ± 10 %)'])

    const csv = [header.join(','), ...body.map((r) => r.join(','))].join('\n')
    expect(parseBleSupplyCsv(csv).map((r) => [r.supply_v, r.channel])).toEqual([[3.24, 19], [3.6, 19], [3.96, 19]])
  })
})
