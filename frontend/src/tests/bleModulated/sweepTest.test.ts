import { describe, expect, it } from 'vitest'
import { wireStep } from '../engine/sweepTest'
import { bleCwTest } from '../bleCw/sweepTest'
import { bleModulatedTest } from './sweepTest'

const raw = {
  rows: [{ channel: '0,39', power: '31', minDbm: '0', maxDbm: '10' }],
  settleMs: 400, toneFixedSeconds: '', unit: 'channel' as const,
}

describe('BLE Modulated sweep', () => {
  it('wires as BLE CW with the packets added', () => {
    const s = bleModulatedTest.resolve({ ...raw, dataLength: '5', payloadPattern: '1', phyType: '2' })
    const step = wireStep(bleModulatedTest, s)
    const cw = wireStep(bleCwTest, bleCwTest.resolve(raw))
    expect(step.test).toBe('ble-modulated')
    expect(step.setup).toBe('ble')
    expect(step.points).toEqual(cw.points)
    expect(step.tone_s).toBe(cw.tone_s)
    expect(step.ble_packets).toEqual({ data_length: 5, payload_pattern: 1, phy_type: 2 })
  })

  it('defaults the packets to the first supplied frame', () => {
    expect(bleModulatedTest.resolve(raw).packets).toEqual({ dataLength: '1', payloadPattern: '1', phyType: '2' })
  })

  it('refuses packets out of range', () => {
    expect(bleModulatedTest.problem(bleModulatedTest.resolve({ ...raw, dataLength: '38' }))).toMatch(/data length/)
    expect(bleModulatedTest.problem(bleModulatedTest.resolve({ ...raw, phyType: '256' }))).toMatch(/PHY/)
    expect(bleModulatedTest.problem(bleModulatedTest.resolve(raw))).toBeNull()
  })

  it('reports under its own name', () => {
    const r = bleModulatedTest.report(bleModulatedTest.resolve(raw), [])
    expect(r.test).toBe('ble-modulated-automation')
    expect(r.settings).toContainEqual(['Duration', 'auto'])
    expect(r.settings).toContainEqual(['PHY type', '2'])
  })
})
