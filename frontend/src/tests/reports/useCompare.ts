/**
 * The comparison's state, as the controls set it, for the Compare page and
 * the Reports page's Compare runs dialog (the parts they draw it with are
 * in CompareView.tsx).
 */
import { useMemo, useState } from 'react'
import type { ReportEntry } from '../../api/reports'
import { saveBlob, timestamp } from '../../lib/download'
import { fileTimestamp, type ChartHandle } from '../../ui'
import {
  compareRuns, comparableTests, comparisonCsv, defaultX, defaultY, numericColumns, runLabels, runStats,
  type Reference,
} from './compareRuns'

export type CompareMode = 'values' | 'delta'

/** Two decimals: power in dB, the unit these are mostly read in. */
export const fmt = (v: number | null | undefined, signed = false) =>
  v == null ? '' : `${signed && v > 0 ? '+' : ''}${(Math.round(v * 100) / 100).toFixed(2)}`

/** What the operator chose for one test: kept per test, so switching test
 *  and back finds it as it was left. */
export interface TestPick { x?: number; y?: number; ref?: Reference; setting?: string; off?: string[] }

/** The comparison of one report's runs, as the controls set it. */
export function useCompare(entries: ReportEntry[]) {
  const tests = useMemo(() => comparableTests(entries), [entries])
  const [testIdx, setTestIdx] = useState(0)
  const ti = Math.max(0, Math.min(testIdx, tests.length - 1))
  const group = tests[ti] ?? null
  const runs = useMemo(() => group?.runs ?? [], [group])
  const columns = runs[0]?.columns ?? []
  const numeric = useMemo(() => numericColumns(runs), [runs])
  const labels = useMemo(() => runLabels(runs), [runs])
  const [picks, setPicks] = useState<Record<string, TestPick>>({})
  // By the test's place in the list, as the workbook reads them
  // (compareWorkbook).
  const key = String(ti)
  const pick = picks[key] ?? {}
  const set = (p: Partial<TestPick>) => setPicks((all) => ({ ...all, [key]: { ...all[key], ...p } }))
  const x = pick.x ?? defaultX(columns, numeric, runs)
  const y = pick.y ?? defaultY(columns, numeric, x)
  const offIds = pick.off
  const off = useMemo(() => new Set(offIds ?? []), [offIds])
  // The runs compared, with their index into `runs` so each keeps its colour.
  const shown = useMemo(() => runs.map((r, i) => ({ r, i })).filter(({ r }) => !off.has(r.id)), [runs, off])
  const ref: Reference = typeof pick.ref === 'number' && shown.some((s) => s.i === pick.ref)
    ? shown.findIndex((s) => s.i === pick.ref) : (pick.ref === 'median' ? 'median' : 'mean')
  const [mode, setMode] = useState<CompareMode>('values')
  const cmp = useMemo(() => compareRuns(shown.map((s) => s.r), x, y, ref), [shown, x, y, ref])
  const setting = cmp.settings.find((s) => s.key === pick.setting) ?? cmp.settings[0] ?? null
  const points = useMemo(() => cmp.points.filter((p) => !setting || p.setting === setting.key), [cmp, setting])
  const stats = runStats(points, shown.length)
  const refName = typeof ref === 'number' ? labels[shown[ref].i] : ref === 'median' ? 'Median' : 'Average'
  const toggle = (id: string) => {
    const next = new Set(off)
    if (next.has(id)) next.delete(id)
    // At least two stay in: one run is not a comparison.
    else if (runs.length - next.size > 2) next.add(id)
    set({ off: [...next] })
  }
  const exportCsv = () => {
    const csv = comparisonCsv(shown.map((s) => labels[s.i]), columns[x] ?? '', columns[y] ?? '', { ...cmp, points }, refName)
    const slug = (group?.title ?? 'runs').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    // A byte-order mark first, so Excel reads the Δ and the units as UTF-8.
    void saveBlob(new Blob([String.fromCharCode(0xfeff), csv], { type: 'text/csv' }), `compare_${slug}_${timestamp()}.csv`)
  }
  return {
    tests, testIdx: ti, setTestIdx, group, runs, columns, numeric, labels, picks, pick, set, x, y, off, shown, ref,
    mode, setMode, cmp, setting, points, stats, refName, toggle, exportCsv,
    xName: columns[x] ?? '', yName: columns[y] ?? '', unit: /\[(.*)\]/.exec(columns[y] ?? '')?.[1] ?? '',
  }
}

export type CompareState = ReturnType<typeof useCompare>

/** The chart as a PNG, its legend the runs shown. */
export function downloadComparePng(c: CompareState, chart: ChartHandle) {
  return chart.exportPng(
    `compare-${fileTimestamp()}.png`,
    chart.opts.showLegend ? c.shown.map((s) => ({ label: c.labels[s.i], color: chart.theme.seriesColor(s.i) })) : [],
  )
}

