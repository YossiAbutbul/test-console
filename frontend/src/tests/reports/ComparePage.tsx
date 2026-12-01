/**
 * Compare Units: runs of the same tests on several units, set against each
 * other.
 *
 * The page keeps its own list of runs (store/comparisonStore.ts), apart from
 * any report. A run comes in three ways: "Add to comparison" on a test page,
 * beside its Add to report; from a product report, picked run by run; or
 * from a file of earlier results -- a report's Excel export (run by run), a
 * test page's CSV, or any results sheet.
 *
 * Then two views of the list. The overview takes every test type in it and
 * gives each unit's average, min and max over all its points, then the same
 * over all units: how a batch measured, in a few lines a test. Below, one
 * test at a time, point by point: the units on one graph and in one table,
 * against their average, their median, or one unit taken as the reference.
 *
 * Export Excel writes both -- the overview, then a sheet per compared test
 * with its points and a native Excel chart -- through the backend, in the
 * report workbook's style. The graph alone goes out as a PNG, and the point
 * table as CSV, from their own keys.
 */
import { useMemo, useRef, useState } from 'react'
import { Box, Button, ButtonBase, Checkbox, IconButton, MenuItem, Select, Stack, Tooltip, Typography } from '@mui/material'
import { alpha } from '@mui/material/styles'
import DownloadIcon from '@mui/icons-material/DownloadRounded'
import CloseIcon from '@mui/icons-material/CloseRounded'
import DeleteSweepIcon from '@mui/icons-material/DeleteSweepRounded'
import FolderOpenIcon from '@mui/icons-material/FolderOpenRounded'
import UndoIcon from '@mui/icons-material/UndoRounded'
import DescriptionIcon from '@mui/icons-material/DescriptionRounded'
import { useMutation, useQuery } from '@tanstack/react-query'
import { PageHeader } from '../../components/PageHeader'
import { reportsApi, type ReportEntry } from '../../api/reports'
import { saveBlob } from '../../lib/download'
import { useNotify } from '../../context/NotifyContext'
import { usePersistedState } from '../../store/persistent'
import { STORAGE_KEYS } from '../../store/keys'
import { comparison, useComparison, type ComparisonRun } from '../../store/comparisonStore'
import {
  ACTION_W, ChartToolbar, GRID_GAP, KeySpinner, MiniAction, ModalShell, PageBody, SegmentedChoice, Section, TEXT,
  actionSx, useChart,
} from '../../ui'
import { ResultsFloor } from '../../ui/ResultsFloor'
import { ExcelIcon } from '../../ui/ExcelIcon'
import type { TestPageProps } from '../types'
import { compareWorkbook, overview, runLabels, testGroups } from './compareRuns'
import { entryToRun, identify, importedToRun, parseCsvRun, type KnownTable } from './compareImport'
import { SUITE_TESTS } from '../fullRun/catalog'
import { CompareChart, CompareControls, ComparePointTable, CompareRunChips, OverviewTable } from './CompareView'
import { downloadComparePng, useCompare, type CompareMode } from './useCompare'

/** The graph's height: as tall as a results table, so the page reads as
 *  graph over table at a glance. */
const CHART_H = 300
/** The runs list beside the rest, until the page is too narrow for both
 *  (as the Test Sequence's library). */
const LIST_W = 360
const TWO_COL_MIN = 980
/** The scrollbar's lane (theme.ts sets it at 10 px). */
const SCROLLBAR_W = 10

/** "Nov 30": a run's day, where its time would not fit. */
const day = (iso: string) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

const when = (iso: string) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso
    : d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

/**
 * The tables a loaded file can be matched to: the runs already here, then
 * each test's own report table, as its page's Add to report writes it.
 */
function knownTables(runs: ComparisonRun[]): KnownTable[] {
  const out: KnownTable[] = runs.map((r) => ({ columns: r.columns, test: r.test, title: r.title }))
  for (const t of SUITE_TESTS) {
    try {
      const d = t.report(t.resolve(t.fromPage()), [])
      out.push({ columns: d.columns, test: d.test, title: d.title })
    } catch { /* a test whose page has never been opened: matched by a run, if any */ }
  }
  return out
}

export function ComparePage({ protocol, group }: TestPageProps) {
  const notify = useNotify()
  const chart = useChart()
  const runs = useComparison()
  const [fromReport, setFromReport] = useState(false)
  // What Clear took, for one Undo, as the Test Sequence's Clear.
  const [cleared, setCleared] = useState<ComparisonRun[] | null>(null)
  const fileInput = useRef<HTMLInputElement | null>(null)

  const c = useCompare(runs)
  // The value each compared test is read by, so the overview summarises
  // what the comparison below compares.
  const ySlug = useMemo(() => {
    const out: Record<string, number> = {}
    c.tests.forEach((t, k) => { const y = c.picks[String(k)]?.y; if (y != null) out[t.test] = y })
    return out
  }, [c.tests, c.picks])
  const lines = useMemo(() => overview(runs, ySlug), [runs, ySlug])
  const groups = useMemo(() => testGroups(runs), [runs])
  // An overview group's test in the comparison's list, when it has two runs.
  const compareIndexOf = (g: number) => c.tests.findIndex((t) => t.runs[0]?.id === groups[g]?.runs[0]?.id)
  const selectedGroup = c.group ? groups.findIndex((g) => g.runs[0]?.id === c.group?.runs[0]?.id) : null
  const labels = useMemo(() => {
    // Each run named as the comparison names it: its unit, and when a unit
    // has two runs of a test, when each was taken.
    const out = new Map<string, string>()
    for (const g of groups) runLabels(g.runs).forEach((l, i) => out.set(g.runs[i].id, l))
    return out
  }, [groups])

  const load = useMutation({
    mutationFn: async (file: File) => {
      const csv = file.name.toLowerCase().endsWith('.csv')
      const got = csv ? [parseCsvRun(await file.text(), file.name)] : await reportsApi.compareImport(file)
      const known = knownTables(comparison.runs())
      comparison.add(got.map((r) => importedToRun(identify(r, known), `File: ${file.name}`)))
      return { n: got.length, name: file.name }
    },
    onSuccess: ({ n, name }) => notify.success(`${n} run${n === 1 ? '' : 's'} loaded from ${name}`),
    onError: (e: Error) => notify.error(e.message, { title: 'Could not load the file' }),
  })

  const exportXlsx = useMutation({
    mutationFn: () => {
      const picks: Record<number, { y?: number; ref?: number | 'mean' | 'median'; off?: string[] }> = {}
      for (const [k, p] of Object.entries(c.picks)) picks[Number(k)] = { y: p.y, ref: p.ref, off: p.off }
      return reportsApi.compareXlsx(compareWorkbook('Unit comparison', runs, picks))
    },
    onSuccess: async ({ blob, filename }) => {
      if ((await saveBlob(blob, filename)) === 'saved') notify.success(`Saved ${filename}`)
    },
    onError: (e: Error) => notify.error(`Excel export failed: ${e.message}`),
  })

  const units = new Set(runs.map((r) => r.dut.mac || r.dut.nickname).filter(Boolean)).size

  const empty = runs.length === 0
  const selectTest = (g: number) => { const k = compareIndexOf(g); if (k >= 0) c.setTestIdx(k) }
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', flexGrow: 1, minHeight: 0 }}>
      <PageHeader
        protocol={protocol}
        group={group}
        label="Compare Units"
        actions={
          <Tooltip title={empty ? 'Add runs to compare first' : 'The overview, and each compared test with its graph'}>
            <span>
              <Button variant="contained" disabled={empty || exportXlsx.isPending}
                startIcon={exportXlsx.isPending ? <KeySpinner /> : <ExcelIcon />}
                onClick={() => exportXlsx.mutate()} sx={actionSx(ACTION_W.wide)}>
                Export Excel
              </Button>
            </span>
          </Tooltip>
        }
      />

      <PageBody width="fluid" grow>
        <input
          ref={fileInput} type="file" hidden aria-label="Results file"
          accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
          onChange={(e) => {
            const f = e.target.files?.[0]
            // Reset first: the same file again fires no change otherwise.
            e.target.value = ''
            if (f) load.mutate(f)
          }}
        />
        {/* The runs beside what is made of them, as the Test Sequence keeps
            its library beside the sequence: the list is where runs come
            from, the right side what they say. One column on a narrow page,
            which then scrolls as one. */}
        <Box
          sx={{
            flexGrow: 1, minHeight: 0, display: 'grid', gap: `${GRID_GAP}px`, alignItems: 'start',
            gridTemplateColumns: 'minmax(0, 1fr)', overflowY: 'auto',
            [`@container (min-width: ${TWO_COL_MIN}px)`]: {
              gridTemplateColumns: `${LIST_W}px minmax(0, 1fr)`, gridTemplateRows: 'minmax(0, 1fr)', overflowY: 'visible',
            },
          }}
        >
          {/* Still while the right side scrolls: it is the key to the graph's
              colours. Not sticky: that let it slide a few pixels before it
              held. The page's full height, as the Test Sequence's Tests
              panel, so its edges never move as runs come and go; the list
              scrolls inside it, and its footer stays at the bottom. */}
          <Box sx={{
            minWidth: 0,
            [`@container (min-width: ${TWO_COL_MIN}px)`]: {
              alignSelf: 'stretch', height: '100%', display: 'flex', flexDirection: 'column', '& > *': { flexGrow: 1 },
            },
          }}
          >
          <Section
            title="Runs"
            panel
            grow
            action={(
              <Stack direction="row" alignItems="center" spacing={0.25}>
                <Tooltip title="Runs from a product report">
                  <span><MiniAction startIcon={<DescriptionIcon />} onClick={() => setFromReport(true)}>Report</MiniAction></span>
                </Tooltip>
                <Tooltip title="A report's Excel export, a test's CSV, or any results sheet">
                  <span>
                    <MiniAction
                      startIcon={load.isPending ? <KeySpinner /> : <FolderOpenIcon />}
                      disabled={load.isPending}
                      onClick={() => fileInput.current?.click()}
                    >
                      File
                    </MiniAction>
                  </span>
                </Tooltip>
              </Stack>
            )}
          >
            {/* The scroll area keeps its bar's lane in the panel's padding
                (negative margin, as the Test Sequence's library), so the list
                is not narrowed when the bar appears. */}
            <Box sx={{ flexGrow: 1, minHeight: 0, overflowY: 'auto', scrollbarGutter: 'stable', mr: `-${SCROLLBAR_W}px` }}>
              <RunList
                groups={groups}
                labels={labels}
                colorOf={(i) => chart.theme.seriesColor(i)}
                selected={c.group?.runs[0]?.id ?? null}
                onSelect={selectTest}
              />
            </Box>
            {/* What the list holds, and the way to empty it; Undo once, in
                the same place, while it is empty. */}
            <Stack
              direction="row" alignItems="center" justifyContent="space-between"
              sx={{ mt: 1.25, minHeight: 28, flexShrink: 0, pt: 1, borderTop: 1, borderColor: 'divider' }}
            >
              <Typography sx={{ ...TEXT.hint, color: 'text.secondary' }}>
                {empty ? 'No runs yet'
                  : `${runs.length} run${runs.length === 1 ? '' : 's'} · ${units} unit${units === 1 ? '' : 's'}`}
              </Typography>
              {empty && cleared ? (
                <MiniAction startIcon={<UndoIcon />} onClick={() => { comparison.add(cleared); setCleared(null) }}>
                  Undo clear
                </MiniAction>
              ) : (
                <MiniAction tone="destructive" startIcon={<DeleteSweepIcon />} disabled={empty}
                  onClick={() => { setCleared(runs); comparison.clear() }}>
                  Clear
                </MiniAction>
              )}
            </Stack>
          </Section>
          </Box>

          {/* The side that scrolls, on its own, beside the still list. */}
          <Stack
            spacing={`${GRID_GAP}px`}
            sx={{
              minWidth: 0, '& > *': { flexShrink: 0 },
              [`@container (min-width: ${TWO_COL_MIN}px)`]: { height: '100%', overflowY: 'auto', scrollbarGutter: 'stable' },
            }}
          >
            {empty ? (
              <Section title="Compare" panel>
                <Stack spacing={1.25} alignItems="flex-start" sx={{ py: 2.5, maxWidth: 560 }}>
                  <Typography sx={{ fontSize: 17, fontWeight: 650, letterSpacing: '-0.015em', lineHeight: 1.25 }}>
                    Set units side by side
                  </Typography>
                  <Typography sx={{ ...TEXT.label, color: 'text.secondary', lineHeight: 1.5 }}>
                    Use Add to comparison on a test, or add runs from a report or file.
                  </Typography>
                  <Stack direction="row" spacing={1} sx={{ pt: 0.5 }}>
                    <Button variant="outlined" startIcon={<DescriptionIcon />} onClick={() => setFromReport(true)}>
                      Add from report
                    </Button>
                    <Button variant="outlined" startIcon={<FolderOpenIcon />} onClick={() => fileInput.current?.click()}>
                      Load file
                    </Button>
                  </Stack>
                </Stack>
              </Section>
            ) : (
              <>
                <Section title="Overview" panel>
                  <Typography sx={{ ...TEXT.hint, color: 'text.secondary', mb: 1 }}>
                    Each unit's average, min and max over all its points, then all units together. Select a test
                    to compare it below.
                  </Typography>
                  <Box sx={{ maxHeight: 300, display: 'flex' }}>
                    <OverviewTable lines={lines} selected={selectedGroup} onSelect={selectTest} />
                  </Box>
                </Section>

                <Section
                  title={c.group ? c.group.title : 'Compare'}
                  panel
                  action={c.group && (
                    <Stack direction="row" alignItems="center" spacing={1}>
                      <SegmentedChoice<CompareMode>
                        value={c.mode}
                        text
                        options={[{ value: 'values', label: 'Values' }, { value: 'delta', label: 'Difference' }]}
                        onChange={c.setMode}
                      />
                      <ChartToolbar chart={chart} disabled={c.points.length === 0} onDownload={() => downloadComparePng(c, chart)} />
                    </Stack>
                  )}
                >
                  {!c.group ? (
                    <Typography sx={{ ...TEXT.label, color: 'text.secondary' }}>
                      Nothing to compare yet: a test needs two or more runs here, from different units or the same one.
                    </Typography>
                  ) : (
                    <Stack spacing={1.5}>
                      <CompareControls c={c} />
                      <CompareRunChips c={c} chart={chart} />
                      <CompareChart c={c} chart={chart} height={CHART_H} />
                    </Stack>
                  )}
                </Section>

                {/* The points as every page's results: the same card at the
                    same height (ResultsFloor), its export on its heading. */}
                {c.group && (
                  <ResultsFloor>
                    <Section
                      title="Points"
                      panel
                      grow
                      action={(
                        <MiniAction startIcon={<DownloadIcon />} onClick={c.exportCsv} disabled={c.points.length === 0}>
                          Export CSV
                        </MiniAction>
                      )}
                    >
                      <ComparePointTable c={c} chart={chart} />
                    </Section>
                  </ResultsFloor>
                )}
              </>
            )}
          </Stack>
        </Box>
      </PageBody>

      {fromReport && (
        <FromReportDialog
          onClose={() => setFromReport(false)}
          onAdd={(entries, report) => {
            comparison.add(entries.map((e) => entryToRun(e, report)))
            notify.success(`${entries.length} run${entries.length === 1 ? '' : 's'} added from ${report}`)
            setFromReport(false)
          }}
        />
      )}
    </Box>
  )
}

/** A product report's runs, ticked and added: by test, each with its unit
 *  and when it was taken. */
function FromReportDialog({ onClose, onAdd }: {
  onClose: () => void
  onAdd: (entries: ReportEntry[], report: string) => void
}) {
  const [activeId, setActiveId] = usePersistedState<string>(STORAGE_KEYS.activeReport, '')
  const list = useQuery({ queryKey: ['reports'], queryFn: reportsApi.list })
  const products = list.data ?? []
  const selectedId = products.some((p) => p.id === activeId) ? activeId : products[0]?.id ?? ''
  const report = useQuery({
    queryKey: ['report', selectedId], queryFn: () => reportsApi.get(selectedId), enabled: !!selectedId,
  })
  const prod = report.data && report.data.id === selectedId ? report.data : undefined
  const entries = useMemo(() => prod?.entries ?? [], [prod])
  const groups = useMemo(() => testGroups(entries), [entries])
  const [ticked, setTicked] = useState<Set<string> | null>(null)
  // Every run ticked until the operator changes it, and again on another report.
  const on = ticked ?? new Set(entries.map((e) => e.id))
  const toggle = (ids: string[], v: boolean) => {
    const next = new Set(on)
    for (const id of ids) { if (v) next.add(id); else next.delete(id) }
    setTicked(next)
  }
  const picked = entries.filter((e) => on.has(e.id))
  return (
    <ModalShell
      open
      onClose={onClose}
      maxWidth="sm"
      title="Add from report"
      subtitle="Runs to set beside the others"
      footer={{
        secondary: <Button variant="outlined" color="inherit" onClick={onClose}>Cancel</Button>,
        primary: (
          <Button variant="contained" disableElevation disabled={picked.length === 0}
            onClick={() => onAdd(picked, prod?.name ?? 'report')}>
            Add {picked.length || ''} run{picked.length === 1 ? '' : 's'}
          </Button>
        ),
      }}
    >
      <Stack spacing={1.5}>
        <Select
          size="small" value={selectedId} displayEmpty disabled={products.length === 0}
          onChange={(e) => { setActiveId(e.target.value); setTicked(null) }}
          sx={{ fontSize: 14 }}
          renderValue={(v) => products.find((p) => p.id === v)?.name ?? (list.isLoading ? 'Loading…' : 'No report yet')}
        >
          {products.map((p) => <MenuItem key={p.id} value={p.id}>{p.name}</MenuItem>)}
        </Select>
        {entries.length === 0 ? (
          <Typography sx={{ ...TEXT.label, color: 'text.secondary' }}>
            {report.isLoading ? 'Loading…' : 'This report has no runs.'}
          </Typography>
        ) : (
          <Box sx={{ maxHeight: 380, overflow: 'auto', border: 1, borderColor: 'divider', borderRadius: '10px' }}>
            {groups.map((g) => {
              const ids = g.runs.map((r) => r.id)
              const all = ids.every((id) => on.has(id))
              const some = !all && ids.some((id) => on.has(id))
              const names = runLabels(g.runs)
              return (
                <Box key={g.test} sx={{ '& + &': { borderTop: 1, borderColor: 'divider' } }}>
                  <Stack direction="row" alignItems="center" sx={{ px: 0.5, bgcolor: 'action.hover' }}>
                    <Checkbox size="small" checked={all} indeterminate={some} onChange={(e) => toggle(ids, e.target.checked)}
                      inputProps={{ 'aria-label': `All ${g.title} runs` }} />
                    <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{g.title}</Typography>
                    <Typography sx={{ ...TEXT.hint, color: 'text.secondary', ml: 1 }}>{g.runs.length} run{g.runs.length === 1 ? '' : 's'}</Typography>
                  </Stack>
                  {g.runs.map((r, i) => (
                    <Stack key={r.id} direction="row" alignItems="center" sx={{ pl: 3, pr: 1.5 }}>
                      <Checkbox size="small" checked={on.has(r.id)} onChange={(e) => toggle([r.id], e.target.checked)}
                        inputProps={{ 'aria-label': `${names[i]} ${g.title}` }} />
                      <Typography sx={{ fontSize: 13, flexGrow: 1 }}>{names[i]}</Typography>
                      <Typography sx={{ ...TEXT.hint, color: 'text.secondary' }}>
                        {r.rows.length} points · {when(r.added_at)}
                      </Typography>
                    </Stack>
                  ))}
                </Box>
              )
            })}
          </Box>
        )}
      </Stack>
    </ModalShell>
  )
}

/**
 * The runs, by test: each its unit, with where it came from, its points and
 * when on a second line, and the colour its line has on the graph. A test's
 * heading compares it; a run's × takes it out of the comparison.
 */
function RunList({ groups, labels, colorOf, selected, onSelect }: {
  groups: Array<{ test: string; title: string; runs: ReportEntry[] }>
  labels: Map<string, string>
  colorOf: (i: number) => string
  /** The first run of the test compared, which marks its group. */
  selected: string | null
  onSelect: (group: number) => void
}) {
  // Empty, the footer under it says so ("No runs yet").
  if (groups.length === 0) return null
  return (
    <Stack spacing={1}>
      {groups.map((g, gi) => {
        const on = g.runs[0]?.id === selected
        const one = g.runs.length < 2
        return (
          <Box key={g.test} sx={(t) => ({
            borderRadius: '10px', overflow: 'hidden',
            border: `1px solid ${on ? alpha(t.palette.primary.main, 0.4) : t.palette.divider}`,
            transition: 'border-color .15s',
          })}
          >
            <ButtonBase
              onClick={() => onSelect(gi)}
              disabled={one}
              aria-pressed={on}
              sx={(t) => ({
                width: '100%', display: 'flex', justifyContent: 'space-between', gap: 1, px: 1.25, py: 0.75,
                textAlign: 'left',
                bgcolor: on ? alpha(t.palette.primary.main, t.palette.mode === 'light' ? 0.07 : 0.14) : alpha(t.palette.text.primary, 0.03),
                transition: 'background-color .15s',
                '&:hover': { bgcolor: alpha(t.palette.primary.main, t.palette.mode === 'light' ? 0.09 : 0.17) },
                '&.Mui-disabled': { color: 'inherit' },
                '&.Mui-focusVisible': { outline: `2px solid ${t.palette.primary.main}`, outlineOffset: -2 },
              })}
            >
              <Typography noWrap sx={{ fontSize: 13, fontWeight: 600, letterSpacing: '-0.005em', color: on ? 'primary.main' : 'text.primary' }}>
                {g.title}
              </Typography>
              <Typography noWrap sx={{ ...TEXT.hint, color: 'text.secondary', flexShrink: 0 }}>
                {one ? '1 run' : `${g.runs.length} runs`}
              </Typography>
            </ButtonBase>
            {g.runs.map((r, i) => (
              <Stack
                key={r.id}
                direction="row"
                alignItems="center"
                spacing={1}
                sx={{
                  pl: 1.25, pr: 0.5, py: 0.6, borderTop: 1, borderColor: 'divider',
                  '& .remove': { opacity: 0.4, transition: 'opacity .15s' },
                  '&:hover .remove, & .remove:focus-visible': { opacity: 1 },
                }}
              >
                {/* Its line's colour on the graph; none for a test with one run. */}
                <Box sx={{ width: 8, height: 8, borderRadius: '50%', flexShrink: 0, bgcolor: one ? 'action.disabled' : colorOf(i) }} />
                <Box sx={{ minWidth: 0, flexGrow: 1 }}>
                  <Typography noWrap sx={{ fontSize: 13, fontWeight: 500, lineHeight: 1.35 }}>
                    {labels.get(r.id) ?? r.dut.nickname ?? r.dut.mac ?? 'Unknown unit'}
                  </Typography>
                  {/* Where it came from and the day; the rest on hover. */}
                  <Typography
                    noWrap
                    title={[(r as ComparisonRun).source, `${r.rows.length} points`, when(r.added_at)].filter(Boolean).join(' · ')}
                    sx={{ fontSize: 12, color: 'text.secondary', lineHeight: 1.35 }}
                  >
                    {[(r as ComparisonRun).source, day(r.added_at)].filter(Boolean).join(' · ')}
                  </Typography>
                </Box>
                <Tooltip title="Take out of the comparison">
                  <IconButton className="remove" size="small" aria-label="Remove run" onClick={() => comparison.remove(r.id)}>
                    <CloseIcon sx={{ fontSize: 16 }} />
                  </IconButton>
                </Tooltip>
              </Stack>
            ))}
          </Box>
        )
      })}
    </Stack>
  )
}
