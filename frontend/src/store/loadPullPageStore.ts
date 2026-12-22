/**
 * Module-level snapshot for the Load Pull Test page.
 * Mirrors `powerPageStore.ts` — see it for the full pattern rationale.
 */

import type { RowSpectrum } from '../types/models'
import type { PowerSourceState } from '../lib/powerSource'
import type { FreqRange } from '../tests/loadPull/tromboneRanges'
import { makePageStore } from './makePageStore'
import { STORAGE_KEYS } from './keys'

export interface LoadPullResultRow {
  spectrum?: RowSpectrum | null
  pos_pulses: number
  pos_mm: number
  /**
   * The (frequency, power) this point was taken at.
   *
   * A run now sweeps several of each at every trombone position, so a row is
   * only identified by all three together. Optional because rows saved before
   * the sweep existed - and rows imported from a CSV written then - carry the
   * run's single frequency in the file header instead of on the row.
   */
  freq_mhz?: number
  /** LTE only: the channel that was sent. `freq_mhz` is its uplink frequency. */
  earfcn?: number
  power_dbm_setting?: number
  /**
   * Attenuator setting the point was taken at, in dB.
   *
   * The attenuator on the trombone's second output is set by hand, so this is
   * what the operator was *asked* to dial in — the app cannot read it back.
   * Absent when the run did not sweep attenuation.
   */
  att_db?: number
  power_dbm: number | null
  /**
   * The uncorrected sensor reading.
   *
   * Kept alongside the corrected figure because the correction moves the
   * number by tens of dB without moving where the sensor actually sat, and it
   * is that position in the meter's range which decides how far to trust the
   * point — see `powerConfidence`. Absent on rows recorded or imported before
   * it existed, where the colouring falls back to undoing the path loss.
   */
  power_dbm_raw?: number | null
  current_a: number | null
  r_ohm: number | null
  x_ohm: number | null
  s11_db: number | null
  error: string | null
}

export interface LoadPullPageSnapshot {
  freqMhz?: number
  powerDbm?: number
  /** Sweep specs — "915", "900-930", "900-930:5", "902.3,915,927.5". */
  freqSpec?: string
  powerSpec?: string
  attEnabled?: boolean
  /** Attenuator settings, as a spec ("0-20:2", "0-5, 8, 9, 20"). */
  attSpec?: string
  /** Superseded by `attSpec`: first and last setting and the step between,
   *  read only to build a spec for a page saved before it. */
  attStartDb?: number
  attStopDb?: number
  attStepDb?: number
  /** Superseded by `attStopDb` (the sweep always started at 0), and that by
   *  `attSpec`; read so a saved ceiling carries over. */
  attMaxDb?: number
  paMode?: number
  settleMs?: number
  /** What reads power in the run, and the analyzer's settings. */
  powerSource?: Partial<PowerSourceState>
  deltaXmm?: number
  jogSpeed?: number
  zeroPulses?: number | null
  endPulses?: number | null
  /**
   * Trombone Start/Stop captured per frequency (see tests/loadPull/
   * tromboneRanges.ts). Per page, as Zero/End are: the two radios sweep
   * different frequencies. Kept for frequencies no longer in the spec, as the
   * path loss table keeps its rows, so editing the spec loses no capture.
   */
  freqRanges?: FreqRange[]
  results?: LoadPullResultRow[]
  /**
   * The plan `results` were measured against (see `planKey` on the page) and
   * when that run started. Continue compares the key with the current plan,
   * so a run is only ever resumed into the points it was going to take.
   */
  runKey?: string | null
  runStartedAt?: number | null
  // `pathAck` is deliberately absent. Confirming the RF path asserts how the
  // bench is cabled right now — the one precondition the app cannot check for
  // itself — so it is held in component state and starts false every session.
  // Persisted, a tick from a previous sitting would vouch for a rig that has
  // since been unplugged.
}

const store = makePageStore<LoadPullPageSnapshot>(STORAGE_KEYS.loadPullPage, {}, { bulk: ['results'] })

export const loadPullPageSnapshot = store.snapshot
export const persistLoadPullPage = store.persist
export const flushLoadPullPage = store.flush

/**
 * The LTE Load Pull page's snapshot. Same shape; `freqSpec` holds channels in
 * whichever unit the LTE pages read (EARFCN or MHz), and `paMode` is unused.
 */
export const lteLoadPullPageStore = makePageStore<LoadPullPageSnapshot>(
  STORAGE_KEYS.lteLoadPullPage, {}, { bulk: ['results'] },
)
