/**
 * The LoRa Voltage Sweep run: the CW sweep table (shared with the CW page),
 * how the supply is stepped, what reads power, and the results with the
 * supply voltage each point was measured at.
 */
import { useState } from 'react'
import { Box, Stack, TableCell, TableRow } from '@mui/material'
import { PowerSourceFields } from '../../components/PowerSourceFields'
import { useConnection } from '../../context/ConnectionContext'
import { downloadCsv as saveCsv, exportName } from '../../lib/download'
import { fmt } from '../../lib/format'
import type { PowerSourceState } from '../../lib/powerSource'
import { useDcSupplyLimit } from '../../store/dcSupplyLimit'
import {
  persistSupplyCwPage, supplyCwPageSnapshot, type SupplyCwResultRow, type SupplyCwSupply,
} from '../../store/supplyCwPageStore'
import type { AutomationSweepRow } from '../../store/powerPageStore'
import { useSnapshotState } from '../../store/useSnapshotState'
import {
  FAIL_ROW_SX, GRID_GAP, HeadCell, NUM_CELL_SX, Section, VerdictMark, deltaText,
} from '../../ui'
import { ResultsCard } from '../engine/AutomationKit'
import { BODY_ROW_SX, EDITOR_GAP } from '../engine/automationLayout'
import { useAutomationRun, type AutomationControls } from '../engine/useAutomationRun'
import { useInstrumentPreflight } from '../engine/useInstrumentPreflight'
import { wireStep, type SweepSettingsStore } from '../engine/sweepTest'
import { CwSweepCard } from '../power/CwSweepCard'
import { SupplySection } from './SupplySection'
import { PA_MODE_LABEL } from '../power/csv'
import { ResultsGraphModal, type GraphableRow } from '../power/LazyResultsGraphModal'
import {
  CSV_HEADER_SUPPLY, parseSupplyCsv, supplyCwTest, toSupplyCsvBody, voltagesOf,
  type SupplyCwRaw, type SupplyCwSettings, type SupplyPoint,
} from './sweepTest'

/** The CW page's results plus a Supply column, so a little wider. */
const MIN_TABLE_W = 700
const RESULT_COLS = [40, '8%', '12%', '7.5%', '7.5%', '13%', '8.5%', '10%', '11.5%', '17%']

const renderResultRow = (r: SupplyCwResultRow, i: number) => (
  <TableRow sx={[BODY_ROW_SX, r.verdict === 'fail' && FAIL_ROW_SX]}>
    <TableCell sx={NUM_CELL_SX}>{i + 1}</TableCell>
    <TableCell sx={NUM_CELL_SX}>{fmt(r.supply_v, 2)}</TableCell>
    <TableCell sx={NUM_CELL_SX}>{r.freq_mhz.toFixed(3)}</TableCell>
    <TableCell sx={NUM_CELL_SX}>{r.set_power_dbm}</TableCell>
    <TableCell>{PA_MODE_LABEL[r.pa_mode] ?? r.pa_mode}</TableCell>
    <TableCell sx={NUM_CELL_SX}>{fmt(r.measured_dbm, 2)}</TableCell>
    <TableCell sx={{ ...NUM_CELL_SX, color: r.verdict === 'fail' ? 'error.main' : undefined }}>
      {deltaText(r.measured_dbm, r.set_power_dbm)}
    </TableCell>
    <TableCell sx={NUM_CELL_SX}>{fmt(r.current_a == null ? null : r.current_a * 1000, 1)}</TableCell>
    <TableCell><VerdictMark verdict={r.verdict} /></TableCell>
    <TableCell sx={{ fontSize: 12 }}>
      {r.error
        ? <Box component="span" sx={{ color: 'error.main' }}>{r.error}</Box>
        : r.ok ? <Box component="span" sx={{ color: 'text.secondary' }}>ok</Box> : ''}
    </TableCell>
  </TableRow>
)

/** In the graph each supply voltage is a series: the point of the test is
 *  how far the curves at the two extremes sit from the nominal one. */
const toGraphRow = (r: SupplyCwResultRow): GraphableRow => ({ ...r, series: `${r.supply_v} V` })

function snap(): NonNullable<typeof supplyCwPageSnapshot.automation> {
  if (!supplyCwPageSnapshot.automation) supplyCwPageSnapshot.automation = {}
  return supplyCwPageSnapshot.automation
}

const PAGE_STORE: SweepSettingsStore<SupplyCwRaw> = { snap, persist: persistSupplyCwPage }

interface Props {
  onControlsChange?: (c: AutomationControls) => void
  /** Settings to edit in place of the page's own (a Test Sequence step). */
  store?: SweepSettingsStore<SupplyCwRaw>
  /** Only the settings: no results, nothing to run from here. */
  editor?: boolean
  editorView?: 'sweep' | 'measure'
}

export function SupplyCwPanel({ onControlsChange, store = PAGE_STORE, editor = false, editorView = 'sweep' }: Props) {
  const { status: bleStatus } = useConnection()
  const [initial] = useState(() => supplyCwTest.resolve(store.snap()))
  const [powerSrc, setPowerSrc] = useSnapshotState<PowerSourceState>(
    () => initial.powerSrc,
    (v) => { store.snap().powerSource = v; store.persist() },
  )
  const [rows, setRows] = useSnapshotState<AutomationSweepRow[]>(
    () => initial.rows,
    (v) => { store.snap().rows = v; store.persist() },
  )
  const [settleMs, setSettleMs] = useSnapshotState<number>(
    () => initial.settleMs,
    (v) => { store.snap().settleMs = v; store.persist() },
  )
  const [supply, setSupply] = useSnapshotState<Required<SupplyCwSupply>>(
    () => ({ nominalV: initial.nominalV, percent: initial.percent, supplySettleMs: initial.supplySettleMs }),
    (v) => { store.snap().supply = v; store.persist() },
  )
  // Live, so raising it in Settings clears a refusal here at once.
  const [maxV] = useDcSupplyLimit()
  const settings: SupplyCwSettings = { rows, settleMs, powerSrc, ...supply, maxV }
  const volts = voltagesOf(supply.nominalV, supply.percent)
  const preflight = useInstrumentPreflight(supplyCwTest.instruments(settings))
  const [graphOpen, setGraphOpen] = useState(false)

  const plan: SupplyPoint[] = supplyCwTest.plan(settings)
  const estimatedRunMs = supplyCwTest.estimateMs(settings, plan)
  const problem = supplyCwTest.problem(settings)

  const run = useAutomationRun<SupplyPoint, SupplyCwResultRow>({
    reporterName: 'LoRa Voltage Sweep',
    live: { id: 'run:supply-cw', detail: 'LoRa Voltage Sweep', pageId: 'supply-cw' },
    loadResults: () => (editor ? [] : snap().results ?? []),
    saveResults: (v) => { if (!editor) { snap().results = v; persistSupplyCwPage() } },
    plan,
    freqMhz: supplyCwTest.freqMhz,
    plannedMs: estimatedRunMs,
    ready: problem == null,
    preflight,
    // Asked again as Run is pressed (components/PowerSourceDialog).
    powerSource: { value: powerSrc, onChange: setPowerSrc },
    wire: () => wireStep(supplyCwTest, settings),
    passive: editor,
    refuse: () => (editor ? 'these are a Test Sequence step’s settings' : null),
    parseCsv: parseSupplyCsv,
    onControlsChange,
  })
  const { results, running } = run

  const supplySection = (
    <SupplySection value={supply} onChange={setSupply} maxV={maxV} disabled={running} editor={editor} />
  )

  return (
    <Stack spacing={editor ? `${EDITOR_GAP}px` : `${GRID_GAP}px`} sx={{ flexGrow: 1, minHeight: 0 }}>
      {/* As a Test Sequence step's editor: the supply above the CW rows it
          repeats. On the page it sits beside Measure, below the sweep. */}
      {editor && editorView === 'sweep' && supplySection}
      {(!editor || editorView === 'sweep') && (
        <CwSweepCard
          rows={rows}
          setRows={setRows}
          settleMs={settleMs}
          setSettleMs={setSettleMs}
          running={running}
          compact={editor}
          totalPoints={run.totalPoints}
          completedPoints={run.completedPoints}
          startedAt={run.startedAt}
          plannedRunMs={estimatedRunMs}
          repeat={Math.max(1, volts.length)}
        />
      )}

      {editor ? (
        editorView === 'measure' && (
          <PowerSourceFields value={powerSrc} onChange={setPowerSrc} disabled={running} compact />
        )
      ) : (
        // Supply and Measure on one row, as the Occupied BW page pairs its
        // Measure and Trace: stacked, the extra card left the results a
        // few rows tall. Both the same height; stacked on a narrow window.
        <Box
          sx={{
            display: 'grid', gap: `${GRID_GAP}px`, alignItems: 'stretch',
            gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) minmax(0, 1fr)' },
          }}
        >
          <Stack sx={{ minWidth: 0, display: 'flex' }}>{supplySection}</Stack>
          <Stack sx={{ minWidth: 0, display: 'flex' }}>
            <Section title="Measure" panel grow>
              <PowerSourceFields value={powerSrc} onChange={setPowerSrc} disabled={running} />
            </Section>
          </Stack>
        </Box>
      )}

      {/* The Results card sets its own height, the same on every page
          (ResultsFloor). */}
      {!editor && <Box sx={{ display: 'flex', flexDirection: 'column' }}>
      <ResultsCard
        guard={run.guard}
        results={results}
        running={running}
        totalPoints={run.totalPoints}
        onGraph={() => setGraphOpen(true)}
        onExport={() => void saveCsv(
          [...CSV_HEADER_SUPPLY], toSupplyCsvBody(results),
          exportName('lora-voltage-sweep', bleStatus?.address ?? null, 'csv'),
          { test: 'LoRa Voltage Sweep', dut_mac: bleStatus?.address ?? null },
        )}
        report={() => supplyCwTest.report(settings, results)}
        onImport={(f) => void run.importFile(f)}
        onClear={() => run.replaceResults([])}
        minWidth={MIN_TABLE_W}
        colWidths={RESULT_COLS}
        heads={<>
          <HeadCell label="#" numeric />
          <HeadCell label="Supply" unit="V" numeric />
          <HeadCell label="Freq" unit="MHz" numeric />
          <HeadCell label="Set" unit="dBm" numeric />
          <HeadCell label="PA" />
          <HeadCell label="Measured" unit="dBm" numeric />
          <HeadCell label="Δ" unit="dB" numeric />
          <HeadCell label="Current" unit="mA" numeric />
          <HeadCell label="Verdict" />
          <HeadCell label="Status" />
        </>}
        renderRow={renderResultRow}
      />
      </Box>}

      <ResultsGraphModal open={graphOpen} onClose={() => setGraphOpen(false)} results={results.map(toGraphRow)} />
      {preflight.dialog}
    </Stack>
  )
}
