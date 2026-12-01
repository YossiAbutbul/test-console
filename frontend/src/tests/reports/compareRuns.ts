/**
 * Several runs of one test lined up point by point: one unit against
 * another, or a batch of units against their average.
 *
 * Works on report entries as they are stored -- a titled table, its columns
 * the test's CSV header -- so it knows no test's internals. What it needs
 * from the header it reads by name: the column across (frequency, where
 * there is one), the value compared (the measured power, where there is
 * one) and the settings in front of it, which say which points are the
 * same point in two runs.
 */
import type { ReportCell, ReportEntry } from '../../api/reports'

/** The columns that are a value against a frequency or a setting, rather
 *  than a setting: what the defaults look for, best first. The error in ppm
 *  before "Measured": on Frequency Accuracy that is the carrier itself, in
 *  MHz, which says nothing a unit can be compared on. */
const VALUE_HINTS = [/^error \[ppm\]/i, /^measured \[dBm\]/i, /^obw \[/i, /^measured\b/i, /^peak\b/i, /^power \[/i, /\[dBm\]/i]
/** Columns in front of the value that are not settings but corrections or
 *  limits, so not part of what makes two points the same. */
const NOT_A_KEY = /^(raw|path loss|margin|min|max|tolerance|limit)\b/i
/** The first of a test's readings: a CSV puts its settings first and its
 *  readings after, and no reading is a setting -- Frequency Accuracy's
 *  measured carrier and its error in Hz sit ahead of the ppm it is compared
 *  on, and as settings made every point a group of its own. */
const READING = /^(measured|error|raw|level|peak|obw|channel power|cc|current)\b/i

export function num(c: ReportCell | undefined): number | null {
  if (typeof c === 'number') return Number.isFinite(c) ? c : null
  if (typeof c === 'string' && c.trim() !== '') {
    const n = Number(c)
    return Number.isFinite(n) ? n : null
  }
  return null
}

/** The columns that hold numbers in most rows of every run given. */
export function numericColumns(runs: ReportEntry[]): number[] {
  const cols = runs[0]?.columns ?? []
  return cols.flatMap((_, i) => {
    let seen = 0
    let numbers = 0
    for (const r of runs) {
      for (const row of r.rows) {
        if (row[i] == null || row[i] === '') continue
        seen++
        if (num(row[i]) != null) numbers++
      }
    }
    return seen > 0 && numbers >= seen * 0.8 ? [i] : []
  })
}

/**
 * The column across: frequency, else the first number column. With the
 * runs, a frequency that never changes gives way to the setting that does --
 * a Voltage Sweep at one channel is read against its supply voltage, and
 * against frequency it was one dot per voltage.
 */
export function defaultX(columns: string[], numeric: number[], runs?: ReportEntry[]): number {
  // "Freq [MHz]" on the sweeps, "Frequency [MHz]" on Frequency Accuracy.
  const f = numeric.find((i) => /^freq(uency)?\b/i.test(columns[i]))
  if (runs && f != null) {
    const distinct = (k: number) => new Set(runs.flatMap((r) => r.rows.map((row) => cellText(row[k])))).size
    if (distinct(f) <= 1) {
      const reading = columns.findIndex((c) => READING.test(c))
      const settings = numeric.filter((k) => k !== f && (reading < 0 || k < reading) && !NOT_A_KEY.test(columns[k]))
      const best = settings.reduce<number | null>((b, k) => (distinct(k) > (b == null ? 1 : distinct(b)) ? k : b), null)
      if (best != null) return best
    }
  }
  return f ?? numeric[0] ?? 0
}

/** The value compared: measured power, else the first number column past
 *  the settings. */
export function defaultY(columns: string[], numeric: number[], x: number): number {
  for (const hint of VALUE_HINTS) {
    const i = numeric.find((n) => n !== x && hint.test(columns[n]))
    if (i != null) return i
  }
  return numeric.find((n) => n > x) ?? numeric.find((n) => n !== x) ?? x
}

/**
 * The settings that say which point a row is, other than the column across:
 * the columns in front of the value and of the first reading (a test's CSV
 * puts its settings first), less the corrections and limits among them.
 */
export function keyColumns(columns: string[], x: number, y: number): number[] {
  const reading = columns.findIndex((c, i) => i !== x && READING.test(c))
  const end = Math.min(y > x ? y : columns.length, reading >= 0 ? reading : columns.length)
  return columns.slice(0, end).flatMap((c, i) => (i !== x && i !== y && !NOT_A_KEY.test(c) ? [i] : []))
}

export function cellText(c: ReportCell | undefined): string {
  if (c == null) return ''
  return typeof c === 'number' ? String(c) : String(c)
}

/** A unit's name as the operator knows it: nickname, then MAC, then BLE name. */
export function unitName(e: ReportEntry): string {
  return e.dut.nickname?.trim() || e.dut.mac?.trim() || e.dut.name?.trim() || 'Unknown unit'
}

/**
 * Each run's label: its unit, and when one unit has several runs here, which
 * one (its date and time).
 */
export function runLabels(runs: ReportEntry[]): string[] {
  const count = new Map<string, number>()
  for (const r of runs) count.set(unitName(r), (count.get(unitName(r)) ?? 0) + 1)
  return runs.map((r) => {
    const u = unitName(r)
    if ((count.get(u) ?? 0) < 2) return u
    const d = new Date(r.added_at)
    const when = Number.isNaN(d.getTime()) ? r.added_at
      : d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
    return `${u} · ${when}`
  })
}

/** A group of points that share their settings (other than X): one line on
 *  the chart per run. "Set 14 · PA mode 2", or '' when there is no other. */
export interface Setting {
  key: string
  label: string
}

export interface ComparedPoint {
  /** The point's settings, as `Setting.key`. */
  setting: string
  x: number
  /** Per run, in the order given: the value, or null where that run has
   *  no reading of this point. */
  values: Array<number | null>
  /** Per run, the value less the reference: null with no value or no
   *  reference. */
  deltas: Array<number | null>
  /** Largest less smallest of the values present; null under two. */
  spread: number | null
  ref: number | null
}

export type Reference = 'mean' | 'median' | number

export interface Comparison {
  settings: Setting[]
  points: ComparedPoint[]
}

function median(v: number[]): number {
  const s = [...v].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/**
 * Line the runs up. Two rows are the same point when their settings and X
 * agree; a run that measured a point twice (a re-measure appended) has its
 * later reading taken, as the pages' tables do.
 *
 * `ref`: the average of the runs at each point, their median, or one run by
 * its index -- the golden unit the rest are read against.
 */
export function compareRuns(runs: ReportEntry[], x: number, y: number, ref: Reference): Comparison {
  const cols = runs[0]?.columns ?? []
  // Less those that only restate X: an LTE row's EARFCN and band, a BLE
  // row's channel, each one value per frequency. As settings they made each
  // frequency a group of one point, and the graph a single dot.
  // A column that is the same everywhere stays: it names the points. One a
  // run does not have at all (a file from an older build) goes: as a
  // setting it would keep that run's points from lining up with the rest.
  const keys = keyColumns(cols, x, y).filter((k) => {
    if (runs.some((run) => run.rows.length > 0 && run.rows.every((row) => cellText(row[k]) === ''))) return false
    const at = new Map<string, string>()
    const seen = new Set<string>()
    for (const run of runs) {
      for (const row of run.rows) {
        const xv = cellText(row[x])
        const v = cellText(row[k])
        seen.add(v)
        if (at.has(xv) && at.get(xv) !== v) return true
        at.set(xv, v)
      }
    }
    return seen.size <= 1
  })
  const settings = new Map<string, Setting>()
  const byPoint = new Map<string, { setting: string; x: number; values: Array<number | null> }>()
  runs.forEach((run, ri) => {
    for (const row of run.rows) {
      const xv = num(row[x])
      if (xv == null) continue
      const sKey = keys.map((k) => cellText(row[k])).join('\u0001')
      if (!settings.has(sKey)) {
        const label = keys
          .map((k) => (cellText(row[k]) === '' ? null : `${cols[k].replace(/\s*\[.*\]$/, '')} ${cellText(row[k])}`))
          .filter(Boolean).join(' · ')
        settings.set(sKey, { key: sKey, label })
      }
      const pKey = `${sKey}\u0002${xv}`
      const p = byPoint.get(pKey) ?? { setting: sKey, x: xv, values: runs.map(() => null) }
      const yv = num(row[y])
      // A later reading of the same point stands; an empty one does not
      // wipe a reading out.
      if (yv != null || p.values[ri] == null) p.values[ri] = yv
      byPoint.set(pKey, p)
    }
  })
  const order = [...settings.keys()]
  const points = [...byPoint.values()]
    .sort((a, b) => order.indexOf(a.setting) - order.indexOf(b.setting) || a.x - b.x)
    .map((p): ComparedPoint => {
      const present = p.values.filter((v): v is number => v != null)
      const r = typeof ref === 'number'
        ? p.values[ref] ?? null
        : present.length === 0 ? null
          : ref === 'median' ? median(present) : present.reduce((a, b) => a + b, 0) / present.length
      return {
        ...p,
        ref: r,
        deltas: p.values.map((v) => (v == null || r == null ? null : v - r)),
        spread: present.length < 2 ? null : Math.max(...present) - Math.min(...present),
      }
    })
  return { settings: order.map((k) => settings.get(k)!), points }
}

/** Each run's worst distance from the reference over the points given, and
 *  its mean distance: the line a batch is judged by at a glance. */
export function runStats(points: ComparedPoint[], runs: number): Array<{ worst: number | null; mean: number | null }> {
  return Array.from({ length: runs }, (_, i) => {
    const d = points.map((p) => p.deltas[i]).filter((v): v is number => v != null)
    if (d.length === 0) return { worst: null, mean: null }
    const worst = d.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0)
    return { worst, mean: d.reduce((a, b) => a + b, 0) / d.length }
  })
}

/** The tests in a report with at least two runs, by slug, in the report's
 *  order: what there is to compare. */
export function comparableTests(entries: ReportEntry[]): Array<{ test: string; title: string; runs: ReportEntry[] }> {
  return testGroups(entries).filter((g) => g.runs.length >= 2)
}

/**
 * Runs given one table: every column any of them has, in first-seen order,
 * each run's cells moved under their names and blank where it has none. A
 * run loaded from a report's workbook and the same test added from its page
 * then line up, and so do runs from two builds whose table gained a column.
 */
export function alignRuns(runs: ReportEntry[]): ReportEntry[] {
  const cols: string[] = []
  for (const r of runs) for (const c of r.columns) if (!cols.includes(c)) cols.push(c)
  return runs.map((r) => (r.columns.length === cols.length && r.columns.every((c, i) => c === cols[i]) ? r : {
    ...r,
    columns: cols,
    rows: r.rows.map((row) => cols.map((c) => {
      const i = r.columns.indexOf(c)
      return i >= 0 ? row[i] ?? null : null
    })),
  }))
}

/** The comparison as a table for a file: X, the settings, each run, the
 *  reference and the spread. */
export function comparisonCsv(
  runs: string[], xName: string, yName: string, c: Comparison, refName: string,
): string {
  const label = new Map(c.settings.map((s) => [s.key, s.label]))
  const head = [xName, 'Settings', ...runs.map((r) => `${r} ${yName}`), ...runs.map((r) => `${r} Δ`), refName, 'Spread']
  const f = (v: number | null) => (v == null ? '' : String(Math.round(v * 1000) / 1000))
  const q = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)
  const lines = [head.map(q).join(',')]
  for (const p of c.points) {
    lines.push([String(p.x), q(label.get(p.setting) ?? ''), ...p.values.map(f), ...p.deltas.map(f), f(p.ref), f(p.spread)].join(','))
  }
  return lines.join('\r\n')
}

/** One line of the overview: a run's (or all runs') value over every point
 *  of one test type. */
export interface OverviewLine {
  /** The test type's group, for its heading. */
  group: number
  test: string
  title: string
  /** The value summarised: the test's own compared column. */
  value: string
  /** The run's label, or null for the all-units line. */
  unit: string | null
  points: number
  mean: number | null
  min: number | null
  max: number | null
  /** Largest less smallest. */
  spread: number | null
  /** The run's worst difference from the average of the runs, point by
   *  point (null on the all-units line, and with one run). */
  worst: number | null
}

function stats(v: number[]) {
  if (v.length === 0) return { mean: null, min: null, max: null, spread: null }
  const min = Math.min(...v)
  const max = Math.max(...v)
  return { mean: v.reduce((a, b) => a + b, 0) / v.length, min, max, spread: max - min }
}

/** Runs of one test with one table, in the report's order: every test type
 *  in the report, a single run's too (it still has an average). */
export function testGroups(entries: ReportEntry[]): Array<{ test: string; title: string; runs: ReportEntry[] }> {
  const by = new Map<string, ReportEntry[]>()
  for (const e of entries) by.set(e.test, [...(by.get(e.test) ?? []), e])
  return [...by.values()].map((runs) => ({ test: runs[0].test, title: runs[0].title.split(' · ')[0], runs: alignRuns(runs) }))
}

/**
 * Every test type in the report, in a few lines each: each run's average,
 * min and max of the test's value over all its points, then the same over
 * all runs together. `pick` overrides the value column per test (its
 * group's test slug); otherwise each test's default (measured power).
 */
export function overview(entries: ReportEntry[], pick: Record<string, number> = {}): OverviewLine[] {
  return testGroups(entries).flatMap((g, gi) => {
    const cols = g.runs[0].columns
    const numeric = numericColumns(g.runs)
    const x = defaultX(cols, numeric, g.runs)
    const y = pick[g.test] ?? defaultY(cols, numeric, x)
    if (!numeric.includes(y)) return []
    const labels = runLabels(g.runs)
    const cmp = g.runs.length > 1 ? compareRuns(g.runs, x, y, 'mean') : null
    const worst = cmp ? runStats(cmp.points, g.runs.length) : []
    const all: number[] = []
    const lines: OverviewLine[] = g.runs.map((r, i) => {
      const v = r.rows.map((row) => num(row[y])).filter((n): n is number => n != null)
      all.push(...v)
      return {
        group: gi, test: g.test, title: g.title, value: cols[y], unit: labels[i], points: v.length, ...stats(v),
        worst: worst[i]?.worst ?? null,
      }
    })
    // Over all units, when there is more than one: with one it only
    // repeated that unit's line.
    if (g.runs.length > 1) {
      lines.push({
        group: gi, test: g.test, title: g.title, value: cols[y], unit: null, points: all.length, ...stats(all), worst: null,
      })
    }
    return lines
  })
}

/** A sheet of the comparison workbook, as backend/reports/compare.py takes it. */
export interface CompareWorkbookSheet {
  name: string
  subtitle?: string
  columns: string[]
  rows: Array<Array<string | number | null>>
  bold_rows?: number[]
  chart?: { x: number; ys: number[]; title?: string; x_title?: string; y_title?: string }
}

/** What the operator chose for a test: the value, the reference (a run by
 *  its index among all the test's runs), the runs left out. */
export interface ComparePick {
  y?: number
  ref?: Reference
  off?: string[]
}

/** Sheets in one comparison workbook, at most: past this many it is better
 *  split by test (and the backend refuses more). */
const MAX_SHEETS = 60
const r4 = (v: number | null) => (v == null ? null : Math.round(v * 10_000) / 10_000)

/**
 * The comparison as a workbook: the overview first -- every test type's
 * average, min and max per unit and over all units -- then each compared
 * test's points, one sheet per set of settings (each its own graph), with
 * the runs as the operator chose them for that test.
 */
export function compareWorkbook(
  title: string, entries: ReportEntry[], picks: Record<number, ComparePick> = {},
): { title: string; sheets: CompareWorkbookSheet[] } {
  const tests = comparableTests(entries)
  const bySlug: Record<string, number> = {}
  tests.forEach((t, k) => { if (picks[k]?.y != null) bySlug[t.test] = picks[k].y! })
  const lines = overview(entries, bySlug)
  const sheets: CompareWorkbookSheet[] = [{
    name: 'Overview',
    subtitle: 'Each test type: every unit\'s average, min and max over all its points, then all units together',
    columns: ['Test', 'Value', 'Unit', 'Points', 'Average', 'Min', 'Max', 'Spread', 'Worst Δ vs average'],
    rows: lines.map((l) => [l.title, l.value, l.unit ?? 'All units', l.points, r4(l.mean), r4(l.min), r4(l.max), r4(l.spread), r4(l.worst)]),
    bold_rows: lines.flatMap((l, i) => (l.unit == null ? [i] : [])),
  }]
  tests.forEach((t, k) => {
    const p = picks[k] ?? {}
    const off = new Set(p.off ?? [])
    const all = t.runs.map((r, i) => ({ r, i }))
    const shown = all.filter(({ r }) => !off.has(r.id))
    if (shown.length < 2) return
    const labels = runLabels(t.runs)
    const cols = t.runs[0].columns
    const numeric = numericColumns(t.runs)
    const x = defaultX(cols, numeric, t.runs)
    const y = p.y ?? defaultY(cols, numeric, x)
    const refAt = typeof p.ref === 'number' ? shown.findIndex((s) => s.i === p.ref) : -1
    const ref: Reference = refAt >= 0 ? refAt : p.ref === 'median' ? 'median' : 'mean'
    const refName = typeof ref === 'number' ? labels[shown[ref].i] : ref === 'median' ? 'Median' : 'Average'
    const c = compareRuns(shown.map((s) => s.r), x, y, ref)
    const names = shown.map((s) => labels[s.i])
    c.settings.forEach((s, si) => {
      if (sheets.length >= MAX_SHEETS) return
      const pts = c.points.filter((q) => q.setting === s.key)
      sheets.push({
        // The test's name, numbered when it has several sets of settings:
        // with the settings in it, a name ran past Excel's 31 characters
        // and was cut. They are in the sheet's subtitle and graph title.
        name: c.settings.length > 1 ? `${t.title} ${si + 1}` : t.title,
        subtitle: `${cols[y]} against the ${refName === 'Average' || refName === 'Median' ? refName.toLowerCase() : refName}`
          + `${s.label ? ` · ${s.label}` : ''} · ${names.length} runs`,
        columns: [cols[x], ...names, ...names.map((n) => `${n} Δ`), refName === names[ref as number] ? `${refName} (reference)` : refName, 'Spread'],
        rows: pts.map((q) => [q.x, ...q.values.map(r4), ...q.deltas.map(r4), r4(q.ref), r4(q.spread)]),
        chart: {
          x: 0, ys: names.map((_, i) => i + 1),
          title: s.label ? `${t.title} · ${s.label}` : t.title, x_title: cols[x], y_title: cols[y],
        },
      })
    })
  })
  return { title, sheets }
}
