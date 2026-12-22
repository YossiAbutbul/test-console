/**
 * What tells one run in a report from another, for the list they are removed
 * from. Its MAC and time alone did not: a unit's runs all read the same.
 */
import type { ReportCell, ReportEntry } from '../../api/reports'

const FREQ = /^freq(uency)?\s*\[mhz\]$/i
const POWER = /^(set|power) \[dbm\]$/i

/** Each value once, in the order met. */
function valuesOf(e: ReportEntry, name: RegExp): ReportCell[] {
  const c = e.columns.findIndex((x) => name.test(x))
  return c < 0 ? [] : [...new Set(e.rows.map((r) => r[c]).filter((v) => v != null && v !== ''))]
}

/** Up to three values as they are, more as their range and count. */
function span(values: ReportCell[], unit: string): string {
  if (!values.length) return ''
  const n = values.map(Number)
  if (values.length <= 3 || n.some((x) => !Number.isFinite(x))) return `${values.slice(0, 3).join(', ')}${values.length > 3 ? ', …' : ''} ${unit}`
  return `${Math.min(...n)} to ${Math.max(...n)} ${unit} (${values.length})`
}

/** What the run measured: its frequencies, power and temperature. */
export function measured(e: ReportEntry): string {
  return [span(valuesOf(e, FREQ), 'MHz'), span(valuesOf(e, POWER), 'dBm'), e.temperature ? `${e.temperature} °C` : '']
    .filter(Boolean).join(' · ')
}

/** The settings that are not the same on all of `runs`, as this run has
 *  them: what two runs of one test on one unit differ by. */
export function differing(e: ReportEntry, runs: ReportEntry[]): string {
  const of = (r: ReportEntry) => new Map(r.settings)
  const all = runs.map(of)
  return [...of(e)].filter(([k, v]) => all.some((m) => m.get(k) !== v)).map(([k, v]) => `${k}: ${v}`).join(' · ')
}

export interface RunGroup {
  test: string
  title: string
  runs: ReportEntry[]
}

/** The runs by test, in report order. From the entries alone: with an ATP
 *  template in use the app's own sheets are not loaded, and the list lost
 *  its test names with them. */
export function runsByTest(entries: ReportEntry[]): RunGroup[] {
  const out = new Map<string, RunGroup>()
  for (const e of entries) {
    const g = out.get(e.test)
    if (g) g.runs.push(e)
    else out.set(e.test, { test: e.test, title: e.title, runs: [e] })
  }
  return [...out.values()]
}
