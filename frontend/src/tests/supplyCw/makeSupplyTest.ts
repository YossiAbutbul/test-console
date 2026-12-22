/**
 * A radio's CW sweep as a Voltage Sweep: its points as they are, repeated at
 * the nominal supply and nominal ± a swing, voltage by voltage, with the
 * supply voltage each row ran at. The backend steps the supply around the
 * radio's own executor (backend/sequence/steps.py `_SupplySteps`).
 *
 * LTE and BLE are built from their CW tests here; LoRa keeps its own
 * (./sweepTest.ts), written first and flatter, with the same behaviour.
 */
import type { ReportEntryDraft } from '../../api/reports'
import type { InstrumentId } from '../../context/InstrumentsContext'
import { columnReader, csvDataLines, LEGACY_CSV_HEADERS, numOrNull, splitCsvRow } from '../../lib/csv'
import { num } from '../../lib/format'
import { DUT_SUPPLY_DEFAULT_MAX_V } from '../../store/dcSupplyLimit'
import { STORAGE_KEYS } from '../../store/keys'
import { storage } from '../../store/persistent'
import type { SupplyCwSupply } from '../../store/supplyCwPageStore'
import { valuesText, type JudgedRow, type SweepTest } from '../engine/sweepTest'
import { MAX_PERCENT, fmtVolts, supplyOf, voltagesOf, type SupplyValues } from './sweepTest'

/** The radio's stored settings, plus the supply's. */
export type SupplyRaw<Raw> = Raw & { supply?: SupplyCwSupply }

/** The radio's settings resolved, plus the supply's and the limit. */
export type SupplySettings<R> = { base: R; maxV: number } & SupplyValues

export type SupplyItem<Item> = Item & { supplyV: number }
export type SupplyRow<Row> = Row & { supply_v: number }

/** Why the supply settings cannot run, or null. */
export function supplyProblem(s: SupplyValues & { maxV: number }): string | null {
  const n = Number(s.nominalV)
  if (s.nominalV.trim() === '' || !Number.isFinite(n) || n <= 0) return 'the nominal supply voltage must be a positive number'
  const p = Number(s.percent)
  if (s.percent.trim() === '' || !Number.isFinite(p) || p < 0 || p > MAX_PERCENT) {
    return `the supply swing must be 0 to ${MAX_PERCENT} %`
  }
  const over = voltagesOf(s.nominalV, s.percent).filter((v) => v > s.maxV)
  if (over.length) return `${fmtVolts(over)} V is above the ${s.maxV} V DC supply limit (Settings)`
  return null
}

/** A CSV reader for the radio, taught the Supply column in front. */
export function withSupplyColumn<Row>(parse: (text: string) => Row[], freqHeader = 'Freq [MHz]') {
  return (text: string): Array<SupplyRow<Row>> => {
    const lines = csvDataLines(text)
    if (lines.length === 0) throw new Error('The file is empty')
    const header = splitCsvRow(lines[0]).map((h) => h.trim())
    const col = columnReader(header, LEGACY_CSV_HEADERS)
    if (!col.has('Supply [V]')) {
      throw new Error(`Not a Voltage Sweep export: missing Supply [V]. Found: ${header.join(', ')}`)
    }
    // The radio's reader skips rows without a frequency; so does this.
    const supplies = lines.slice(1)
      .map((l) => splitCsvRow(l))
      .filter((c) => numOrNull(col.get(c, freqHeader)) != null)
      .map((c) => numOrNull(col.get(c, 'Supply [V]')))
    return parse(text).map((r, i) => ({ ...r, supply_v: supplies[i] ?? 0 }))
  }
}

export function makeSupplyTest<Raw extends object, R, Item, Row extends JudgedRow>(
  base: SweepTest<Raw, R, Item, Row>,
  o: {
    id: string
    label: string
    /** The report slug ("lte-voltage-sweep"), and its sheet's name. */
    slug: string
    /** The settings on this test's own page now, results left out. */
    fromPage: () => SupplyRaw<Raw>
  },
): SweepTest<SupplyRaw<Raw>, SupplySettings<R>, SupplyItem<Item>, SupplyRow<Row>> {
  const volts = (s: SupplyValues) => voltagesOf(s.nominalV, s.percent)
  const withSupply = (s: SupplySettings<R>, rows: Array<SupplyRow<Row>>, r: ReportEntryDraft): ReportEntryDraft => ({
    ...r,
    test: o.slug,
    title: o.label,
    settings: [['Supply', `${fmtVolts(volts(s))} V (${s.nominalV} V ± ${s.percent} %)`], ...(r.settings ?? [])],
    columns: ['Supply [V]', ...r.columns],
    rows: r.rows.map((row, i) => [num(rows[i]?.supply_v ?? null, 2), ...row]),
    // Row by row: not every row has a spectrum, so the radio's list cannot be
    // matched back to the voltages it ran at.
    spectra: rows.flatMap((row) => (base.report(s.base, [row]).spectra ?? [])
      .map((x) => ({ ...x, point: `${x.point} · supply ${num(row.supply_v, 2)} V` }))),
  })
  return {
    id: o.id,
    label: o.label,
    protocol: base.protocol,
    setup: base.setup,
    needs: base.needs,
    fromPage: o.fromPage,
    resolve: (raw) => ({
      base: base.resolve(raw),
      ...supplyOf(raw.supply),
      // Read where the plan is made: a page passes its live value over this.
      maxV: storage.get<number>(STORAGE_KEYS.dcSupplyMaxV, DUT_SUPPLY_DEFAULT_MAX_V),
    }),
    plan: (s) => {
      const points = base.plan(s.base)
      return volts(s).flatMap((v) => points.map((p) => ({ ...p, supplyV: v })))
    },
    problem: (s) => supplyProblem(s) ?? base.problem(s.base),
    estimateMs: (s, plan) => base.estimateMs(s.base, plan) + volts(s).length * (s.supplySettleMs + 300),
    instruments: (s) => [...new Set<InstrumentId>([...base.instruments(s.base), 'dc-analyzer'])],
    stepTimeoutMs: (s) => base.stepTimeoutMs(s.base),
    freqMhz: base.freqMhz,
    formatFreq: base.formatFreq,
    blankRow: (p) => ({ supply_v: p.supplyV, ...base.blankRow(p) }),
    wire: (s, plan) => {
      // The radio's own points, one per plan item and in its order, each
      // given the voltage it runs at.
      const w = base.wire(s.base, plan)
      return {
        ...w,
        points: w.points.map((p, i) => ({ ...p, supply_v: plan[i].supplyV })),
        supply: { settle_ms: s.supplySettleMs, max_v: s.maxV, nominal_v: Number(s.nominalV) },
      }
    },
    report: (s, rows) => withSupply(s, rows, base.report(s.base, rows)),
    csv: (rows) => {
      const c = base.csv(rows)
      return { header: ['Supply [V]', ...c.header], body: c.body.map((r, i) => [num(rows[i].supply_v, 2), ...r]) }
    },
    summary: (s, plan) => {
      const v = valuesText(volts(s))
      return [v && `${v} V`, base.summary(s.base, plan)].filter(Boolean).join(' · ')
    },
  }
}
