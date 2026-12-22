/**
 * An Occupied BW page for a radio whose signals its Modulated panel edits
 * (LTE, BLE): that editor for the rows, the limits and capture beside the
 * trace, and the results. Laid out as LoRa's (loraObw/ObwPanel.tsx).
 *
 * As a Test Sequence step's editor (`editor`), only the rows or the limits,
 * by tab, as every other step shows.
 */
import { useMemo, useReducer, useState, type ReactNode } from 'react'
import { Box, Stack, TableCell, TableRow, Typography } from '@mui/material'
import { alpha } from '@mui/material/styles'
import { useConnection } from '../../context/ConnectionContext'
import { formatDuration } from '../../lib/async'
import { downloadCsv as saveCsv, exportName } from '../../lib/download'
import { fmt } from '../../lib/format'
import type { RadioObwFields as Fields } from '../../store/radioObwStores'
import { useSnapshotState } from '../../store/useSnapshotState'
import { FAIL_ROW_SX, GRID_GAP, HeadCell, NUM_CELL_SX, Section, TEXT, VerdictMark } from '../../ui'
import { ResultsCard } from '../engine/AutomationKit'
import { BODY_ROW_SX, SweepActionsSlot } from '../engine/automationLayout'
import { wireStep, type SweepSettingsStore } from '../engine/sweepTest'
import { useAutomationRun, type AutomationControls } from '../engine/useAutomationRun'
import { useInstrumentPreflight } from '../engine/useInstrumentPreflight'
import { ObwTraceChart } from '../loraObw/ObwTraceChart'
import { useObwLive } from '../loraObw/useObwLive'
import type { RadioObwItem, RadioObwRaw, RadioObwRow, RadioObwTest } from './makeObwTest'
import { RadioObwFields } from './RadioObwFields'

interface Props<Raw extends object, R, Item, Signal extends object> {
  test: RadioObwTest<Raw, R, Item, Signal>
  store: SweepSettingsStore<RadioObwRaw<Raw> & { results?: unknown[] }>
  /** What the radio reads from outside its stored rows (the channel unit,
   *  LTE's bands), laid over the stored settings when they are resolved. */
  extraRaw?: Partial<Raw>
  /** The radio's Modulated panel as an editor of these settings' rows. */
  renderEditor: (store: SweepSettingsStore<Raw>) => ReactNode
  parseCsv?: (text: string) => Array<RadioObwRow<Signal>>
  /** After a run: the radio's own tidy-up, as its Modulated panel does. */
  onEnd?: () => void
  /** Beside the plan's own problems: the radio is not ready. */
  blocked?: boolean
  onControlsChange?: (c: AutomationControls) => void
  editor?: boolean
  editorView?: 'sweep' | 'measure'
}

const kHz = (hz: number | null, d = 1) => fmt(hz == null ? null : hz / 1000, d)
const CUT = { fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } as const

export function RadioObwPanel<Raw extends object, R, Item, Signal extends object>({
  test, store, extraRaw, renderEditor, parseCsv, onEnd, blocked = false, onControlsChange, editor = false, editorView = 'sweep',
}: Props<Raw, R, Item, Signal>) {
  type Row = RadioObwRow<Signal>
  const { status: bleStatus } = useConnection()
  // The radio's editor writes into the store and persists; this page has to
  // see each change too (the plan, the point count, Run's readiness).
  const [, bump] = useReducer((n: number) => n + 1, 0)
  const inner = useMemo<SweepSettingsStore<Raw>>(() => ({
    snap: () => store.snap() as Raw,
    persist: () => { store.persist(); bump() },
  }), [store])
  const [obw, setObw] = useSnapshotState<Fields>(
    () => ({ ...test.defaults, ...store.snap().obw }),
    (v) => { store.snap().obw = v; inner.persist() },
  )
  const settings = { ...test.resolve({ ...store.snap(), ...extraRaw } as RadioObwRaw<Raw>), obw }
  const plan = test.plan(settings)
  const problem = test.problem(settings)
  const plannedMs = test.estimateMs(settings, plan)
  const preflight = useInstrumentPreflight(test.instruments(settings))
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  /** The results row the chart shows; null follows the newest. */
  const [picked, setPicked] = useState<number | null>(null)
  const runId = `run:${test.id}`

  const run = useAutomationRun<RadioObwItem<Item>, Row>({
    reporterName: test.label,
    live: { id: runId, detail: test.label, pageId: test.id },
    loadResults: () => (editor ? [] : (store.snap().results as Row[] | undefined) ?? []),
    saveResults: (v) => { if (!editor) { store.snap().results = v; store.persist() } },
    plan,
    freqMhz: test.freqMhz,
    plannedMs,
    ready: problem == null && !blocked,
    preflight,
    wire: () => wireStep(test, settings),
    onStart: () => setPicked(null),
    passive: editor,
    onEnd,
    refuse: () => (editor ? 'these are a Test Sequence step’s settings' : null),
    parseCsv: parseCsv ?? (() => { throw new Error('Import is not available here') }),
    onControlsChange,
  })
  const { results, running } = run
  // While a point holds, its trace as the analyzer has it now.
  const live = useObwLive<Row>(running && !editor, runId)

  if (editor) {
    return editorView === 'sweep'
      ? <>{renderEditor(inner)}</>
      : <RadioObwFields value={obw} onChange={setObw} disabled={running} compact />
  }

  const shownIdx = picked != null && picked < results.length ? picked : results.length - 1
  const shown = live ? live.row : shownIdx >= 0 ? results[shownIdx] : null

  const renderRow = (r: Row, i: number) => (
    <TableRow
      hover
      onClick={() => setPicked(i)}
      sx={[
        BODY_ROW_SX, { cursor: 'pointer' }, r.verdict === 'fail' && FAIL_ROW_SX,
        i === shownIdx && ((th) => ({ '& > td': { bgcolor: alpha(th.palette.primary.main, 0.08) } })),
      ]}
      aria-selected={i === shownIdx}
    >
      <TableCell sx={NUM_CELL_SX}>{i + 1}</TableCell>
      {test.tableColumns.map((c) => <TableCell key={c.label} sx={NUM_CELL_SX}>{c.cell(r)}</TableCell>)}
      <TableCell sx={NUM_CELL_SX}>{kHz(r.obw_hz)}</TableCell>
      <TableCell sx={NUM_CELL_SX}>
        <Box component="span" sx={{ color: 'text.secondary' }}>{r.x_db} dB · </Box>{kHz(r.xdb_hz)}
      </TableCell>
      <TableCell><VerdictMark verdict={r.verdict} /></TableCell>
      <TableCell sx={NUM_CELL_SX}>{fmt(r.peak_dbm, 1)}</TableCell>
      <TableCell sx={CUT} title={r.limit_label}>{r.limit_label}</TableCell>
      <TableCell sx={CUT} title={r.error ?? r.note}>
        {r.error
          ? <Box component="span" sx={{ color: 'error.main' }}>{r.error}</Box>
          : r.note
            ? <Box component="span" sx={{ color: r.verdict === 'fail' ? 'error.main' : 'warning.main' }}>{r.note}</Box>
            : r.ok ? <Box component="span" sx={{ color: 'text.secondary' }}>ok</Box> : ''}
      </TableCell>
    </TableRow>
  )

  return (
    <Stack spacing={`${GRID_GAP}px`} sx={{ flexGrow: 1, minHeight: 0 }}>
      <Section
        title="Sweep"
        panel
        action={
          <Stack direction="row" alignItems="center" spacing={1.5}>
            <Typography sx={{ ...TEXT.micro, color: 'text.secondary', whiteSpace: 'nowrap' }}>
              {plan.length > 0 ? `≈ ${formatDuration(plannedMs)}` : ''}
            </Typography>
            {/* The editor's keys (points, settle, unit, Add), on the card's
                heading as on a Test Sequence step's tab row. */}
            <Box ref={setSlot} sx={{ display: 'flex', alignItems: 'center' }} />
          </Stack>
        }
      >
        <SweepActionsSlot.Provider value={slot}>
          {/* The editor has no run of its own to lock it, so it is held here
              while this page's run uses its settings. */}
          <Box inert={running || undefined} sx={{ opacity: running ? 0.6 : 1, transition: 'opacity .15s' }}>
            {renderEditor(inner)}
          </Box>
        </SweepActionsSlot.Provider>
      </Section>

      <Box
        sx={{
          display: 'grid', gap: `${GRID_GAP}px`, alignItems: 'stretch',
          gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 3fr) minmax(0, 7fr)' },
        }}
      >
        <Stack sx={{ minWidth: 0, display: 'flex' }}>
          <Section
            title="Measure"
            panel
            grow
            action={(
              <Typography noWrap title={problem ?? undefined} sx={{ ...TEXT.micro, color: 'error.main', minWidth: 0 }}>
                {problem ? `Cannot run: ${problem}` : ''}
              </Typography>
            )}
          >
            <RadioObwFields value={obw} onChange={setObw} disabled={running} />
          </Section>
        </Stack>
        <Section title="Trace" panel>
          <ObwTraceChart
            row={shown}
            signal={shown ? test.signalText(shown) : undefined}
            live={live ? `Live · ${live.held_s.toFixed(1)} / ${live.hold_s.toFixed(1)} s` : running ? 'Live · waiting for the hold' : undefined}
          />
        </Section>
      </Box>

      <Box sx={{ display: 'flex', flexDirection: 'column' }}>
        <ResultsCard
          guard={run.guard}
          results={results}
          running={running}
          totalPoints={run.totalPoints}
          onExport={() => {
            const mac = bleStatus?.address ?? null
            const { header, body } = test.csv(results)
            void saveCsv(header, body, exportName(test.report(settings, []).test, mac, 'csv'), { test: test.label, dut_mac: mac })
          }}
          report={() => test.report(settings, results)}
          onImport={(f) => void run.importFile(f)}
          onClear={() => { run.replaceResults([]); setPicked(null) }}
          // The verdict beside the widths it is of: at the far end, past the
          // limit and the note, a narrow window scrolled it out of sight.
          minWidth={36 + 92 + 138 + 84 + 92 + 170 + 140 + test.tableColumns.reduce((w, c) => w + c.width, 0)}
          colWidths={[36, ...test.tableColumns.map((c) => c.width), 92, 138, 84, 92, 170, 'auto']}
          heads={<>
            <HeadCell label="#" numeric />
            {test.tableColumns.map((c) => <HeadCell key={c.label} label={c.label} unit={c.unit} numeric />)}
            <HeadCell label="OBW" unit="kHz" numeric />
            <HeadCell label="x dB BW" unit="kHz" numeric />
            <HeadCell label="Verdict" />
            <HeadCell label="Peak" unit="dBm" numeric />
            <HeadCell label="Limit" />
            <HeadCell label="Note" />
          </>}
          renderRow={renderRow}
        />
      </Box>
      {preflight.dialog}
    </Stack>
  )
}
