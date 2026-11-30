import ReplayIcon from '@mui/icons-material/ReplayRounded'
import { ResultsFloor } from '../../ui/ResultsFloor'
import PasteIcon from '@mui/icons-material/ContentPasteRounded'
import { PasteTableSheet } from './PasteTableSheet'
import { RemeasureSheet } from './RemeasureSheet'
import { remeasureBlocks, tabOf, type SweepConfigPoint } from './remeasure'
import { PowerSourceFields } from '../../components/PowerSourceFields'
import { SPECTRUM_DETECTORS, khzToHz, type PowerSourceState } from '../../lib/powerSource'
import { useEffect, useMemo, useRef, useState } from 'react'
import { DEFAULT_SETTLE_MS, MIN_SETTLE_MS, clampSettleMs } from '../../lib/settle'
import {
  Box, Button, ButtonBase, Divider, FormControlLabel, MenuItem, Stack, Switch, Tooltip, Typography,
} from '@mui/material'
import AddIcon from '@mui/icons-material/AddRounded'
import DownloadIcon from '@mui/icons-material/DownloadRounded'
import ShowChartIcon from '@mui/icons-material/ShowChartRounded'
import DeleteSweepIcon from '@mui/icons-material/DeleteSweepRounded'
import UploadFileIcon from '@mui/icons-material/UploadFileRounded'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { tests } from '../../api/tests'
import { PageHeader } from '../../components/PageHeader'
import { LabeledField } from '../../components/LabeledField'
import { TopProgress } from '../../components/TopProgress'
import { usePublishLiveOutput } from '../../context/liveOutput'
import { formatDuration } from '../../lib/async'
import { estimateRunMs } from '../../lib/eta'
import { RunTiming } from '../../ui/RunTiming'
import { MeasurementCard } from '../../components/MeasurementCard'
import { useInstruments, type InstrumentId } from '../../context/InstrumentsContext'
import { persistPowerSweepPage, powerSweepPageSnapshot } from '../../store'
import { usePathLoss } from '../../context/PathLossContext'
import { useNotify } from '../../context/NotifyContext'
import { saveBlob } from '../../lib/download'
import { range } from '../../lib/numericList'
import {
  CONTROL_H, FieldGrid, KeySpinner, MONO, MeasureOptions, MiniAction, PageBody,
  ACTION_W, RunControls, Section, TEXT, TwoCol, actionSx, focusRingOf,
} from '../../ui'
import type { PowerSource, ResultRow, StartRequest, SweepBlock } from '../../types/models'
import type { TestPageProps } from '../types'
import { useChatSource } from '../../context/ChatContext'
import { mA, statusOf } from '../../lib/chatRows'
import { comboLabel } from './bestSettings'
import { SweepResultsModal } from './LazySweepResultsModal'
import { SweepResultsTable } from './SweepResultsTable'
import { useBackendRun } from '../engine/useBackendRun'
import { useInstrumentPreflight } from '../engine/useInstrumentPreflight'
import { useRunReporter } from '../engine/useRunReporter'
import { usePowerSourceGate } from '../engine/usePowerSourceGate'
import { RANGE_ROW_HEIGHT, RangeRow } from './RangeRow'
import { RangeEditorModal } from './RangeEditorModal'
import {
  blockSteps, newBlock, spanLabel, toWire, totalSteps as blocksTotalSteps,
  type BlockDraft,
} from './blocks'

/**
 * Per-step cost on top of the settle, for the pre-run estimate: the CW command
 * over BLE plus one power and two analyzer reads (see `_measure_step` in
 * backend/sweep/runner.py, which logs the split). A rough figure -- once the
 * run is going, the remaining time follows the measured rate instead.
 */
const SWEEP_STEP_OVERHEAD_MS = 400

/**
 * Sweep bounds. Must match HP_MAX_RANGE / PA_DC_RANGE / POWER_RANGE in
 * backend/sweep/models.py, which rejects anything outside them before the run
 * starts. All three are 1-based: a 0 on any axis hangs the DUT rather than
 * being refused by it.
 */
const RANGES = {
  power: { min: 1, max: 22 },
  duty: { min: 1, max: 4 },
  hp: { min: 1, max: 7 },
}

/** The range list shows this many rows before it scrolls.
 *
 *  Row height is fixed rather than left to the content so the cap is exact:
 *  derived from padding it would clip the third row by a pixel or two, which
 *  looks like a bug rather than a limit. */
// 48, the sliders' row height: two of these, their gap and Add range then
// make exactly the three slider rows, so the card fits either mode snugly.
const RANGE_ROW_H = RANGE_ROW_HEIGHT
const RANGE_ROW_GAP = 8
// Two, then the list scrolls: at three the card stood well over the
// settings beside it, empty under a one-range plan.
const RANGE_ROWS_VISIBLE = 2
const RANGE_LIST_H = RANGE_ROWS_VISIBLE * RANGE_ROW_H + (RANGE_ROWS_VISIBLE - 1) * RANGE_ROW_GAP

/** The ranges card body: one height for both modes -- the three slider
 *  rows, which sit on hairlines with no gap between them, and which the
 *  advanced list plus its Add key is sized to match. Left to the content,
 *  switching Advanced on or adding a range changed the card's height and,
 *  through the stretched row it shares, moved the results under it. Two
 *  grid gaps it once added for the sliders were never there: they left an
 *  empty strip under the third row. */
const RANGES_BODY_H = Math.max(
  3 * RANGE_ROW_HEIGHT,
  RANGE_LIST_H + RANGE_ROW_GAP + CONTROL_H.sm,
)

/**
 * A stored span endpoint, or the default when it no longer fits.
 *
 * A value saved before a bound tightened would otherwise be restored into a
 * plan the backend refuses before the run starts.
 */
function restoredSpan(v: unknown, b: { min: number; max: number }, fallback: number): number {
  return typeof v === 'number' && Number.isInteger(v) && v >= b.min && v <= b.max ? v : fallback
}

/**
 * The stored advanced range list, re-issued fresh ids.
 *
 * newBlock numbers ids from a module counter that restarts at zero on load, so
 * stored ids would collide with the next block added and shuffle React keys.
 */
function restoredBlocks(stored: BlockDraft[] | undefined): BlockDraft[] {
  if (!Array.isArray(stored)) return []
  return stored
    .filter((b) => b != null
      && restoredSpan(b.powerLo, RANGES.power, -1) !== -1 && restoredSpan(b.powerHi, RANGES.power, -1) !== -1
      && restoredSpan(b.dutyLo, RANGES.duty, -1) !== -1 && restoredSpan(b.dutyHi, RANGES.duty, -1) !== -1
      && restoredSpan(b.hpLo, RANGES.hp, -1) !== -1 && restoredSpan(b.hpHi, RANGES.hp, -1) !== -1)
    // A stored PA mode outside 0-2 would be refused by the backend; drop it
    // and the range runs at the run's mode.
    .map((b) => {
      const { paMode, ...rest } = newBlock(RANGES, b)
      return paMode === 0 || paMode === 1 || paMode === 2 ? { ...rest, paMode } : rest
    })
}

/** What a remeasure changes about a run: its plan, its PA mode, and the
 *  record of what it picked (see RemeasureSheet). */
interface RunOverride {
  blocks: SweepBlock[]
  paMode: number
  remeasure: { from_dbm: number; to_dbm: number; source: string }
}

const PA_MODES = [
  { value: 0, label: 'Off' },
  { value: 1, label: 'On' },
  { value: 2, label: 'Auto' },
]

export function PowerSweepPage({ protocol, group, active }: TestPageProps) {
  const qc = useQueryClient()
  const { instruments } = useInstruments()
  const { lossAt } = usePathLoss()
  const notify = useNotify()
  const reporter = useRunReporter('Mode Sweep', 'Sweep', 'steps')
  const hasBackend = protocol === 'LoRa'

  // Restored from the page store; see restoredSpan for why each is checked.
  const snap = powerSweepPageSnapshot
  // Off, the analyzer is neither preflighted nor opened by the run, so a
  // power-only sweep works on a bench without one.
  const [measureCurrent, setMeasureCurrent] = useState(() => snap.measureCurrent ?? true)
  const [powerSource, setPowerSource] = useState<PowerSource>(
    () => (snap.powerSource === 'spectrum' ? 'spectrum' : 'sensor'),
  )
  // Typed as text in kHz and parsed on Run, as the other number fields are.
  const [specSpanKhz, setSpecSpanKhz] = useState(() => snap.specSpanKhz ?? '1000')
  const [specRbwKhz, setSpecRbwKhz] = useState(() => snap.specRbwKhz ?? '100')
  const [specVbwKhz, setSpecVbwKhz] = useState(() => snap.specVbwKhz ?? '300')
  const [specDetector, setSpecDetector] = useState(
    () => ((SPECTRUM_DETECTORS as readonly string[]).includes(snap.specDetector ?? '') ? snap.specDetector as string : 'POS'),
  )
  const spectrum = powerSource === 'spectrum'
  // The shared Power from control (as on every page that measures power)
  // over this page's own saved fields, which stay as they were so a saved
  // page and the request it sends are unchanged.
  const powerSrc: PowerSourceState = {
    source: powerSource, spanKhz: specSpanKhz, rbwKhz: specRbwKhz, vbwKhz: specVbwKhz, detector: specDetector,
  }
  const setPowerSrc = (p: PowerSourceState) => {
    setPowerSource(p.source)
    setSpecSpanKhz(p.spanKhz)
    setSpecRbwKhz(p.rbwKhz)
    setSpecVbwKhz(p.vbwKhz)
    setSpecDetector(p.detector)
  }
  const specSpanHz = khzToHz(specSpanKhz)
  const specRbwHz = khzToHz(specRbwKhz)
  const specVbwHz = khzToHz(specVbwKhz)
  const specValid = !spectrum || (specSpanHz != null && specRbwHz != null && specVbwHz != null)
  const required: InstrumentId[] = [
    spectrum ? 'spectrum' : 'power-sensor',
    ...(measureCurrent ? ['dc-analyzer' as const] : []),
  ]
  const preflight = useInstrumentPreflight(required)
  const [freqMhz, setFreqMhz] = useState(() => snap.freqMhz ?? '902.3')
  const [powerLo, setPowerLo] = useState(() => restoredSpan(snap.powerLo, RANGES.power, RANGES.power.min))
  const [powerHi, setPowerHi] = useState(() => restoredSpan(snap.powerHi, RANGES.power, RANGES.power.max))
  const [dutyLo, setDutyLo] = useState(() => restoredSpan(snap.dutyLo, RANGES.duty, RANGES.duty.min))
  const [dutyHi, setDutyHi] = useState(() => restoredSpan(snap.dutyHi, RANGES.duty, RANGES.duty.max))
  const [hpLo, setHpLo] = useState(() => restoredSpan(snap.hpLo, RANGES.hp, RANGES.hp.min))
  const [hpHi, setHpHi] = useState(() => restoredSpan(snap.hpHi, RANGES.hp, RANGES.hp.max))
  // Empty means the simple form above is in force. Non-empty supersedes it
  // entirely -- the two are alternatives, not layers, and showing both as
  // editable would leave it ambiguous which one the run used.
  const [advBlocks, setAdvBlocks] = useState<BlockDraft[]>(() => restoredBlocks(snap.advBlocks))
  // Which row the editor is on: a BlockDraft to edit it, null to add one,
  // undefined for closed. Three states rather than a boolean plus an index,
  // so "adding" cannot be confused with "editing row 0".
  const [editing, setEditing] = useState<BlockDraft | null | undefined>(undefined)
  const [pasteAnchor, setPasteAnchor] = useState<HTMLElement | null>(null)
  const advanced = advBlocks.length > 0

  const editIndex = editing ? advBlocks.findIndex((b) => b.id === editing.id) : -1

  /** Seeded from the simple form so switching modes keeps the current plan. */
  const enableAdvanced = () => setAdvBlocks([{
    ...newBlock(RANGES), powerLo, powerHi, dutyLo, dutyHi, hpLo, hpHi,
  }])
  const [settle, setSettle] = useState(
    () => (snap.settleMs == null ? DEFAULT_SETTLE_MS : clampSettleMs(snap.settleMs)),
  )
  const [paMode, setPaMode] = useState(
    () => (PA_MODES.some((m) => m.value === snap.paMode) ? snap.paMode as number : 0),
  )
  // The run configuration only -- results and running state live in the
  // backend's run status, not here.
  useEffect(() => {
    Object.assign(powerSweepPageSnapshot, {
      freqMhz, powerLo, powerHi, dutyLo, dutyHi, hpLo, hpHi, advBlocks, settleMs: settle, paMode,
      measureCurrent, powerSource, specSpanKhz, specRbwKhz, specVbwKhz, specDetector,
    })
    persistPowerSweepPage()
  }, [freqMhz, powerLo, powerHi, dutyLo, dutyHi, hpLo, hpHi, advBlocks, settle, paMode, measureCurrent,
    powerSource, specSpanKhz, specRbwKhz, specVbwKhz, specDetector])
  const [graphOpen, setGraphOpen] = useState(false)
  // Rows read from a workbook instead of from this backend's run. Kept in
  // page state rather than pushed into the runner: an imported file is
  // someone else's finished sweep, and loading it into the run would make
  // the status line, Export and Clear all describe something that did not
  // happen here. The file itself is kept for Export, which re-renders it.
  const [imported, setImported] = useState<
    { rows: ResultRow[]; name: string; file: File } | null
  >(null)
  const fileInput = useRef<HTMLInputElement | null>(null)

  // The sweep loop lives in the backend; the page starts it, polls it and
  // reports its transitions. Polling stops as soon as the run leaves 'running'.
  const statusQ = useQuery({
    queryKey: ['test-status', protocol],
    queryFn: tests.status,
    refetchInterval: (q) => (q.state.data?.state === 'running' ? 500 : false),
    enabled: hasBackend,
  })

  // One frequency per sweep, so the correction is decided once here.
  const loss = lossAt(Number(freqMhz))
  const pathLossDb = loss.db

  const totalSteps = advanced
    ? blocksTotalSteps(advBlocks)
    : Math.max(0, Math.abs(powerHi - powerLo) + 1) *
      Math.max(0, Math.abs(dutyHi - dutyLo) + 1) *
      Math.max(0, Math.abs(hpHi - hpLo) + 1)

  useBackendRun({
    state: statusQ.data?.state,
    completed: statusQ.data?.completed ?? 0,
    total: statusQ.data?.total ?? 0,
    error: statusQ.data?.error,
    reporter,
  })

  // A remeasure runs through the same path as Run sweep, with its own plan:
  // the configurations picked by measured power, one step each.
  const run = useMutation({
    mutationFn: (over: RunOverride | void) => {
      if (!hasBackend) {
        reporter.note(`${protocol} Mode Sweep: not available for this radio yet`, 'warn')
        return Promise.resolve(null)
      }
      const ps = instruments['power-sensor']
      const dc = instruments['dc-analyzer']
      const sa = instruments.spectrum
      const req: StartRequest = {
        config: {
          freq_hz: Math.round(Number(freqMhz) * 1_000_000),
          // The flat lists still travel: a backend that predates blocks
          // reads them, and one that knows about blocks ignores them when
          // `blocks` is non-empty. See SweepConfig.effective_blocks.
          power_values: range(powerLo, powerHi),
          duty_values: range(dutyLo, dutyHi),
          hp_values: range(hpLo, hpHi),
          ...(over ? { blocks: over.blocks } : advanced ? { blocks: advBlocks.map(toWire) } : {}),
          // Clamped again here: the field may still hold a typed-but-unblurred
          // value, and the backend rejects anything under the floor outright.
          settle_ms: clampSettleMs(settle),
          cmd_timeout_s: 5,
          pa_mode: over ? over.paMode : paMode,
          path_loss_db: pathLossDb,
          ...(over ? { remeasure: over.remeasure } : {}),
          measure_current: measureCurrent,
          power_source: powerSource,
          ...(spectrum ? {
            spectrum: {
              // Run is disabled until all three parse, so these are set.
              span_hz: specSpanHz as number,
              rbw_hz: specRbwHz as number,
              vbw_hz: specVbwHz as number,
              detector: specDetector,
            },
          } : {}),
        },
        power_sensor_serial: ps.address.trim() || null,
        spectrum_address: sa.address.trim() || null,
        dc_analyzer_resource: dc.address.trim() || null,
        dc_analyzer_channel: dc.channel ?? 1,
      }
      if (!loss.calibrated) {
        reporter.note(
          `path loss not calibrated at ${freqMhz} MHz, so the default `
          + `${pathLossDb} dB is used. Measured power will be off by the difference.`,
          'warn',
        )
      }
      return tests.run(req)
    },
    onSuccess: () => {
      // A run started over an open file would otherwise fill in behind it,
      // unseen, while the table kept showing the file.
      setImported(null)
      return qc.invalidateQueries({ queryKey: ['test-status'] })
    },
    onError: (e: Error) => reporter.failed(e.message),
  })

  const cancel = useMutation({
    mutationFn: () => (hasBackend ? tests.cancel() : Promise.resolve(null)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['test-status'] }),
    onError: (e: Error) => reporter.note(`Stop failed: ${e.message}`, 'error'),
  })

  // With a file open, Clear closes it and leaves the backend's run alone: the
  // file is what the operator is looking at, and wiping a run they cannot see
  // is not what the button promises.
  const closeImported = () => {
    if (!imported) return
    reporter.note(`Closed ${imported.name}`)
    setImported(null)
  }

  const clearResults = useMutation({
    mutationFn: () => (hasBackend ? tests.clear() : Promise.resolve(null)),
    onSuccess: () => {
      // Both queries key off the run: status decides whether results are
      // fetched at all, so refresh it first or the table reappears.
      void qc.invalidateQueries({ queryKey: ['test-status'] })
      void qc.invalidateQueries({ queryKey: ['test-results'] })
    },
    onError: (e: Error) => reporter.note(`Clear failed: ${e.message}`, 'error'),
  })

  const importXlsx = useMutation({
    mutationFn: (file: File) => tests.importXlsx(file).then((r) => ({ rows: r, file })),
    onSuccess: ({ rows: r, file }) => {
      const name = file.name
      setImported({ rows: r, name, file })
      reporter.note(`Imported ${r.length} rows from ${name}`)
    },
    onError: (e: Error) => reporter.note(`Import failed: ${e.message}`, 'error'),
  })

  // An open file is re-rendered from the file, not from the backend's rows, so
  // Export hands back what is on screen. Saved under the file's own name: it
  // is the same run, only laid out with the current sheets.
  const exportXlsx = useMutation({
    mutationFn: () => (imported
      ? tests.reexportXlsx(imported.file).then((r) => ({ ...r, filename: imported.name }))
      : tests.exportXlsx()),
    onSuccess: async ({ blob, filename }) => {
      // Reported only once it is actually written: the operator can dismiss
      // the save dialog, and "Exported" for a file that was never saved sends
      // them looking for it.
      const outcome = await saveBlob(blob, filename)
      if (outcome === 'saved') reporter.note(`Exported ${filename}`)
    },
    onError: (e: Error) => reporter.note(`Export failed: ${e.message}`, 'error'),
  })

  // Says the table is a file rather than this backend's run. Gated on `active`
  // because every page stays mounted, so an ungated notice would follow the
  // operator onto pages that have nothing to do with it.
  useEffect(() => {
    notify.notice(
      'sweep-imported',
      'info',
      active && imported
        ? `${imported.name}: ${imported.rows.length} rows imported from a file, not a run made here`
        : null,
      'Viewing a file',
    )
  }, [notify, active, imported])

  const status = statusQ.data
  const running = status?.state === 'running'
  const hasSweep = status?.state != null && status.state !== 'idle'
  const stopping = cancel.isPending || (running && cancel.isSuccess)
  const total = status?.total ?? 0
  const completed = status?.completed ?? 0
  // Clamped as the run will clamp it, so the estimate is for what is sent.
  const estimatedRunMs = estimateRunMs(totalSteps, clampSettleMs(settle) + SWEEP_STEP_OVERHEAD_MS)
  // The backend's clock (epoch seconds), so the elapsed time is still right
  // after a reload part-way through a run.
  const runStartedMs = status?.started_at != null ? status.started_at * 1000 : null
  // A "Run" pill in the top bar, visible from every page while the sweep is
  // going. Fed by the status poll this page already runs.
  usePublishLiveOutput('run:power-sweep', running ? {
    kind: 'run',
    label: 'Run',
    detail: `Mode Sweep ${completed}/${total}`,
    pageId: 'power-sweep',
  } : null)

  // The sweep's one frequency goes to the preflight, so an uncalibrated one
  // is asked about before the run rather than noted once it is under way.
  const preflightOpts = { freqsMhz: [Number(freqMhz)] }
  const onRun = async () => {
    if (hasBackend && !(await preflight.run(preflightOpts))) {
      reporter.note(`Run cancelled: ${preflight.cancelNote()}`, 'warn')
      return
    }
    run.mutate()
  }
  // "Measure power from" before the sweep (components/PowerSourceDialog).
  const powerGate = usePowerSourceGate({
    preflight, value: powerSrc, onChange: setPowerSrc,
    go: () => void onRun(),
    onCancel: () => reporter.note('Run cancelled: power source not confirmed', 'warn'),
  })

  const [remeasureAnchor, setRemeasureAnchor] = useState<HTMLElement | null>(null)
  const onRemeasure = async (
    configs: SweepConfigPoint[], range: { from: number; to: number }, pa: number,
  ) => {
    setRemeasureAnchor(null)
    if (hasBackend && !(await preflight.run(preflightOpts))) {
      reporter.note(`Run cancelled: ${preflight.cancelNote()}`, 'warn')
      return
    }
    reporter.note(
      `Remeasuring ${configs.length} configuration${configs.length === 1 ? '' : 's'} `
      + `measured ${range.from} to ${range.to} dBm, PA ${PA_MODES.find((m) => m.value === pa)?.label ?? pa}`,
    )
    run.mutate({
      blocks: remeasureBlocks(configs),
      paMode: pa,
      remeasure: { from_dbm: range.from, to_dbm: range.to, source: imported?.name ?? 'previous run' },
    })
  }

  const lastRow = status?.last_row

  // Said once, when a run's autosave appears. The first value seen is only a
  // baseline: loading the page onto a run that finished earlier is not news.
  const autosavePath = status?.autosave_path ?? null
  const seenAutosave = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    if (!statusQ.isSuccess) return
    if (seenAutosave.current !== undefined && autosavePath && autosavePath !== seenAutosave.current) {
      reporter.note(`Saved to ${autosavePath}`)
    }
    seenAutosave.current = autosavePath
  }, [autosavePath, statusQ.isSuccess, reporter])

  // The backend already keeps every measured row, so ask it for them rather
  // than stitching the one-row-per-poll status into a local copy: no
  // reconciling duplicates or steps missed between polls, and the chart is
  // still right after a reload part-way through a run.
  //
  // The key carries the progress, so a new batch of rows is a new query. It
  // advances in tens while running — a sweep is hundreds of steps and refetching
  // the whole list for each one is a lot of traffic to redraw the same curve —
  // then lands on the exact count once the run stops, which fetches the tail.
  //
  // `started_at` is in the key so a new run cannot read the previous one's
  // cache: without it the next sweep starts at completed=0, hits the entry the
  // last sweep left under that same key, and briefly charts the old run.
  const rowsKey = running ? Math.floor(completed / 10) : completed
  const resultsQ = useQuery({
    queryKey: ['test-results', protocol, status?.started_at ?? 0, rowsKey],
    queryFn: tests.results,
    enabled: hasBackend && hasSweep,
    // Hold the last rows while the next batch loads, so the chart does not
    // blank out every ten steps — but only within one run. Carrying them
    // across runs would show the previous sweep under the new one's header.
    placeholderData: (prev, prevQuery) =>
      prevQuery?.queryKey[2] === (status?.started_at ?? 0) ? prev : undefined,
  })
  const liveRows: ResultRow[] = resultsQ.data ?? []
  // While a file is open it is what the table and the graph show.
  const rows: ResultRow[] = imported?.rows ?? liveRows
  // Rows on any measured-power tab: what Remeasure can pick from.
  const measuredRows = useMemo(() => rows.filter((r) => tabOf(r) != null).length, [rows])

  // Whatever is on screen is what the assistant is asked about -- an imported
  // file when one is open, the live run otherwise -- so the two can never
  // disagree about which sweep an answer is describing.
  useChatSource('Mode Sweep', !!active, () => ({
    title: imported
      ? `Parameter sweep, imported from ${imported.name}`
      : `Parameter sweep results (${status?.state ?? 'idle'}, ${completed}/${total} points)`,
    // The sweep table's own columns and units: `current_a` on the row is
        // amps, the column the operator reads is milliamps.
    rows: rows.map((r) => ({
      '#': r.idx + 1,
      'Power Set [dBm]': r.power_dbm_setting,
      'PA duty cycle': r.pa_duty_cycle,
      'HP max': r.hp_max,
      'Measured [dBm]': r.tx_power_dbm,
      'Current [mA]': mA(r.current_a),
      'V [V]': r.voltage_v,
      Status: statusOf(r),
    })),
  }))

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', flexGrow: 1, minHeight: 0 }}>
      <TopProgress
        pct={total > 0 ? (completed / total) * 100 : 0}
        indeterminate={stopping}
        hidden={!running && !stopping}
      />
      <PageHeader
        protocol={protocol}
        group={group}
        label="Mode Sweep"
        actions={
          <Stack direction="row" alignItems="center" spacing={1.5}>
            {/* Beside the progress counter it qualifies. Total and completed
                come from the backend's status, not the form. */}
            <RunTiming
              running={running}
              completed={completed}
              total={total}
              plannedTotalMs={estimatedRunMs}
              startedAt={runStartedMs}
            />
            {/* Beside Run sweep, as its quieter partner: always there, so the
                toolbar does not shift when results arrive, and greyed with a
                reason until there are any. */}
            <Tooltip title={measuredRows === 0 ? 'Run or import a sweep first' : 'Rerun the configurations that measured a chosen power'}>
              <span>
                <Button
                  variant="outlined"
                  startIcon={<ReplayIcon />}
                  onClick={(e) => setRemeasureAnchor(e.currentTarget)}
                  disabled={running || run.isPending || measuredRows === 0}
                  sx={actionSx(ACTION_W.default)}
                >
                  Remeasure
                </Button>
              </span>
            </Tooltip>
            <RemeasureSheet
              anchor={remeasureAnchor}
              onClose={() => setRemeasureAnchor(null)}
              rows={rows}
              source={imported?.name ?? 'the last run'}
              defaultPaMode={paMode}
              estimateMs={(n) => estimateRunMs(n, clampSettleMs(settle) + SWEEP_STEP_OVERHEAD_MS)}
              onRun={(c, r, pa) => void onRemeasure(c, r, pa)}
            />
            <RunControls
                running={running}
                starting={run.isPending}
                stopping={stopping}
                canRun={totalSteps > 0 && specValid}
                runLabel="Run sweep"
                progress={total > 0 ? `${completed}/${total}` : undefined}
                onRun={() => void powerGate.start()}
                onStop={() => cancel.mutate()}
            />
          </Stack>
        }
      />

      {/* Scrolls as Load Pull does: with the spectrum card open the cards no
          longer fit a laptop screen, and a body that will not scroll squeezed
          the results table to nothing. */}
      <PageBody width="fluid" scroll>
        <TwoCol stretch>
          <Section
            title="Sweep ranges"
            panel
            // The step count belongs to the ranges that produce it. It used to
            // sit in a bar pinned to the bottom of the page, far from the three
            // fields that decide it and easy to miss before starting a run of
            // several hundred steps.
            action={
              // The summary, a divider, then the mode switch with its label
              // before it, as a macOS settings row puts a switch's name: the
              // label used to butt against the switch and the switch against
              // the summary, three things with no space between them.
              <Stack direction="row" alignItems="center" spacing={1.5}>
                <Typography
                  sx={{
                    fontSize: 12.5,
                    fontWeight: 500,
                    color: totalSteps === 0 ? 'error.main' : 'text.secondary',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {totalSteps} step{totalSteps === 1 ? '' : 's'}
                  {/* What those steps cost, before committing to them. */}
                  {totalSteps > 0 && !running && ` · ≈ ${formatDuration(estimatedRunMs)}`}
                </Typography>
                {/* A toggle rather than an icon: the two modes are exclusive
                    and the control has to show which one is on, which an icon
                    button does not. */}
                <Tooltip title={
                  advanced
                    ? 'Back to one range for the whole sweep'
                    : 'Sweep several ranges, one after another'
                }>
                  <FormControlLabel
                    labelPlacement="start"
                    sx={{ m: 0, gap: 1, pl: 1.5, borderLeft: 1, borderColor: 'divider', height: 20 }}
                    disabled={running}
                    control={
                      <Switch
                        size="small"
                        checked={advanced}
                        onChange={(e) => (e.target.checked ? enableAdvanced() : setAdvBlocks([]))}
                        inputProps={{ 'aria-label': 'Advanced ranges' }}
                      />
                    }
                    label={
                      <Typography sx={{ fontSize: 13, fontWeight: 500, color: 'text.primary' }}>
                        Advanced
                      </Typography>
                    }
                  />
                </Tooltip>
              </Stack>
            }
          >
            <Box sx={{ height: RANGES_BODY_H, display: 'flex', flexDirection: 'column' }}>
            {advanced ? (
              // The sliders are not shown at all rather than disabled: they
              // describe one range, and leaving them on screen under a
              // multi-range plan invites reading them as the plan.
              <>
                {/* Capped and scrolled. The list shares a stretched row with
                    the settings panel and sits above the results, so an
                    unbounded one pushed the results table down to nothing --
                    the taller the plan, the less of the run you could see. */}
                <Box
                  sx={{
                    display: 'flex', flexDirection: 'column',
                    gap: `${RANGE_ROW_GAP}px`,
                    minHeight: 0,
                    maxHeight: RANGE_LIST_H,
                    overflowY: 'auto',
                    // Room for the scrollbar so it does not sit on the cards.
                    pr: advBlocks.length > RANGE_ROWS_VISIBLE ? 0.75 : 0,
                  }}
                >
                {advBlocks.map((b, i) => (
                  // ButtonBase rather than a Box with an onClick: a row that
                  // edits itself has to be reachable from the keyboard and
                  // show the focus ring when it gets there.
                  <ButtonBase
                    key={b.id}
                    component="div"
                    disableRipple
                    disabled={running}
                    onClick={() => !running && setEditing(b)}
                    aria-label={`Edit range ${i + 1}`}
                    sx={{
                      display: 'flex', alignItems: 'center', gap: 1.5,
                      justifyContent: 'flex-start', textAlign: 'left',
                      width: '100%',
                      height: RANGE_ROW_H,
                      flexShrink: 0,
                      // More room on the right than the left: the step count
                      // is right-aligned, so it ends flush against the border
                      // at equal padding while the badge on the left does not.
                      pl: 1.25, pr: 2.25,
                      border: 1, borderColor: 'divider', borderRadius: 1,
                      cursor: running ? 'default' : 'pointer',
                      transition: 'border-color 0.12s, background-color 0.12s',
                      '&:hover': running ? undefined : {
                        borderColor: 'text.disabled',
                        bgcolor: 'action.hover',
                      },
                      '&.Mui-focusVisible': { outline: 'none', boxShadow: focusRingOf },
                    }}
                  >
                    <Box sx={{
                      width: 20, height: 20, borderRadius: '50%', flexShrink: 0,
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      bgcolor: 'action.selected',
                    }}>
                      <Typography sx={{ ...TEXT.dense, color: 'text.secondary' }}>
                        {i + 1}
                      </Typography>
                    </Box>

                    {/* Each axis labelled rather than run together in one
                        string: three spans separated by dots read as one
                        number until you have parsed the whole line. */}
                    <Box sx={{
                      display: 'grid', gap: 1.5, flexGrow: 1, minWidth: 0,
                      gridTemplateColumns: 'repeat(auto-fit, minmax(88px, 1fr))',
                    }}>
                      {([
                        ['Power', spanLabel(b.powerLo, b.powerHi), 'dBm'],
                        ['PA duty cycle', spanLabel(b.dutyLo, b.dutyHi), ''],
                        ['HP max', spanLabel(b.hpLo, b.hpHi), ''],
                        // Only a range with its own mode shows one; the rest
                        // run at the PA mode in the settings.
                        ...(b.paMode != null
                          ? [['PA mode', PA_MODES.find((m) => m.value === b.paMode)?.label ?? String(b.paMode), ''] as const]
                          : []),
                      ] as const).map(([label, value, unit]) => (
                        <Box key={label} sx={{ minWidth: 0 }}>
                          <Typography sx={{ ...TEXT.micro, color: 'text.secondary' }}>
                            {label}
                          </Typography>
                          <Typography sx={{ ...TEXT.dense, fontFamily: MONO }}>
                            {value}
                            {unit && (
                              <Box component="span" sx={{ ...TEXT.micro, color: 'text.secondary', ml: 0.5 }}>
                                {unit}
                              </Box>
                            )}
                          </Typography>
                        </Box>
                      ))}
                    </Box>

                    <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
                      <Typography sx={{ ...TEXT.dense, fontFamily: MONO }}>
                        {blockSteps(b)}
                      </Typography>
                      <Typography sx={{ ...TEXT.micro, color: 'text.secondary' }}>steps</Typography>
                    </Box>
                  </ButtonBase>
                ))}
                </Box>
                {/* Rows edit themselves; this is the only other action. Kept
                    outside the scroll area, right under the last row: pinned
                    to the foot of the body it sat apart from the list across
                    an empty gap whenever the plan was short. */}
                <Stack direction="row" spacing={0.5} sx={{ mt: `${RANGE_ROW_GAP}px`, flexShrink: 0 }}>
                  <MiniAction
                    startIcon={<AddIcon />}
                    onClick={() => setEditing(null)}
                    disabled={running}
                  >
                    Add range
                  </MiniAction>
                  {/* A configuration table copied from Excel: one range per
                      row, each with its own PA mode. */}
                  <MiniAction
                    startIcon={<PasteIcon />}
                    onClick={(e) => setPasteAnchor(e.currentTarget)}
                    disabled={running}
                  >
                    Paste table
                  </MiniAction>
                </Stack>
                <PasteTableSheet
                  anchor={pasteAnchor}
                  onClose={() => setPasteAnchor(null)}
                  bounds={RANGES}
                  replacing={advBlocks.length}
                  estimateMs={(n) => estimateRunMs(n, clampSettleMs(settle) + SWEEP_STEP_OVERHEAD_MS)}
                  onUse={(blocks) => {
                    setAdvBlocks(blocks)
                    reporter.note(`Pasted ${blocks.length} configuration${blocks.length === 1 ? '' : 's'} as ranges`)
                  }}
                />
              </>
            ) : (
              // Rows on the card itself, hairlines between them: no tinted
              // inset behind them, which put a box inside the card.
              <Box sx={{ mx: -1.5, '& > * + *': { borderTop: 1, borderColor: 'divider' } }}>
                <RangeRow label="Power" lo={powerLo} hi={powerHi} setLo={setPowerLo} setHi={setPowerHi}
                  min={RANGES.power.min} max={RANGES.power.max} unit="dBm" disabled={running} />
                <RangeRow label="PA duty cycle" lo={dutyLo} hi={dutyHi} setLo={setDutyLo} setHi={setDutyHi}
                  min={RANGES.duty.min} max={RANGES.duty.max} disabled={running} />
                <RangeRow label="HP max" lo={hpLo} hi={hpHi} setLo={setHpLo} setHi={setHpHi}
                  min={RANGES.hp.min} max={RANGES.hp.max} disabled={running} />
              </Box>
            )}
            </Box>
          </Section>

          <Section title="Common settings" panel>
            <FieldGrid columns={3} wide>
              <LabeledField
                label="Frequency"
                hint="MHz"
                type="number"
                value={freqMhz}
                onChange={(e) => setFreqMhz(e.target.value)}
                disabled={running}
                inputProps={{ step: 0.1 }}
              />
              <LabeledField
                label="Settle"
                hint={`ms · min ${MIN_SETTLE_MS}`}
                type="number"
                value={settle}
                // Clamped on blur, not per keystroke: raising "4" to "400"
                // mid-type would make the field impossible to fill in.
                onChange={(e) => setSettle(Number(e.target.value))}
                onBlur={() => setSettle((v) => clampSettleMs(v))}
                disabled={running}
                inputProps={{ min: MIN_SETTLE_MS, step: 50 }}
              />
              <LabeledField
                label="PA mode"
                select
                value={paMode}
                onChange={(e) => setPaMode(Number(e.target.value))}
                disabled={running}
              >
                {PA_MODES.map((m) => (
                  <MenuItem key={m.value} value={m.value}>{m.label}</MenuItem>
                ))}
              </LabeledField>
            </FieldGrid>
          </Section>
        </TwoCol>

        {/* What reads power, as on every page that measures it: the shared
            control, always laid out, its analyzer fields dimmed while the
            sensor reads. It was a select here and a card that appeared with
            the analyzer and pushed the results down. */}
        <Section title="Measure" panel>
          <PowerSourceFields value={powerSrc} onChange={setPowerSrc} disabled={running} />
        </Section>

        {/* Deliberately no target here. The manual pages ask for a power and
            the gap to it is the result; a sweep is characterising the PA, so a
            point landing short of the power it was handed is the measurement,
            not a failure — scoring it against ±1 dB would paint most of a
            healthy run red. What matters per row is which settings ran and
            what they drew. */}
        <MeasurementCard
          staticData={{
            power_dbm: lastRow?.tx_power_dbm ?? null,
            current_a: lastRow?.current_a ?? null,
            voltage_v: lastRow?.voltage_v ?? null,
            label: 'Last measured row',
            // Says what the card is waiting for. The path loss is quoted only
            // with a row it was applied to; idle, it is already on the page.
            // Idle there is nothing to say: the Measure CC box stands there.
            subLabel: lastRow
              ? `#${lastRow.idx + 1} · ${comboLabel(lastRow)} · incl. path loss ${pathLossDb} dB`
              : running
                ? 'Waiting for first step…'
                : undefined,
          }}
          // On the card whose Current tile it empties, so switching it off and
          // the blank it leaves are read together.
          action={
            <MeasureOptions
              offer={['current']}
              value={{ power: true, current: measureCurrent }}
              onChange={(m) => setMeasureCurrent(m.current)}
              disabled={running}
            />
          }
        />

        {/* Actions sit on the panel they act on, as the automation tab does —
            Run/Stop stay in the header, these belong to the results. */}
        <ResultsFloor>
          <Section
            title="Results"
            grow
            panel
            // The table is its own scroller, so it should meet the panel edge.
            flush
            action={
              <Stack direction="row" alignItems="center" spacing={0.75} sx={{ minWidth: 0 }}>
                <MiniAction
                  startIcon={<ShowChartIcon />}
                  onClick={() => setGraphOpen(true)}
                  disabled={rows.length === 0}
                >
                  Graph
                </MiniAction>
                <MiniAction
                  startIcon={<DownloadIcon />}
                  onClick={() => exportXlsx.mutate()}
                  // With a file open this re-exports the file (see exportXlsx),
                  // so it needs no run of this backend.
                  disabled={(!hasSweep && !imported) || exportXlsx.isPending}
                >
                  Export
                </MiniAction>
                <MiniAction
                  // Label fixed, spinner in the icon's place: see Load Pull's Export.
                  startIcon={importXlsx.isPending ? <KeySpinner /> : <UploadFileIcon />}
                  onClick={() => fileInput.current?.click()}
                  disabled={running || importXlsx.isPending}
                >
                  Import
                </MiniAction>
                {/* Clear last and apart, in the same order as every results
                    panel: it is the one action here that throws results away. */}
                <Divider orientation="vertical" flexItem sx={{ mx: 0.5, my: 0.5 }} />
                <MiniAction
                  tone="destructive"
                  startIcon={<DeleteSweepIcon />}
                  onClick={() => (imported ? closeImported() : clearResults.mutate())}
                  // Refused mid-run by the backend; disabled here so the refusal
                  // is not the way the operator finds that out.
                  disabled={rows.length === 0 || running || clearResults.isPending}
                >
                  Clear
                </MiniAction>
              </Stack>
            }
          >

            {/* The table fills the card and scrolls its rows; the page scrolls
                around it when the cards above are tall (ResultsFloor). */}
            <SweepResultsTable rows={rows} />
            <input
              ref={fileInput}
              type="file"
              accept=".xlsx"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0]
                // Reset first: picking the same file twice fires no change event
                // otherwise, so a re-import after an edit would look ignored.
                e.target.value = ''
                if (f) importXlsx.mutate(f)
              }}
            />
          </Section>
        </ResultsFloor>
      </PageBody>

      <SweepResultsModal
        open={graphOpen}
        onClose={() => setGraphOpen(false)}
        rows={rows}
      />

      <RangeEditorModal
        editing={editing}
        bounds={RANGES}
        position={editIndex >= 0 ? editIndex + 1 : undefined}
        onClose={() => setEditing(undefined)}
        onSave={(row) => setAdvBlocks((rows) => (
          editIndex >= 0
            ? rows.map((r, i) => (i === editIndex ? row : r))
            : [...rows, row]
        ))}
        // Withheld on the last row: turning advanced off is what "no ranges"
        // means, and the toggle already does that.
        onDelete={editIndex >= 0 && advBlocks.length > 1
          ? () => setAdvBlocks((rows) => rows.filter((_, i) => i !== editIndex))
          : undefined}
      />

      {preflight.dialog}
    </Box>
  )
}
