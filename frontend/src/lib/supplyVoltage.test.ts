import { describe, expect, it } from 'vitest'
import { supplyVoltageOf, supplyVoltageValid, supplyVolts, withSupplyInstrument } from './supplyVoltage'

describe('supply voltage', () => {
  it('is off by default, at the nominal 3.6 V', () => {
    expect(supplyVoltageOf(undefined)).toEqual({ enabled: false, volts: '3.6' })
  })

  it('reads presets and custom values, and refuses what would hurt the DUT', () => {
    expect(supplyVolts({ enabled: true, volts: '3.24' })).toBe(3.24)
    expect(supplyVolts({ enabled: true, volts: '3.3' })).toBe(3.3)
    for (const bad of ['', '3.', 'abc', '0', '-1', '36']) {
      expect(supplyVolts({ enabled: true, volts: bad }), bad).toBe(bad === '3.' ? 3 : null)
    }
  })

  it('never blocks Send while off, whatever is typed', () => {
    expect(supplyVoltageValid({ enabled: false, volts: '36' })).toBe(true)
    expect(supplyVoltageValid({ enabled: true, volts: '36' })).toBe(false)
  })

  it('needs the DC analyzer only when it sets the voltage, and once', () => {
    expect(withSupplyInstrument(['power-sensor'], { enabled: false, volts: '3.6' })).toEqual(['power-sensor'])
    expect(withSupplyInstrument(['power-sensor'], { enabled: true, volts: '3.6' })).toEqual(['power-sensor', 'dc-analyzer'])
    expect(withSupplyInstrument(['dc-analyzer'], { enabled: true, volts: '3.6' })).toEqual(['dc-analyzer'])
  })
})
