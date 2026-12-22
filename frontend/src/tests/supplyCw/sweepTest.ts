/**
 * LoRa Voltage Sweep: the LoRa CW sweep as it is, repeated at each DC supply
 * voltage -- the nominal and the nominal ± a percentage (3.24, 3.6, 3.96 V
 * for 3.6 V ± 10 %) -- reading power and current at each. The backend moves
 * the supply between voltages and puts it back at the end
 * (backend/sequence/steps.py `SupplyCw`).
 *
 * The points are the CW page's, voltage by voltage, so the supply moves once
 * per voltage rather than once per point.
 */
import type { InstrumentId } from '../../context/InstrumentsContext'
import {
  powerInstrument, wiredPowerOf, powerSourceOf, powerSourceValid, type PowerSourceState,
} from '../../lib/powerSource'
import { DEFAULT_SETTLE_MS, clampSettleMs } from '../../lib/settle'
import { num } from '../../lib/format'
import { columnReader, csvDataLines, LEGACY_CSV_HEADERS, numOrNull, splitCsvRow } from '../../lib/csv'
import { DUT_SUPPLY_DEFAULT_MAX_V } from '../../store/dcSupplyLimit'
import { STORAGE_KEYS } from '../../store/keys'
import { storage } from '../../store/persistent'
import type { AutomationSweepRow } from '../../store/powerPageStore'
import {
  supplyCwPageSnapshot, type SupplyCwPageSnapshot, type SupplyCwResultRow, type SupplyCwSupply,
} from '../../store/supplyCwPageStore'
import { STEP_OVERHEAD_TIMEOUT_MS } from '../engine/automationLayout'
import { rowSpectra } from '../engine/spectra'
import { valuesText, type SweepTest } from '../engine/sweepTest'
import { CSV_HEADER, parsePowerCsv, toCsvBody } from '../power/csv'
import {
  cwSignal,
  DEFAULT_ROWS, blankRow as cwBlankRow, marginValid, normaliseRow, rowPoints, type PlanPoint as CwPoint,
} from '../power/sweepTest'

export type SupplyCwRaw = Omit<NonNullable<SupplyCwPageSnapshot['automation']>, 'results'>

export interface SupplyCwSettings {
  rows: AutomationSweepRow[]
  settleMs: number
  powerSrc: PowerSourceState
  /** As typed: checked in `problem`, so a half-typed value blocks the run
   *  rather than quietly planning nothing. */
  nominalV: string
  percent: string
  supplySettleMs: number
  /** The sidebar's DC supply limit (Settings) the plan is held to. */
  maxV: number
}

export interface SupplyPoint extends CwPoint {
  supplyV: number
}

export const DEFAULT_NOMINAL_V = '3.6'
export const DEFAULT_PERCENT = '10'
export const DEFAULT_SUPPLY_SETTLE_MS = 500
/** A swing past this is not a supply tolerance test any more. */
export const MAX_PERCENT = 50

/** The voltages a run steps through, low to high: nominal ± the percentage,
 *  and the nominal itself. Empty when either value is unusable. */
export function voltagesOf(nominalV: string, percent: string): number[] {
  const n = Number(nominalV)
  const p = Number(percent)
  if (nominalV.trim() === '' || !Number.isFinite(n) || n <= 0) return []
  if (percent.trim() === '' || !Number.isFinite(p) || p < 0 || p > MAX_PERCENT) return []
  const r = (v: number) => Math.round(v * 100) / 100
  return [...new Set([r(n * (1 - p / 100)), r(n), r(n * (1 + p / 100))])].sort((a, b) => a - b)
}

export const fmtVolts = (vs: number[]) => vs.map((v) => `${v}`).join(', ')

export type SupplyValues = Required<SupplyCwSupply>

/** The supply's settings as stored, with the defaults filled in. */
export function supplyOf(s: SupplyCwSupply | undefined): SupplyValues {
  return {
    nominalV: s?.nominalV ?? DEFAULT_NOMINAL_V,
    percent: s?.percent ?? DEFAULT_PERCENT,
    supplySettleMs: s?.supplySettleMs ?? DEFAULT_SUPPLY_SETTLE_MS,
  }
}

export const blankRow = (p: SupplyPoint): SupplyCwResultRow => ({ supply_v: p.supplyV, ...cwBlankRow(p) })

export const CSV_HEADER_SUPPLY = ['Supply [V]', ...CSV_HEADER] as const

export function toSupplyCsvBody(rows: SupplyCwResultRow[]): Array<Array<string | number | boolean>> {
  const body = toCsvBody(rows)
  return rows.map((r, i) => [num(r.supply_v, 2), ...body[i]])
}

/** Read back an export of this page: the CW columns as the CW page reads
 *  them, and the supply voltage each row was measured at. */
export function parseSupplyCsv(text: string): SupplyCwResultRow[] {
  const lines = csvDataLines(text)
  if (lines.length === 0) throw new Error('The file is empty')
  const header = splitCsvRow(lines[0]).map((h) => h.trim())
  const col = columnReader(header, LEGACY_CSV_HEADERS)
  if (!col.has('Supply [V]')) {
    throw new Error(`Not a Voltage Sweep export: missing Supply [V]. Found: ${header.join(', ')}`)
  }
  // The same rows parsePowerCsv keeps: those with a frequency.
  const supplies = lines.slice(1)
    .map((l) => splitCsvRow(l))
    .filter((c) => numOrNull(col.get(c, 'Freq [MHz]')) != null)
    .map((c) => numOrNull(col.get(c, 'Supply [V]')))
  return parsePowerCsv(text).map((r, i) => ({ ...r, supply_v: supplies[i] ?? 0 }))
}

const REQUIRED_INSTRUMENTS: InstrumentId[] = ['dc-analyzer']

export const supplyCwTest: SweepTest<SupplyCwRaw, SupplyCwSettings, SupplyPoint, SupplyCwResultRow> = {
  id: 'supply-cw',
  label: 'LoRa Voltage Sweep',
  protocol: 'LoRa',
  setup: 'main',
  fromPage: () => {
    const a = supplyCwPageSnapshot.automation ?? {}
    return structuredClone({ rows: a.rows, settleMs: a.settleMs, powerSource: a.powerSource, supply: a.supply })
  },
  resolve: (raw) => ({
    rows: raw.rows?.length ? raw.rows.map(normaliseRow) : DEFAULT_ROWS.map((r) => ({ ...r })),
    settleMs: clampSettleMs(raw.settleMs ?? DEFAULT_SETTLE_MS),
    powerSrc: powerSourceOf(raw.powerSource),
    nominalV: raw.supply?.nominalV ?? DEFAULT_NOMINAL_V,
    percent: raw.supply?.percent ?? DEFAULT_PERCENT,
    supplySettleMs: raw.supply?.supplySettleMs ?? DEFAULT_SUPPLY_SETTLE_MS,
    // Read where the plan is made: the page passes its live value, and a
    // Test Sequence step reads the one in force when it runs.
    maxV: storage.get<number>(STORAGE_KEYS.dcSupplyMaxV, DUT_SUPPLY_DEFAULT_MAX_V),
  }),
  plan: (s) => {
    const cw = s.rows.flatMap(rowPoints)
    return voltagesOf(s.nominalV, s.percent).flatMap((v) => cw.map((p) => ({ ...p, supplyV: v })))
  },
  problem: (s) => {
    const n = Number(s.nominalV)
    if (s.nominalV.trim() === '' || !Number.isFinite(n) || n <= 0) return 'the nominal supply voltage must be a positive number'
    const p = Number(s.percent)
    if (s.percent.trim() === '' || !Number.isFinite(p) || p < 0 || p > MAX_PERCENT) {
      return `the supply swing must be 0 to ${MAX_PERCENT} %`
    }
    const over = voltagesOf(s.nominalV, s.percent).filter((v) => v > s.maxV)
    if (over.length) return `${fmtVolts(over)} V is above the ${s.maxV} V DC supply limit (Settings)`
    if (s.rows.some((r) => r.freq.trim() !== '' && !marginValid(r))) return 'a row has a bad tolerance'
    if (!powerSourceValid(s.powerSrc)) return 'spectrum analyzer settings must be positive numbers'
    return null
  },
  estimateMs: (s, plan) =>
    plan.length * (s.settleMs + 300) + voltagesOf(s.nominalV, s.percent).length * (s.supplySettleMs + 300),
  instruments: (s) => [powerInstrument(s.powerSrc), ...REQUIRED_INSTRUMENTS],
  stepTimeoutMs: (s) => s.settleMs + STEP_OVERHEAD_TIMEOUT_MS,
  freqMhz: (p) => p.freq,
  blankRow,

  wire: (s, plan) => ({
    points: plan.map((p) => ({
      freq_mhz: p.freq, power_dbm: p.pow, pa_mode: p.paMode, margin_db: p.marginDb, supply_v: p.supplyV,
    })),
    settle_ms: s.settleMs,
    power: wiredPowerOf(s.powerSrc),
    supply: { settle_ms: s.supplySettleMs, max_v: s.maxV, nominal_v: Number(s.nominalV) },
  }),

  report: (s, rows) => ({
    test: 'lora-voltage-sweep', title: 'LoRa Voltage Sweep',
    settings: [
      ['Supply', `${fmtVolts(voltagesOf(s.nominalV, s.percent))} V (${s.nominalV} V ± ${s.percent} %)`],
      ['Settle', `${s.settleMs} ms`],
    ],
    columns: [...CSV_HEADER_SUPPLY], rows: toSupplyCsvBody(rows),
    spectra: rowSpectra(rows, (r) => ({
      freqMhz: r.freq_mhz, measured: r.measured_dbm, verdict: r.verdict,
      signal: `${cwSignal(r)} · supply ${num(r.supply_v, 2)} V`,
    })),
  }),
  csv: (rows) => ({ header: [...CSV_HEADER_SUPPLY], body: toSupplyCsvBody(rows) }),
  summary: (s, plan) => {
    const v = valuesText(voltagesOf(s.nominalV, s.percent))
    const f = valuesText(plan.map((p) => p.freq))
    return [v && `${v} V`, f && `${f} MHz`].filter(Boolean).join(' · ')
  },
}
