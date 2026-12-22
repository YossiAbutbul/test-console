/**
 * A radio's Modulated sweep as an Occupied BW test: the signals its rows key,
 * each max-held by the analyzer and judged on its width instead of its level
 * (backend/sequence/steps.py `_ObwSteps`).
 *
 * LTE and BLE are built from their Modulated tests here. LoRa keeps its own
 * (loraObw/sweepTest.ts): its standards set limits and capture per LoRa
 * bandwidth, where these have one set for every point.
 */
import type { InstrumentId } from '../../context/InstrumentsContext'
import { parseLimit } from '../../lib/verdict'
import type { ObwMeasured } from '../../store/obwPageStore'
import type { RadioObwFields } from '../../store/radioObwStores'
import type { JudgedRow, SweepTest } from '../engine/sweepTest'
import { OBW_COLUMNS, obwCells } from '../loraObw/csv'
import { DEFAULT_LIMITS, limitsProblem, resolveLimits, type PointLimits } from '../loraObw/limits'
import { obwSpectra } from '../loraObw/spectra'
import { HOLD_MAX_S, HOLD_MIN_S, captureHz, holdOf } from '../loraObw/sweepTest'

export type RadioObwRaw<Raw> = Raw & { obw?: Partial<RadioObwFields> }

/** `radio`, not `base`: under that name its power source would be asked for
 *  at Run (engine/sweepTest powerSourceOfResolved), and OBW reads no power. */
export interface RadioObwSettings<R> {
  radio: R
  settleMs: number
  obw: RadioObwFields
}

export type RadioObwItem<Item> = Item & PointLimits & { span_hz: number; rbw_hz: number; vbw_hz: number }
export type RadioObwRow<Signal> = Signal & ObwMeasured

/** The limits as LoRa's Custom profile, which is what they are. */
function limitsOf(o: RadioObwFields) {
  return {
    ...DEFAULT_LIMITS, profile: 'custom' as const,
    customPercent: o.percent, customObwMinKhz: o.obwMinKhz, customObwMaxKhz: o.obwMaxKhz,
    customXdb: o.xdb, customXdbMinKhz: o.xdbMinKhz, customXdbMaxKhz: o.xdbMaxKhz,
  }
}

export interface RadioObwTest<Raw extends object, R, Item, Signal extends object>
  extends SweepTest<RadioObwRaw<Raw>, RadioObwSettings<R>, RadioObwItem<Item>, RadioObwRow<Signal>> {
  defaults: RadioObwFields
  /** What a row keyed, in a few words, for the trace. */
  signalText: (r: Signal) => string
  /** The signal's columns, as the export heads them. */
  signalColumns: readonly string[]
  signalCells: (r: RadioObwRow<Signal>) => Array<string | number>
  /** The same for the page's table, shorter where the export's are many, so
   *  the verdict stays in view: heading, width in px and cell. */
  tableColumns: ReadonlyArray<SignalColumn<RadioObwRow<Signal>>>
}

export interface SignalColumn<Row> {
  label: string
  unit?: string
  width: number
  cell: (r: Row) => string | number
}

export function makeObwTest<Raw extends object, R extends { settleMs: number }, Item, Row extends JudgedRow, Signal extends object>(
  radio: SweepTest<Raw, R, Item, Row>,
  o: {
    id: string
    label: string
    /** The report slug, and its sheet's name (backend/reports/sheets.py). */
    slug: string
    title: string
    defaults: RadioObwFields
    /** The settings on this test's own page now, results left out. */
    fromPage: () => RadioObwRaw<Raw>
    /** The point's signal, in the row's field names. */
    signal: (p: Item) => Signal
    signalText: (r: Signal) => string
    signalColumns: readonly string[]
    signalCells: (r: RadioObwRow<Signal>) => Array<string | number>
    tableColumns: ReadonlyArray<SignalColumn<RadioObwRow<Signal>>>
    /** Why this span cannot hold the plan's signals, or null. */
    spanProblem?: (plan: Item[], spanHz: number) => string | null
    estimateMs: (settleMs: number, holdS: number, plan: Item[]) => number
    stepTimeoutMs: (settleMs: number, holdS: number) => number
    /** The report's settings the radio adds (BLE's packets). */
    reportRows?: (r: R) => Array<[string, string]>
  },
): RadioObwTest<Raw, R, Item, Signal> {
  const holdS = (s: RadioObwSettings<R>) => holdOf({ holdS: s.obw.holdS, byBw: [], etsiByBw: [] })
  const hold = (s: RadioObwSettings<R>) => holdS(s) ?? Number(o.defaults.holdS)
  const header = [...o.signalColumns, ...OBW_COLUMNS]
  const body = (rows: Array<RadioObwRow<Signal>>) => rows.map((r) => [...o.signalCells(r), ...obwCells(r)])
  return {
    id: o.id,
    label: o.label,
    protocol: radio.protocol,
    setup: radio.setup,
    needs: radio.needs,
    defaults: o.defaults,
    signalText: o.signalText,
    signalColumns: o.signalColumns,
    signalCells: o.signalCells,
    tableColumns: o.tableColumns,
    fromPage: o.fromPage,
    resolve: (raw) => {
      const r = radio.resolve(raw)
      return { radio: r, settleMs: r.settleMs, obw: { ...o.defaults, ...raw.obw } }
    },
    plan: (s) => {
      const cap = captureHz(s.obw)
      if (!cap || limitsProblem(limitsOf(s.obw))) return []
      const limits = resolveLimits(limitsOf(s.obw), 0, 0)
      limits.limit_label = limits.limit_label.replace(/^Custom · /, '')
      return radio.plan(s.radio).map((p) => ({ ...p, ...limits, span_hz: cap.span, rbw_hz: cap.rbw, vbw_hz: cap.vbw }))
    },
    problem: (s) => {
      const p = radio.problem(s.radio)
      if (p) return p
      const cap = captureHz(s.obw)
      if (!cap) return 'the span, RBW and VBW must be positive numbers'
      if (holdS(s) == null) return `the hold time must be ${HOLD_MIN_S} to ${HOLD_MAX_S} s`
      return limitsProblem(limitsOf(s.obw)) ?? o.spanProblem?.(radio.plan(s.radio), cap.span) ?? null
    },
    estimateMs: (s, plan) => o.estimateMs(s.settleMs, hold(s), plan),
    instruments: (): InstrumentId[] => ['spectrum'],
    stepTimeoutMs: (s) => o.stepTimeoutMs(s.settleMs, holdS(s) ?? HOLD_MAX_S),
    freqMhz: radio.freqMhz,
    formatFreq: radio.formatFreq,
    blankRow: (p) => ({
      ...o.signal(p),
      freq_mhz: radio.freqMhz(p),
      span_hz: p.span_hz, rbw_set_hz: p.rbw_hz, vbw_hz: p.vbw_hz, percent: p.percent, x_db: p.x_db,
      obw_min_hz: p.obw_min_hz, obw_max_hz: p.obw_max_hz, xdb_min_hz: p.xdb_min_hz, xdb_max_hz: p.xdb_max_hz,
      edge_lo_mhz: null, edge_hi_mhz: null, limit_label: p.limit_label,
      obw_hz: null, obw_low_hz: null, obw_high_hz: null, center_offset_hz: null,
      xdb_hz: null, xdb_low_hz: null, xdb_high_hz: null,
      peak_dbm: null, peak_hz: null, channel_power_dbm: null, noise_floor_dbm: null, rbw_hz: null,
      trace_dbm: null, trace_start_hz: null, trace_stop_hz: null,
      note: '', verdict: null, ok: false, status: null, error: null,
    }),
    wire: (s, plan) => {
      const w = radio.wire(s.radio, plan)
      return {
        points: w.points.map((p, i) => {
          const q = plan[i]
          return {
            ...p,
            // The level is not judged here, whatever a row carries for it.
            ...('margin_db' in p ? { margin_db: null } : {}),
            ...('min_dbm' in p ? { min_dbm: null, max_dbm: null } : {}),
            span_hz: q.span_hz, rbw_hz: q.rbw_hz, vbw_hz: q.vbw_hz, percent: q.percent, x_db: q.x_db,
            obw_min_hz: q.obw_min_hz, obw_max_hz: q.obw_max_hz, xdb_min_hz: q.xdb_min_hz, xdb_max_hz: q.xdb_max_hz,
            edge_lo_mhz: null, edge_hi_mhz: null, limit_label: q.limit_label,
          }
        }),
        settle_ms: s.settleMs,
        // Not read: the step reads the analyzer's trace itself.
        power: { source: 'spectrum' },
        ...(w.ble_packets ? { ble_packets: w.ble_packets } : {}),
        obw: { hold_s: hold(s), detector: 'POS' },
      }
    },
    report: (s, rows) => ({
      test: o.slug, title: o.title,
      settings: [
        ['Settle', `${s.settleMs} ms`],
        ['Capture', `Peak · max hold, ${hold(s)} s, span ${s.obw.spanKhz} kHz, RBW ${s.obw.rbwKhz} kHz`],
        ...(o.reportRows?.(s.radio) ?? []),
      ],
      columns: header, rows: body(rows),
      spectra: obwSpectra(
        rows,
        (r) => ['set_power_dbm' in r ? `${r.set_power_dbm} dBm` : '', o.signalText(r)].filter(Boolean).join(' · '),
        `Peak · max hold ${hold(s)} s`,
      ),
    }),
    csv: (rows) => ({ header, body: body(rows) }),
    summary: (s, plan) => radio.summary(s.radio, plan),
  }
}

/** Whether a capture or limit field, as typed, is unusable. */
export function fieldBad(key: keyof RadioObwFields, value: string): boolean {
  const v = parseLimit(value)
  switch (key) {
    case 'percent': return v == null || v <= 0 || v >= 100
    case 'xdb': case 'spanKhz': case 'rbwKhz': case 'vbwKhz': return v == null || v <= 0
    case 'holdS': return v == null || v < HOLD_MIN_S || v > HOLD_MAX_S
    default: return value.trim() !== '' && (v == null || v < 0)
  }
}
