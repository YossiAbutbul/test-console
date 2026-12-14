import { PowerSourceFields } from '../../components/PowerSourceFields'
import { SupplyVoltageField } from '../../components/SupplyVoltageField'
import { supplyVoltageOf, type SupplyVoltageState } from '../../lib/supplyVoltage'
import type { PowerSourceState } from '../../lib/powerSource'
import { useState } from 'react'
import { Box, Stack, TableCell, TableRow } from '@mui/material'
import { useConnection } from '../../context/ConnectionContext'
import { downloadCsv as saveCsv, exportName } from '../../lib/download'
import { fmt } from '../../lib/format'
import {
  GRID_GAP, Section, FAIL_ROW_SX, HeadCell, NUM_CELL_SX, VerdictMark, deltaText,
} from '../../ui'
import { CSV_HEADER, PA_MODE_LABEL, parsePowerCsv, toCsvBody } from './csv'
import { ResultsGraphModal, type GraphableRow } from './LazyResultsGraphModal'
import { useInstrumentPreflight } from '../engine/useInstrumentPreflight'
import { useAutomationRun, type AutomationControls } from '../engine/useAutomationRun'
import { ResultsCard } from '../engine/AutomationKit'
import { BODY_ROW_SX, EDITOR_GAP } from '../engine/automationLayout'
import { CwSweepCard, CW_MIN_TABLE_W } from './CwSweepCard'
import { wireStep, type SweepSettingsStore } from '../engine/sweepTest'
import { useSnapshotState } from '../../store/useSnapshotState'
import {
  powerPageSnapshot,
  persistPowerPage,
  type AutomationResultRow,
  type AutomationSweepRow,
} from '../../store/powerPageStore'
import { loraCwTest, type LoraCwRaw, type LoraCwSettings, type PlanPoint } from './sweepTest'

export type { AutomationControls } from '../engine/useAutomationRun'

type ResultRow = AutomationResultRow
type SweepRow = AutomationSweepRow

/**
 * Results table columns: shares of a table at least 624 px wide. Each
 * column's floor is its heading or its widest value, so a heading such as
 * "Measured [dBm]" is never cut; narrower than that, the table scrolls
 * sideways instead. Status is "ok" or a short error that wraps, and PA one of
 * three words: their old 19 % and 8 % starved the readings.
 */
const RESULT_COLS = [40, '13.46%', '12.18%', '8.33%', '17.95%', '9.62%', '10.9%', '12.82%', '9.62%']

const renderResultRow = (r: ResultRow, i: number) => (
  <TableRow sx={[BODY_ROW_SX, r.verdict === 'fail' && FAIL_ROW_SX]}>
    <TableCell sx={NUM_CELL_SX}>{i + 1}</TableCell>
    <TableCell sx={NUM_CELL_SX}>{r.freq_mhz.toFixed(3)}</TableCell>
    <TableCell sx={NUM_CELL_SX}>{r.set_power_dbm}</TableCell>
    <TableCell>{PA_MODE_LABEL[r.pa_mode] ?? r.pa_mode}</TableCell>
    <TableCell sx={NUM_CELL_SX}>{fmt(r.measured_dbm, 2)}</TableCell>
    {/* Measured minus set: how far the point missed, which the eye
        otherwise has to work out from two columns apart. */}
    <TableCell sx={{ ...NUM_CELL_SX, color: r.verdict === 'fail' ? 'error.main' : undefined }}>
      {deltaText(r.measured_dbm, r.set_power_dbm)}
    </TableCell>
    <TableCell sx={NUM_CELL_SX}>
      {fmt(r.current_a == null ? null : r.current_a * 1000, 1)}
    </TableCell>
    <TableCell>
      <VerdictMark verdict={r.verdict} />
    </TableCell>
    <TableCell sx={{ fontSize: 12 }}>
      {r.error
        ? <Box component="span" sx={{ color: 'error.main' }}>{r.error}</Box>
        : r.ok
          // Neutral: green is PASS's colour, and "ok" only means
          // the point was measured.
          ? <Box component="span" sx={{ color: 'text.secondary' }}>ok</Box>
          : ''}
    </TableCell>
  </TableRow>
)

/** Graph row: PA mode is the only thing besides freq and set power that tells
 *  two points apart, so it names the series. */
const toGraphRow = (r: ResultRow): GraphableRow => ({
  ...r, series: `PA ${PA_MODE_LABEL[r.pa_mode] ?? r.pa_mode}`,
})

/** Export the results table. The column list and the row mapping live in
 *  `./csv`, alongside the parser that reads them back. */
function downloadCsv(rows: ResultRow[], mac: string | null): void {
  void saveCsv([...CSV_HEADER], toCsvBody(rows), exportName('tx-cw-automation', mac, 'csv'), {
    test: 'TX CW automation', dut_mac: mac,
  })
}

/** Nested snapshot — auto-created on first write so the page-level store stays
 *  a single object that PowerPage owns. */
function snap(): NonNullable<typeof powerPageSnapshot.automation> {
  if (!powerPageSnapshot.automation) powerPageSnapshot.automation = {}
  return powerPageSnapshot.automation
}

const PAGE_STORE: SweepSettingsStore<LoraCwRaw> = { snap, persist: persistPowerPage }

interface AutomationPanelProps {
  protocol: string
  /** Called whenever the run state changes, so the header can re-render. */
  onControlsChange?: (c: AutomationControls) => void
  /** Settings to edit in place of the page's own (a Full Run step). */
  store?: SweepSettingsStore<LoraCwRaw>
  /** Only the settings: no results, nothing to run from here. */
  editor?: boolean
  /** As an editor, which half to show: the sweep or what measures it. */
  editorView?: 'sweep' | 'measure'
}

export function AutomationPanel({
  protocol, onControlsChange, store = PAGE_STORE, editor = false, editorView = 'sweep',
}: AutomationPanelProps) {
  const { status: bleStatus } = useConnection()
  // The stored settings, resolved once for the starting values below: rows
  // filled in, settle clamped, the power source -- the sensor, or the
  // spectrum analyzer at this panel's own settings (lib/powerSource.ts).
  const [initial] = useState(() => loraCwTest.resolve(store.snap()))
  const [powerSrc, setPowerSrc] = useSnapshotState<PowerSourceState>(
    () => initial.powerSrc,
    (v) => { store.snap().powerSource = v; store.persist() },
  )
  // The DUT's supply for the run, set and read back by the backend before
  // the first point (StepIn.supply_v). CW only.
  const [supply, setSupply] = useSnapshotState<SupplyVoltageState>(
    () => initial.supply ?? supplyVoltageOf(),
    (v) => { store.snap().supply = v; store.persist() },
  )
  const hasBackend = protocol === 'LoRa'

  const [rows, setRows] = useSnapshotState<SweepRow[]>(
    () => initial.rows,
    (v) => { store.snap().rows = v; store.persist() },
  )
  const [settleMs, setSettleMs] = useSnapshotState<number>(
    () => initial.settleMs,
    (v) => { store.snap().settleMs = v; store.persist() },
  )
  const settings: LoraCwSettings = { rows, settleMs, powerSrc, supply }
  const preflight = useInstrumentPreflight(loraCwTest.instruments(settings))
  const [graphOpen, setGraphOpen] = useState(false)

  const plan: PlanPoint[] = loraCwTest.plan(settings)
  const estimatedRunMs = loraCwTest.estimateMs(settings, plan)

  const run = useAutomationRun<PlanPoint, ResultRow>({
    reporterName: 'TX CW automation',
    // The id is this page's registry id.
    live: { id: 'run:power', detail: 'LoRa CW', pageId: 'power' },
    loadResults: () => (editor ? [] : snap().results ?? []),
    saveResults: (v) => { if (!editor) { snap().results = v; persistPowerPage() } },
    plan,
    freqMhz: loraCwTest.freqMhz,
    plannedMs: estimatedRunMs,
    ready: loraCwTest.problem(settings) == null,
    preflight,
    // Asked again as Run is pressed (components/PowerSourceDialog).
    powerSource: { value: powerSrc, onChange: setPowerSrc },
    wire: () => wireStep(loraCwTest, settings),
    passive: editor,
    refuse: () => (editor ? 'these are a Test Sequence step’s settings' : hasBackend ? null : 'not available for this radio yet'),
    parseCsv: parsePowerCsv,
    onControlsChange,
  })
  const { results, running } = run

  return (
    <Stack spacing={editor ? `${EDITOR_GAP}px` : `${GRID_GAP}px`} sx={{ flexGrow: 1, minHeight: 0 }}>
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
        />
      )}

      {/* What reads power for the sweep, as the manual tab's Measure
          section has it. Between the plan and its results: it decides
          what every row's power came from. */}
      {editor ? (
        editorView === 'measure' && (
          <Stack spacing={1.25}>
            <PowerSourceFields value={powerSrc} onChange={setPowerSrc} disabled={running} compact />
            <SupplyVoltageField value={supply} onChange={setSupply} disabled={running} />
          </Stack>
        )
      ) : (
        <Section title="Measure" panel>
          <Stack spacing={1.75}>
            <PowerSourceFields value={powerSrc} onChange={setPowerSrc} disabled={running} />
            <SupplyVoltageField value={supply} onChange={setSupply} disabled={running} />
          </Stack>
        </Section>
      )}

      {!editor && <ResultsCard
        guard={run.guard}
        results={results}
        running={running}
        totalPoints={run.totalPoints}
        onGraph={() => setGraphOpen(true)}
        onExport={() => downloadCsv(results, bleStatus?.address ?? null)}
        report={() => loraCwTest.report(settings, results)}
        onImport={(f) => void run.importFile(f)}
        onClear={() => run.replaceResults([])}
        minWidth={CW_MIN_TABLE_W}
        colWidths={RESULT_COLS}
        heads={<>
          <HeadCell label="#" numeric />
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
      />}

      <ResultsGraphModal
        open={graphOpen}
        onClose={() => setGraphOpen(false)}
        results={results.map(toGraphRow)}
      />
      {preflight.dialog}
    </Stack>
  )
}
