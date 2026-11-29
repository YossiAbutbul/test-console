// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { device } from '../api/device'
import { command, installFakeBackend } from '../testing/fakeBackend'
import { txState } from './txState'
import { emergencyStop, ESTOP_EVENT } from './emergencyStop'

afterEach(() => { txState.clear(); vi.unstubAllGlobals() })

const cw = { freq_hz: 902_300_000, power_dbm: 14, pa_mode: 2 }

describe('on-air belief', () => {
  it('is set by an answered transmit and cleared by an answered stop', async () => {
    installFakeBackend({ 'POST /device/lora-power': () => command() })
    await device.loraPower(cw)
    expect(txState.get()).toMatchObject({ what: 'LoRa CW', detail: '902.3 MHz · 14 dBm' })
    await device.stop()
    expect(txState.get()).toBeNull()
  })

  it('is not set when the DUT refuses the command', async () => {
    installFakeBackend({ 'POST /device/lora-power': () => command(false, 3) })
    await device.loraPower(cw)
    expect(txState.get()).toBeNull()
  })

  it('stays set when the stop is refused', async () => {
    installFakeBackend({
      'POST /device/lora-power': () => command(),
      'POST /device/stop': () => command(false, 3),
    })
    await device.loraPower(cw)
    await device.stop()
    expect(txState.get()).not.toBeNull()
  })

  it('is marked unsure when the command gets no answer', async () => {
    installFakeBackend({})  // no route: the request fails
    await expect(device.loraPower(cw)).rejects.toThrow()
    expect(txState.get()?.unsure).toBe(true)
  })

  it('treats an LTE abort as a stop, and times an LTE test', async () => {
    installFakeBackend({ 'POST /device/lte/cw': () => command() })
    await device.lteCw({ earfcn: 18900, time_ms: 200_000, tx_power_dbm: 23 })
    const b = txState.get()
    expect(b?.lte).toBe(true)
    expect(b?.untilMs).toBeGreaterThan(Date.now())
    await device.lteCw({ earfcn: 18900, time_ms: 0, tx_power_dbm: 23, start: false })
    expect(txState.get()).toBeNull()
  })
})

describe('emergency stop', () => {
  it('fires every stop at once, and one failing does not hold back the rest', async () => {
    const fake = installFakeBackend({ 'POST /motor/stop': () => ({ connected: true, moving: false, position: 0 }) })
    const heard = vi.fn()
    window.addEventListener(ESTOP_EVENT, heard)
    const { failed } = await emergencyStop()
    window.removeEventListener(ESTOP_EVENT, heard)

    const posted = fake.calls.filter((c) => c.method === 'POST').map((c) => c.path)
    expect(posted[0]).toBe('/motor/stop')
    expect(posted).toEqual(expect.arrayContaining([
      '/sequence/cancel', '/test/load-pull/cancel', '/test/frequency-accuracy/cancel',
      '/test/cancel', '/device/stop',
    ]))
    expect(posted).not.toContain('/device/lte/modem-off')
    expect(heard).toHaveBeenCalledOnce()
    // The fake has no route for the cancels, so they fail; the motor stop did not.
    expect(failed.map((f) => f.what)).not.toContain('motor stop')
  })

  it('powers the LTE modem down when an LTE test is on air', async () => {
    const fake = installFakeBackend({ 'POST /device/lte/cw': () => command() })
    await device.lteCw({ earfcn: 18900, time_ms: 200_000, tx_power_dbm: 23 })
    await emergencyStop()
    expect(fake.to('POST', '/device/lte/modem-off')).toHaveLength(1)
  })
})
