/**
 * LoRa Mode Sweep as a sweep test: the Mode Sweep page's plan (one frequency,
 * HpMax × PaDutyCycle × Power over one or more ranges) as a Test Sequence
 * step, which the backend's sequence runner executes point by point
 * (backend/sequence/steps.py `ModeSweep`, a port of backend/sweep/runner.py).
 *
 * The page itself still runs through its own runner (`/test/run`) and its
 * workbook export; this is only the step. Its settings are the page
 * snapshot's (`PowerSweepPageSnapshot`), so a step added from the library
 * starts from what the page shows.
 *
 * Not judged: a sweep maps the PA, it has no limits, so every row is N/A.
 */
import type { InstrumentId } from '../../context/InstrumentsContext'
import { statusCell } from '../../lib/csv'
import { num } from '../../lib/format'
import {
  powerInstrument, powerSourceOf, powerSourceValid, wiredPowerOf, type PowerSourceState,
} from '../../lib/powerSource'
import { DEFAULT_SETTLE_MS, clampSettleMs } from '../../lib/settle'
import { powerSweepPageSnapshot, type PowerSweepPageSnapshot } from '../../store/powerSweepPageStore'
import { STEP_OVERHEAD_TIMEOUT_MS } from '../engine/automationLayout'
import { rowSpectra } from '../engine/spectra'
import type { JudgedRow, SweepTest } from '../engine/sweepTest'
import type { RowSpectrum } from '../../types/models'
import { describeProblem, range, type BlockDraft, type Bounds } from './blocks'

export type ModeSweepRaw = PowerSweepPageSnapshot

/**
 * The three axes' bounds, all 1-based: a 0 on any of them hangs the DUT
 * rather than being refused. As RANGES in PowerSweepPage.tsx, and
 * POWER_RANGE / PA_DC_RANGE / HP_MAX_RANGE in backend/sweep/models.py (the
 * step's own check: ModeSweepPoint in backend/sequence/models.py).
 */
export const MODE_SWEEP_RANGES: Bounds = {
  power: { min: 1, max: 22 },
  duty: { min: 1, max: 4 },
  hp: { min: 1, max: 7 },
}

export const PA_MODE_LABEL: Record<number, string> = { 0: 'Off', 1: 'On', 2: 'Auto' }

export interface ModeSweepSettings {
  freqMhz: string
  /** The ranges, in run order; one when the page's simple form is in use. */
  blocks: BlockDraft[]
  settleMs: number
  /** The run's PA mode; a range may carry its own. */
  paMode: number
  measureCurrent: boolean
  powerSrc: PowerSourceState
}

export interface PlanPoint {
  freq: number
  power: number
  duty: number
  hp: number
  paMode: number
}

/** A step's row: the sweep's own row fields (sweep/models.py ResultRow),
 *  less the hex frames, plus the verdict every step row has (always null). */
export interface ModeSweepRow extends JudgedRow {
  spectrum?: RowSpectrum | null
  freq_hz: number
  freq_mhz: number
  power_dbm_setting: number
  pa_duty_cycle: number
  hp_max: number
  pa_mode: number
  tx_power_dbm: number | null
  tx_power_dbm_raw: number | null
  current_a: number | null
  voltage_v: number | null
  ok: boolean
  status: number | null
}

/** Per point on top of the settle: the CW command and the reads. As
 *  SWEEP_STEP_OVERHEAD_MS in PowerSweepPage.tsx. */
const POINT_OVERHEAD_MS = 400

const inRange = (v: unknown, b: { min: number; max: number }): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= b.min && v <= b.max

/** The page's simple form as the one range it stands for. */
function simpleBlock(raw: ModeSweepRaw): BlockDraft {
  const R = MODE_SWEEP_RANGES
  const pick = (v: unknown, b: { min: number; max: number }, d: number) => (inRange(v, b) ? v : d)
  return {
    id: 'simple',
    powerLo: pick(raw.powerLo, R.power, R.power.min), powerHi: pick(raw.powerHi, R.power, R.power.max),
    dutyLo: pick(raw.dutyLo, R.duty, R.duty.min), dutyHi: pick(raw.dutyHi, R.duty, R.duty.max),
    hpLo: pick(raw.hpLo, R.hp, R.hp.min), hpHi: pick(raw.hpHi, R.hp, R.hp.max),
  }
}

export const freqOf = (s: Pick<ModeSweepSettings, 'freqMhz'>): number | null => {
  const f = Number(s.freqMhz)
  return s.freqMhz.trim() !== '' && Number.isFinite(f) && f > 0 ? f : null
}

/** The points in the order the sweep walks them: block by block, then
 *  HpMax, PaDutyCycle, Power (backend/sweep/runner.py `_run`). */
export function planOf(s: ModeSweepSettings): PlanPoint[] {
  const freq = freqOf(s)
  if (freq == null || describeProblem(s.blocks, MODE_SWEEP_RANGES)) return []
  const out: PlanPoint[] = []
  for (const b of s.blocks) {
    const paMode = b.paMode ?? s.paMode
    for (const hp of range(b.hpLo, b.hpHi)) {
      for (const duty of range(b.dutyLo, b.dutyHi)) {
        for (const power of range(b.powerLo, b.powerHi)) out.push({ freq, power, duty, hp, paMode })
      }
    }
  }
  return out
}

export const CSV_HEADER = [
  'Freq [MHz]', 'Set [dBm]', 'PA duty cycle', 'HP max', 'PA mode',
  'Measured [dBm]', 'Raw [dBm]', 'CC [mA]', 'Voltage [V]', 'Status', 'DUT status',
] as const

export function toCsvBody(rows: ModeSweepRow[]): Array<Array<string | number>> {
  return rows.map((r) => [
    num(r.freq_mhz, 4), r.power_dbm_setting, r.pa_duty_cycle, r.hp_max, PA_MODE_LABEL[r.pa_mode] ?? r.pa_mode,
    num(r.tx_power_dbm, 2), num(r.tx_power_dbm_raw, 2),
    num(r.current_a == null ? null : r.current_a * 1000, 1), num(r.voltage_v, 3),
    statusCell(r), r.status ?? '',
  ])
}

export const blankRow = (p: PlanPoint): ModeSweepRow => ({
  freq_hz: Math.round(p.freq * 1_000_000), freq_mhz: p.freq,
  power_dbm_setting: p.power, pa_duty_cycle: p.duty, hp_max: p.hp, pa_mode: p.paMode,
  tx_power_dbm: null, tx_power_dbm_raw: null, current_a: null, voltage_v: null,
  verdict: null, ok: false, status: null, error: null,
})

export const modeSweepTest: SweepTest<ModeSweepRaw, ModeSweepSettings, PlanPoint, ModeSweepRow> = {
  id: 'power-sweep',
  label: 'LoRa Mode Sweep',
  protocol: 'LoRa',
  setup: 'main',
  fromPage: () => structuredClone({ ...powerSweepPageSnapshot }),
  resolve: (raw) => ({
    freqMhz: raw.freqMhz ?? '902.3',
    // The page's advanced list supersedes its simple form when it has rows;
    // the two are alternatives, not layers (PowerSweepPage advBlocks).
    blocks: raw.advBlocks?.length ? raw.advBlocks.map((b) => ({ ...b })) : [simpleBlock(raw)],
    // Clamped on read, as every page: below the floor a low-power point reads
    // the previous high-power one's energy.
    settleMs: clampSettleMs(raw.settleMs ?? DEFAULT_SETTLE_MS),
    paMode: raw.paMode === 1 || raw.paMode === 2 ? raw.paMode : 0,
    measureCurrent: raw.measureCurrent ?? true,
    powerSrc: powerSourceOf({
      ...(raw.powerSource ? { source: raw.powerSource } : {}),
      ...(raw.specSpanKhz != null ? { spanKhz: raw.specSpanKhz } : {}),
      ...(raw.specRbwKhz != null ? { rbwKhz: raw.specRbwKhz } : {}),
      ...(raw.specVbwKhz != null ? { vbwKhz: raw.specVbwKhz } : {}),
      ...(raw.specDetector != null ? { detector: raw.specDetector } : {}),
    }),
  }),
  // This page keeps its source as its own saved fields (PowerSweepPage).
  writePowerSource: (raw, p) => {
    raw.powerSource = p.source
    raw.specSpanKhz = p.spanKhz
    raw.specRbwKhz = p.rbwKhz
    raw.specVbwKhz = p.vbwKhz
    raw.specDetector = p.detector
  },
  plan: planOf,
  problem: (s) => {
    if (freqOf(s) == null) return 'the frequency must be a positive number of MHz'
    const p = describeProblem(s.blocks, MODE_SWEEP_RANGES)
    if (p) return p.replace(/\.$/, '').replace(/^./, (c) => c.toLowerCase())
    if (!powerSourceValid(s.powerSrc)) return 'spectrum analyzer settings must be positive numbers'
    return null
  },
  estimateMs: (s, plan) => plan.length * (s.settleMs + POINT_OVERHEAD_MS),
  instruments: (s): InstrumentId[] => [
    powerInstrument(s.powerSrc), ...(s.measureCurrent ? ['dc-analyzer' as const] : []),
  ],
  stepTimeoutMs: (s) => s.settleMs + STEP_OVERHEAD_TIMEOUT_MS,
  freqMhz: (p) => p.freq,
  blankRow,
  wire: (s, plan) => ({
    points: plan.map((p) => ({
      freq_mhz: p.freq, power_dbm: p.power, pa_duty_cycle: p.duty, hp_max: p.hp, pa_mode: p.paMode,
    })),
    settle_ms: s.settleMs,
    power: wiredPowerOf(s.powerSrc),
    mode_sweep: { measure_current: s.measureCurrent },
  }),
  report: (s, rows) => ({
    test: 'power-sweep', title: 'LoRa Mode Sweep',
    settings: [
      ['Frequency', `${s.freqMhz} MHz`], ['Settle', `${s.settleMs} ms`],
      ['PA mode', PA_MODE_LABEL[s.paMode] ?? String(s.paMode)],
    ],
    columns: [...CSV_HEADER], rows: toCsvBody(rows),
    spectra: rowSpectra(rows, (r) => ({
      freqMhz: r.freq_mhz, measured: r.tx_power_dbm,
      signal: `${r.power_dbm_setting} dBm · duty ${r.pa_duty_cycle} · HP ${r.hp_max} · PA ${PA_MODE_LABEL[r.pa_mode] ?? r.pa_mode}`,
    })),
  }),
  csv: (rows) => ({ header: [...CSV_HEADER], body: toCsvBody(rows) }),
  summary: (s, plan) => {
    const f = freqOf(s)
    return f == null ? '' : `${f} MHz · ${plan.length} combination${plan.length === 1 ? '' : 's'}`
  },
}
