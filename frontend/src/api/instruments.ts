import type { SpectrumSweepSettings } from '../types/models'
import { http } from './client'
import { notifyDcSupplyChanged } from '../lib/dcSupplySync'

export type InstrumentKind =
  | 'power-sensor'
  | 'dc-analyzer'
  | 'spectrum'
  | 'network-analyzer'
  | 'signal-generator'

export interface DiscoverCandidate {
  resource: string
  idn: string | null
  /**
   * Secondary line when there is no IDN to show — the OS's description of a
   * serial port, say. COM3 and COM4 are indistinguishable as names alone.
   */
  detail?: string | null
}

interface DiscoverResponse {
  candidates: string[]
  details?: DiscoverCandidate[] | null
}

interface ConnectResponse {
  connected: boolean
  idn: string | null
}

export interface MeasureResponse {
  power_dbm: number | null
  current_a: number | null
  voltage_v: number | null
  power_sensor_connected: boolean
  dc_analyzer_connected: boolean
  spectrum_connected?: boolean
  /** Which instrument `power_dbm` came from. */
  power_source?: 'sensor' | 'spectrum'
  t_ms: number
  error: string | null
}

/** One row of /instruments/status. `address` and `channel` say what an open
 *  session is bound to; older backends leave them out. */
export interface InstrumentLinkStatus {
  connected: boolean
  idn: string | null
  address?: string | null
  channel?: number | null
}

export interface StatusResponse {
  power_sensor: InstrumentLinkStatus
  dc_analyzer: InstrumentLinkStatus
  spectrum: InstrumentLinkStatus
  network_analyzer: InstrumentLinkStatus
  signal_generator: InstrumentLinkStatus
}

export interface SupplyResponse {
  enabled: boolean
  voltage_v: number | null
  channel: number
}

export const instrumentsApi = {
  status: () => http<StatusResponse>('/instruments/status'),
  discover: (kind: InstrumentKind) =>
    http<DiscoverResponse>(`/instruments/discover/${kind}`),
  connect: (kind: InstrumentKind, address: string, channel?: number) =>
    http<ConnectResponse>(`/instruments/${kind}/connect`, {
      method: 'POST',
      body: JSON.stringify({ address, channel: channel ?? null }),
    }),
  disconnect: (kind: InstrumentKind) =>
    http<ConnectResponse>(`/instruments/${kind}/disconnect`, {
      method: 'POST',
    }),
  /**
   * `allowNoSignal` returns the sensor's under-range reading (around -997 dBm)
   * instead of failing, and skips the ~1.5 s of retries that a no-signal read
   * otherwise spends. For the Power Meter page, where "the sensor sees
   * nothing" is an answer; never for a sweep, which must not record it.
   *
   * `only` restricts the read to the selected instruments. Without it the
   * backend reads everything connected — so a sensor left on USB was read,
   * and failed, under a send that had "Measure power" unchecked.
   */
  measure: (
    freqHz?: number,
    opts?: {
      signal?: AbortSignal; allowNoSignal?: boolean; only?: { power: boolean; current: boolean }
      /** Read power off the spectrum analyzer at these settings, centred on
       *  `freqHz`, instead of the sensor. See lib/powerSource.ts. */
      spectrum?: SpectrumSweepSettings
      /** The level the analyzer should see -- the requested power less the
       *  path loss -- which sets its reference level. Analyzer reads only. */
      expectedDbm?: number | null
    },
  ) => {
    const q = new URLSearchParams()
    if (freqHz) q.set('freq_hz', String(Math.round(freqHz)))
    if (opts?.allowNoSignal) q.set('allow_no_signal', 'true')
    if (opts?.spectrum) {
      q.set('source', 'spectrum')
      q.set('span_hz', String(opts.spectrum.span_hz))
      q.set('rbw_hz', String(opts.spectrum.rbw_hz))
      q.set('vbw_hz', String(opts.spectrum.vbw_hz))
      q.set('detector', opts.spectrum.detector)
      if (opts.expectedDbm != null && Number.isFinite(opts.expectedDbm)) {
        q.set('expected_dbm', String(opts.expectedDbm))
      }
    }
    if (opts?.only && !opts.only.power) q.set('power', 'false')
    if (opts?.only && !opts.only.current) q.set('current', 'false')
    const qs = q.toString()
    return http<MeasureResponse>(
      `/instruments/measure${qs ? `?${qs}` : ''}`,
      { method: 'POST', signal: opts?.signal },
    )
  },
  getDcSupply: () => http<SupplyResponse>('/instruments/dc-analyzer/supply'),
  setDcSupply: (enabled: boolean, voltage_v: number, channel?: number) =>
    http<SupplyResponse>('/instruments/dc-analyzer/supply', {
      method: 'POST',
      body: JSON.stringify({ enabled, voltage_v, channel: channel ?? null }),
    }).finally(notifyDcSupplyChanged),
}
