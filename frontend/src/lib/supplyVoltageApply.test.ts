import { afterEach, describe, expect, it, vi } from 'vitest'
import { dcAnalyzerApi, type DcAnalyzerState } from '../api/dcAnalyzer'
import { applySupplyVoltage } from './supplyVoltage'
import { onDcSupplyChanged, roundVolts } from './dcSupplySync'
import * as client from '../api/client'

const state = (patch: Partial<DcAnalyzerState>): DcAnalyzerState => ({
  connected: true, idn: null, channel: 1, module: null, output_on: true,
  voltage_set_v: null, current_limit_a: null, voltage_v: null, current_a: null,
  power_w: null, voltage_range_auto: null, current_range_auto: null, error: null,
  ...patch,
})

afterEach(() => vi.restoreAllMocks())

describe('applySupplyVoltage', () => {
  it('does nothing while off', async () => {
    const apply = vi.spyOn(dcAnalyzerApi, 'apply')
    await applySupplyVoltage({ enabled: false, volts: '3.24' }, () => {})
    expect(apply).not.toHaveBeenCalled()
  })

  it('passes when the analyzer reads back the voltage asked for', async () => {
    vi.spyOn(dcAnalyzerApi, 'apply').mockResolvedValue(state({ voltage_set_v: 3.2399999 }))
    const log = vi.fn()
    await applySupplyVoltage({ enabled: true, volts: '3.24' }, log)
    expect(log).toHaveBeenCalledWith('Supply set to 3.24 V (read back 3.24 V)')
  })

  it('fails, before the radio is keyed, when the read-back differs or is missing', async () => {
    vi.spyOn(dcAnalyzerApi, 'apply').mockResolvedValueOnce(state({ voltage_set_v: 3.6 }))
    await expect(applySupplyVoltage({ enabled: true, volts: '3.96' }, () => {}))
      .rejects.toThrow('reads 3.6 V, not 3.96 V')
    vi.spyOn(dcAnalyzerApi, 'apply').mockResolvedValueOnce(state({ voltage_set_v: null }))
    await expect(applySupplyVoltage({ enabled: true, volts: '3.96' }, () => {}))
      .rejects.toThrow('could not read the setpoint back')
  })
})

describe('dc supply change signal', () => {
  it('fires after a settings call, answered or not, so the sidebar reads back', async () => {
    const heard = vi.fn()
    const off = onDcSupplyChanged(heard)
    vi.spyOn(client, 'http').mockResolvedValueOnce(state({}))
    await dcAnalyzerApi.apply({ voltage_v: 3.6 })
    vi.spyOn(client, 'http').mockRejectedValueOnce(new Error('409'))
    await expect(dcAnalyzerApi.apply({ voltage_v: 3.6 })).rejects.toThrow()
    off()
    await dcAnalyzerApi.apply({ voltage_v: 3.6 }).catch(() => {})
    expect(heard).toHaveBeenCalledTimes(2)
  })

  it('rounds the scaled setpoint to the millivolt', () => {
    expect(roundVolts(3.5999999)).toBe(3.6)
  })
})
