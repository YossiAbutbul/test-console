/**
 * Module-level snapshot for the LoRa Occupied Bandwidth page, as the other
 * sweep pages keep theirs (modulatedPageStore): what the operator typed
 * survives navigating away and back.
 */

/** One line of the sweep table: a LoRa signal and where it is keyed. */
export interface ObwSweepRow {
  /** Range spec in MHz — "915", "902.3,915,927.5". */
  freq: string
  /** Range spec in dBm. */
  power: string
  /** 0 = 125 kHz, 1 = 250 kHz, 2 = 500 kHz (the modulated command's code). */
  bandwidth: number
  /** Spreading factor, 6..12. */
  datarate: number
}

/** Which standard the points are judged by; `none` reports only. */
export type ObwLimitProfile = 'none' | 'fcc' | 'etsi' | 'custom'

/** The limits as typed. Strings, so a field can be blank (not judged). */
export interface ObwLimitSettings {
  profile: ObwLimitProfile
  /** FCC 15.247(a)(1): the hopping channel's 20 dB bandwidth at most, kHz. */
  fccHopMaxKhz: string
  /** FCC 15.247(a)(2): a digitally modulated signal's 6 dB bandwidth at least, kHz. */
  fccDtsMinKhz: string
  /** ETSI EN 300 220-1 5.6.2: the declared operating channel width, kHz,
   *  centred on the point; the 99 % edges must lie inside it. Blank takes
   *  the LoRa bandwidth. */
  etsiOcwKhz: string
  /** ETSI EN 300 220: the sub-band edges, MHz; blank picks the sub-band
   *  from the point's frequency. */
  etsiLoMhz: string
  etsiHiMhz: string
  customPercent: string
  customObwMinKhz: string
  customObwMaxKhz: string
  customXdb: string
  customXdbMinKhz: string
  customXdbMaxKhz: string
}

/** The analyzer's settings for one LoRa bandwidth, kHz, as typed. */
export interface ObwBwCapture {
  spanKhz: string
  rbwKhz: string
  vbwKhz: string
}

export interface ObwCaptureSettings {
  /** Indexed by the bandwidth code. The FCC / ANSI C63.10 method's, also
   *  used by Custom and None. */
  byBw: ObwBwCapture[]
  /** The same for the ETSI EN 300 220-1 method (Table 12), which asks for a
   *  narrower RBW at 250 kHz; kept apart so switching profile does not undo
   *  the operator's edits to either. */
  etsiByBw: ObwBwCapture[]
  /** Max hold time per point, seconds. */
  holdS: string
}

/** What every radio's OBW point holds beside its signal, with the field names
 *  the backend writes (backend/sequence/steps.py _ObwSteps.blank_row). */
export interface ObwMeasured {
  freq_mhz: number
  span_hz: number
  rbw_set_hz: number
  vbw_hz: number
  percent: number
  x_db: number
  obw_min_hz: number | null
  obw_max_hz: number | null
  xdb_min_hz: number | null
  xdb_max_hz: number | null
  edge_lo_mhz: number | null
  edge_hi_mhz: number | null
  limit_label: string
  obw_hz: number | null
  obw_low_hz: number | null
  obw_high_hz: number | null
  center_offset_hz: number | null
  xdb_hz: number | null
  xdb_low_hz: number | null
  xdb_high_hz: number | null
  peak_dbm: number | null
  peak_hz: number | null
  channel_power_dbm: number | null
  noise_floor_dbm: number | null
  /** The RBW the analyzer reported using. */
  rbw_hz: number | null
  /** The max-held trace the bandwidth was worked out from. Not in the CSV:
   *  an imported row has none, and the chart says so. */
  trace_dbm: number[] | null
  trace_start_hz: number | null
  trace_stop_hz: number | null
  note: string
  verdict: 'pass' | 'fail' | null
  ok: boolean
  status: number | null
  error: string | null
}

/** A measured LoRa point. */
export interface ObwResultRow extends ObwMeasured {
  set_power_dbm: number
  bandwidth: number
  datarate: number
}

export interface ObwPageSnapshot {
  rows?: Array<Partial<ObwSweepRow>>
  settleMs?: number
  limits?: Partial<ObwLimitSettings>
  capture?: Partial<ObwCaptureSettings>
  results?: ObwResultRow[]
}

import { makePageStore } from './makePageStore'
import { STORAGE_KEYS } from './keys'

const store = makePageStore<ObwPageSnapshot>(STORAGE_KEYS.obwPage, {}, { bulk: ['results'] })

export const obwPageSnapshot = store.snapshot
export const persistObwPage = store.persist
export const flushObwPage = store.flush
