/**
 * LoRa Occupied Bandwidth as a sweep test: settings → plan → what a run
 * sends (backend/sequence/steps.py `LoraObw`). The page's panel runs it from
 * here, and so can a Full Run step (engine/sweepTest.ts).
 *
 * Analyzer only: a power sensor cannot see a spectrum, so there is no power
 * source to pick.
 */
import type { InstrumentId } from '../../context/InstrumentsContext'
import { parseRangeSpec } from '../../lib/numericList'
import { DEFAULT_SETTLE_MS, clampSettleMs } from '../../lib/settle'
import { parseLimit } from '../../lib/verdict'
import {
  obwPageSnapshot, type ObwBwCapture, type ObwCaptureSettings, type ObwLimitSettings, type ObwPageSnapshot,
  type ObwResultRow, type ObwSweepRow,
} from '../../store/obwPageStore'
import { SF_DEFAULT, SF_MAX, SF_MIN } from '../modulated/signal'
import { valuesText, type SweepTest } from '../engine/sweepTest'
import { CSV_HEADER, toCsvBody } from './csv'
import { obwSpectra } from './spectra'
import {
  BW_KHZ, DEFAULT_LIMITS, PROFILE_LABEL, etsiOcwHz, limitsProblem, pointProblem, resolveLimits, type PointLimits,
} from './limits'

export type ObwRaw = Omit<ObwPageSnapshot, 'results'>

export interface ObwSettings {
  rows: ObwSweepRow[]
  settleMs: number
  limits: ObwLimitSettings
  capture: ObwCaptureSettings
}

export const DEFAULT_POWER = '14'

export const DEFAULT_ROW: ObwSweepRow = { freq: '', power: DEFAULT_POWER, bandwidth: 0, datarate: SF_DEFAULT }

/** US 915: the three 125 kHz channels the Modulated page opens with, at the
 *  fastest and slowest SF, and a 500 kHz uplink channel. */
export const DEFAULT_ROWS: ObwSweepRow[] = [
  { ...DEFAULT_ROW, freq: '902.3, 915, 927.5', datarate: 7 },
  { ...DEFAULT_ROW, freq: '902.3, 915, 927.5', datarate: 12 },
  { ...DEFAULT_ROW, freq: '903', bandwidth: 2, datarate: 8 },
]

/**
 * Per LoRa bandwidth: span 2-4× the bandwidth, RBW 1-5 % of it and VBW 3× the
 * RBW (ANSI C63.10 6.9); the ETSI set is `methodOf`'s. RBWs are from the 1-3-10 steps the FSC3
 * has; the FSV has these too.
 *
 * 125 kHz and the 10 s hold are the operator's own OBW script on this rig
 * (RF_Test_Automation SpectrumTestApp/main_test.py: span 500 kHz, RBW 3 kHz,
 * VBW 10 kHz, max hold 10 s). A short hold was a guess; that one is proven.
 */
export const DEFAULT_CAPTURE: ObwCaptureSettings = {
  byBw: [
    { spanKhz: '500', rbwKhz: '3', vbwKhz: '10' },
    { spanKhz: '750', rbwKhz: '10', vbwKhz: '30' },
    { spanKhz: '1500', rbwKhz: '10', vbwKhz: '30' },
  ],
  etsiByBw: [
    { spanKhz: '500', rbwKhz: '3', vbwKhz: '10' },
    { spanKhz: '750', rbwKhz: '3', vbwKhz: '10' },
    { spanKhz: '1500', rbwKhz: '10', vbwKhz: '30' },
  ],
  holdS: '10',
}

/**
 * How a profile's points are captured. ETSI EN 300 220-1 V3.1.1 Table 12:
 * RMS detector, max hold, RBW 1-3 % of the OCW (not below 100 Hz), VBW the
 * nearest setting to 3× RBW, span at least 2× the OCW -- so its own RBWs:
 * 10 kHz is 4 % of a 250 kHz channel, 3 kHz is 1.2 %. Everything else is
 * measured the FCC way (ANSI C63.10 6.9): peak detector, max hold.
 */
export interface ObwMethod {
  detector: 'POS' | 'RMS'
  byBw: ObwBwCapture[]
  label: string
}

export function methodOf(s: Pick<ObwSettings, 'limits' | 'capture'>): ObwMethod {
  return s.limits.profile === 'etsi'
    ? { detector: 'RMS', byBw: s.capture.etsiByBw, label: 'RMS · max hold' }
    : { detector: 'POS', byBw: s.capture.byBw, label: 'Peak · max hold' }
}

/** Why one bandwidth's capture breaks EN 300 220-1 Table 12, or null. */
export function etsiCaptureProblem(c: ObwBwCapture, ocwHz: number): string | null {
  const hz = captureHz(c)
  if (!hz) return null
  const lo = Math.max(0.01 * ocwHz, 100), hi = 0.03 * ocwHz
  // A hair of slack: 3 kHz on a 100 kHz channel is exactly 3 %.
  if (hz.rbw < lo * 0.999 || hz.rbw > hi * 1.001) {
    return `RBW must be 1 to 3 % of the ${ocwHz / 1000} kHz channel (${lo / 1000} to ${+(hi / 1000).toFixed(3)} kHz)`
  }
  if (hz.span < 2 * ocwHz * 0.999) return `span must be at least ${(2 * ocwHz) / 1000} kHz (2× the channel)`
  return null
}

export const HOLD_MIN_S = 0.2
export const HOLD_MAX_S = 60
/** The analyzer's setup, the trace read and the DUT commands, per point. */
const POINT_OVERHEAD_MS = 1500

export function normaliseRow(r: Partial<ObwSweepRow>): ObwSweepRow {
  return {
    freq: r.freq ?? '',
    power: r.power ?? DEFAULT_POWER,
    bandwidth: r.bandwidth ?? 0,
    datarate: r.datarate ?? SF_DEFAULT,
  }
}

export const sfValid = (r: ObwSweepRow): boolean =>
  Number.isInteger(r.datarate) && r.datarate >= SF_MIN && r.datarate <= SF_MAX

export const rowInvalid = (r: ObwSweepRow): boolean => r.freq.trim() !== '' && !sfValid(r)

/** One bandwidth's capture in Hz, or null when a field is not a positive number. */
export function captureHz(c: ObwBwCapture): { span: number; rbw: number; vbw: number } | null {
  const [span, rbw, vbw] = [c.spanKhz, c.rbwKhz, c.vbwKhz].map(parseLimit)
  if (span == null || rbw == null || vbw == null || span <= 0 || rbw <= 0 || vbw <= 0) return null
  return { span: span * 1000, rbw: rbw * 1000, vbw: vbw * 1000 }
}

export function holdOf(c: ObwCaptureSettings): number | null {
  const h = parseLimit(c.holdS)
  return h == null || h < HOLD_MIN_S || h > HOLD_MAX_S ? null : h
}

export interface PlanPoint extends PointLimits {
  freq: number
  pow: number
  bandwidth: number
  datarate: number
  span_hz: number
  rbw_hz: number
  vbw_hz: number
}

export function rowPoints(r: ObwSweepRow, s: Pick<ObwSettings, 'limits' | 'capture'>): PlanPoint[] {
  const freqs = parseRangeSpec(r.freq).filter((f) => f > 0)
  const byBw = methodOf(s).byBw
  const cap = captureHz(byBw[r.bandwidth] ?? DEFAULT_CAPTURE.byBw[0])
  if (freqs.length === 0 || !sfValid(r) || !cap) return []
  const powers = parseRangeSpec(r.power, Number(DEFAULT_POWER))
  const out: PlanPoint[] = []
  for (const f of freqs) {
    const limits = resolveLimits(s.limits, f, r.bandwidth)
    for (const p of powers) {
      out.push({
        ...limits, freq: f, pow: p, bandwidth: r.bandwidth, datarate: r.datarate,
        span_hz: cap.span, rbw_hz: cap.rbw, vbw_hz: cap.vbw,
      })
    }
  }
  return out
}

export const blankRow = (p: PlanPoint): ObwResultRow => ({
  freq_mhz: p.freq, set_power_dbm: p.pow, bandwidth: p.bandwidth, datarate: p.datarate,
  span_hz: p.span_hz, rbw_set_hz: p.rbw_hz, vbw_hz: p.vbw_hz, percent: p.percent, x_db: p.x_db,
  obw_min_hz: p.obw_min_hz, obw_max_hz: p.obw_max_hz, xdb_min_hz: p.xdb_min_hz, xdb_max_hz: p.xdb_max_hz,
  edge_lo_mhz: p.edge_lo_mhz, edge_hi_mhz: p.edge_hi_mhz, limit_label: p.limit_label,
  obw_hz: null, obw_low_hz: null, obw_high_hz: null, center_offset_hz: null,
  xdb_hz: null, xdb_low_hz: null, xdb_high_hz: null,
  peak_dbm: null, peak_hz: null, channel_power_dbm: null, noise_floor_dbm: null, rbw_hz: null,
  trace_dbm: null, trace_start_hz: null, trace_stop_hz: null,
  note: '', verdict: null, ok: false, status: null, error: null,
})

const INSTRUMENTS: InstrumentId[] = ['spectrum']

export function resolveObw(raw: ObwRaw): ObwSettings {
  const cap = raw.capture ?? {}
  return {
    rows: raw.rows?.length ? raw.rows.map(normaliseRow) : DEFAULT_ROWS.map((r) => ({ ...r })),
    settleMs: clampSettleMs(raw.settleMs ?? DEFAULT_SETTLE_MS),
    limits: { ...DEFAULT_LIMITS, ...raw.limits },
    capture: {
      byBw: DEFAULT_CAPTURE.byBw.map((d, i) => ({ ...d, ...cap.byBw?.[i] })),
      etsiByBw: DEFAULT_CAPTURE.etsiByBw.map((d, i) => ({ ...d, ...cap.etsiByBw?.[i] })),
      holdS: cap.holdS ?? DEFAULT_CAPTURE.holdS,
    },
  }
}

export const obwTest: SweepTest<ObwRaw, ObwSettings, PlanPoint, ObwResultRow> = {
  id: 'lora-obw',
  label: 'LoRa Occupied BW',
  protocol: 'LoRa',
  setup: 'main',
  fromPage: () => structuredClone({
    rows: obwPageSnapshot.rows, settleMs: obwPageSnapshot.settleMs,
    limits: obwPageSnapshot.limits, capture: obwPageSnapshot.capture,
  }),
  resolve: resolveObw,
  plan: (s) => s.rows.flatMap((r) => rowPoints(r, s)),
  problem: (s) => {
    if (s.rows.some(rowInvalid)) return `a row has an SF outside ${SF_MIN} to ${SF_MAX}`
    const used = new Set(s.rows.filter((r) => r.freq.trim() !== '').map((r) => r.bandwidth))
    const method = methodOf(s)
    for (const bw of used) {
      if (!captureHz(method.byBw[bw])) return `the ${BW_KHZ[bw]} kHz span, RBW and VBW must be positive numbers`
    }
    if (holdOf(s.capture) == null) return `the hold time must be ${HOLD_MIN_S} to ${HOLD_MAX_S} s`
    const lim = limitsProblem(s.limits)
    if (lim) return lim
    if (s.limits.profile === 'etsi') {
      for (const bw of used) {
        const p = etsiCaptureProblem(method.byBw[bw], etsiOcwHz(s.limits, bw))
        if (p) return `EN 300 220 at ${BW_KHZ[bw]} kHz: ${p}`
      }
    }
    for (const r of s.rows) {
      for (const f of parseRangeSpec(r.freq).filter((x) => x > 0)) {
        const p = pointProblem(s.limits, f)
        if (p) return p
      }
    }
    return null
  },
  estimateMs: (s, plan) => plan.length * (s.settleMs + (holdOf(s.capture) ?? 0) * 1000 + POINT_OVERHEAD_MS),
  instruments: () => INSTRUMENTS,
  // As the backend's own step timeout (LORA_OVERHEAD_S + _OBW_ANALYZER_S).
  stepTimeoutMs: (s) => s.settleMs + (holdOf(s.capture) ?? HOLD_MAX_S) * 1000 + 70_000,
  freqMhz: (p) => p.freq,
  blankRow,
  wire: (s, plan) => ({
    points: plan.map((p) => ({
      freq_mhz: p.freq, power_dbm: p.pow, bandwidth: p.bandwidth, datarate: p.datarate,
      span_hz: p.span_hz, rbw_hz: p.rbw_hz, vbw_hz: p.vbw_hz, percent: p.percent, x_db: p.x_db,
      obw_min_hz: p.obw_min_hz, obw_max_hz: p.obw_max_hz, xdb_min_hz: p.xdb_min_hz, xdb_max_hz: p.xdb_max_hz,
      edge_lo_mhz: p.edge_lo_mhz, edge_hi_mhz: p.edge_hi_mhz, limit_label: p.limit_label,
    })),
    settle_ms: s.settleMs,
    // Not read: the step reads the analyzer's trace itself.
    power: { source: 'spectrum' },
    obw: { hold_s: holdOf(s.capture) ?? Number(DEFAULT_CAPTURE.holdS), detector: methodOf(s).detector },
  }),
  report: (s, rows) => ({
    test: 'lora-occupied-bandwidth', title: 'LoRa occupied bandwidth',
    settings: [
      ['Settle', `${s.settleMs} ms`],
      ['Limits', PROFILE_LABEL[s.limits.profile]],
      ['Capture', `${methodOf(s).label}, ${holdOf(s.capture) ?? DEFAULT_CAPTURE.holdS} s`],
    ],
    columns: [...CSV_HEADER], rows: toCsvBody(rows),
    spectra: obwSpectra(
      rows,
      (r) => `${r.set_power_dbm} dBm · ${BW_KHZ[r.bandwidth] ?? r.bandwidth} kHz · SF${r.datarate}`,
      `${methodOf(s).label} ${holdOf(s.capture) ?? DEFAULT_CAPTURE.holdS} s`,
    ),
  }),
  csv: (rows) => ({ header: [...CSV_HEADER], body: toCsvBody(rows) }),
  summary: (_s, plan) => {
    const f = valuesText(plan.map((p) => p.freq))
    return f && `${f} MHz`
  },
}
