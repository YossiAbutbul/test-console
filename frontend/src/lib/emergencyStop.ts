/**
 * The app-wide emergency stop: halt the motor, end every run, and take RF off.
 *
 * Load Pull had the only E-Stop, so on every other page (a Test Sequence, an
 * LTE CW left on air, a jog from the Trombone page) the way out was whatever
 * Stop that page happened to have, and Stop is disabled in some states. This
 * is reachable from every page and by keyboard (Shift+Esc).
 *
 * Every call is fired at once and caught on its own, so one that fails (no
 * motor connected, no DUT link, nothing running) cannot hold back the rest.
 * The motor goes first in the list for the same reason the Load Pull E-Stop
 * put it first: a runaway carriage is the one thing that cannot wait.
 *
 * Pages with local state to clear (Load Pull's jog and attenuator prompt)
 * listen for `ESTOP_EVENT`.
 */
import { motor } from '../api/motor'
import { device } from '../api/device'
import { sequenceApi } from '../api/sequence'
import { loadPullApi } from '../api/loadPull'
import { freqAccuracy } from '../api/freqAccuracy'
import { tests } from '../api/tests'
import { signalGeneratorApi } from '../api/signalGenerator'
import { txState } from './txState'

export const ESTOP_EVENT = 'app:emergency-stop'

export interface EStopResult {
  /** Names of the steps that answered with an error. Most are expected (the
   *  instrument is not connected), so these are logged, not raised. */
  failed: { what: string; message: string }[]
}

export async function emergencyStop(): Promise<EStopResult> {
  window.dispatchEvent(new Event(ESTOP_EVENT))
  const lte = !!txState.get()?.lte
  const steps: [string, () => Promise<unknown>][] = [
    ['motor stop', () => motor.stop()],
    ['Test Sequence cancel', () => sequenceApi.cancel()],
    ['Load Pull cancel', () => loadPullApi.cancel()],
    ['Frequency Accuracy cancel', () => freqAccuracy.cancel()],
    ['Mode Sweep cancel', () => tests.cancel()],
    ['DUT stop', () => device.stop()],
    // An LTE test is kept up by the modem, which a LoRa stop does not reach.
    // Powering it down costs a ~10 s boot next time; in an emergency that is
    // the right trade.
    ...(lte ? [['LTE modem off', () => device.lteModemOff()] as [string, () => Promise<unknown>]] : []),
    ['signal generator RF off', () => signalGeneratorApi.apply({ rf_on: false })],
  ]
  const results = await Promise.allSettled(steps.map(([, run]) => run()))
  return {
    failed: results.flatMap((r, i) => r.status === 'rejected'
      ? [{ what: steps[i][0], message: (r.reason as Error)?.message ?? String(r.reason) }]
      : []),
  }
}
