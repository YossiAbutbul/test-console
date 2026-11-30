/**
 * A Voltage Sweep page for a radio whose CW sweep has its own editor (LTE,
 * BLE): that editor for the rows and for what reads power, the shared Supply
 * card, and the results with the voltage each row ran at.
 *
 * The radio's CW panel supplies the editor, in the mode a Test Sequence step
 * uses (its rows and Measure, no run of its own), so a row means exactly
 * what it does on the CW page. Laid out as the LoRa Voltage Sweep: Sweep,
 * then Supply beside Measure, then Results with a floor under it.
 *
 * As a Test Sequence step's editor (`editor`), only the Supply fields and
 * the radio's editor, as every other step shows.
 */
import { Fragment, useMemo, useReducer, useState, type ReactNode } from 'react'
import { Box, Stack, TableCell, TableRow, Typography } from '@mui/material'
import { useConnection } from '../../context/ConnectionContext'
import { downloadCsv as saveCsv, exportName } from '../../lib/download'
import { useDcSupplyLimit } from '../../store/dcSupplyLimit'
import { powerSourceOf, type PowerSourceState } from '../../lib/powerSource'
import { useSnapshotState } from '../../store/useSnapshotState'
import { FAIL_ROW_SX, GRID_GAP, HeadCell, NUM_CELL_SX, Section } from '../../ui'
import { ResultsCard } from '../engine/AutomationKit'
import { BODY_ROW_SX, EDITOR_GAP, SweepActionsSlot } from '../engine/automationLayout'
import { useAutomationRun, type AutomationControls } from '../engine/useAutomationRun'
import { useInstrumentPreflight } from '../engine/useInstrumentPreflight'
import { wireStep, type JudgedRow, type SweepSettingsStore, type SweepTest } from '../engine/sweepTest'
import { columnsOf } from '../fullRun/resultColumns'
import type { SupplyItem, SupplyRaw, SupplyRow, SupplySettings } from './makeSupplyTest'
import { SupplySection } from './SupplySection'
import { supplyOf, type SupplyValues } from './sweepTest'

type Store<Raw> = SweepSettingsStore<SupplyRaw<Raw> & { results?: unknown[] }>

interface Props<Raw extends object, R, Item, Row extends JudgedRow> {
  test: SweepTest<SupplyRaw<Raw>, SupplySettings<R>, SupplyItem<Item>, SupplyRow<Row>>
  store: Store<Raw>
  /** What the radio reads from outside its stored rows (the channel unit,
   *  LTE's bands), laid over the stored settings when they are resolved. */
  extraRaw?: Partial<Raw>
  /** The radio's CW panel as an editor, on these settings. */
  renderEditor: (store: SweepSettingsStore<Raw>, view: 'sweep' | 'measure') => ReactNode
  /** Page run only: its registry id ("lte-supply-cw"). */
  pageId?: string
  parseCsv?: (text: string) => Array<SupplyRow<Row>>
  /** After a run: the radio's own tidy-up (the modem marked off, the BLE
   *  link's power forgotten), as its CW panel does. */
  onEnd?: () => void
  /** Beside the plan's own problems: the radio is not ready (a BLE link
   *  busy). */
  blocked?: boolean
  onControlsChange?: (c: AutomationControls) => void
  /** The radio's results graph, a line per supply voltage. Page only. */
  renderGraph?: (results: Array<SupplyRow<Row>>, open: boolean, onClose: () => void) => ReactNode
  editor?: boolean
  editorView?: 'sweep' | 'measure'
}

/** The results' columns for a test: its export columns, chosen as a Test
 *  Sequence step's are, one row's cells at a time. */
function useResultsTable<Row extends JudgedRow>(test: SweepTest<object, unknown, unknown, Row>) {
  return useMemo(() => {
    const header = test.csv([]).header
    const cols = columnsOf(header, [])
    const share = `${(95 / cols.length).toFixed(2)}%`
    return {
      heads: (
        <>
          <HeadCell label="#" numeric />
          {cols.map((c) => <HeadCell key={c.key} label={c.name} unit={c.unit} numeric={c.numeric} />)}
        </>
      ),
      colWidths: [40, ...cols.map(() => share)] as Array<number | string>,
      minWidth: Math.max(640, 90 * cols.length),
      renderRow: (r: Row, i: number) => {
        const cells = test.csv([r]).body[0] ?? []
        return (
          <TableRow sx={[BODY_ROW_SX, r.verdict === 'fail' && FAIL_ROW_SX]}>
            <TableCell sx={NUM_CELL_SX}>{i + 1}</TableCell>
            {cols.map((c) => (
              <TableCell
                key={c.key}
                sx={{
                  ...(c.numeric ? NUM_CELL_SX : null),
                  ...(c.key === 'status' ? { fontSize: 12, color: r.error ? 'error.main' : 'text.secondary' } : null),
                }}
              >
                {c.render(cells, r)}
              </TableCell>
            ))}
          </TableRow>
        )
      },
    }
  }, [test])
}

export function VoltageSweepPanel<Raw extends object, R, Item, Row extends JudgedRow>({
  test, store, extraRaw, renderEditor, pageId, parseCsv, onEnd, blocked = false, onControlsChange, renderGraph,
  editor = false, editorView = 'sweep',
}: Props<Raw, R, Item, Row>) {
  const { status: bleStatus } = useConnection()
  // The radio's editor writes into the store and persists; this page has to
  // see each change too (the plan, the point count, Run's readiness).
  const [, bump] = useReducer((n: number) => n + 1, 0)
  const inner = useMemo<SweepSettingsStore<Raw>>(() => ({
    snap: () => store.snap() as Raw,
    persist: () => { store.persist(); bump() },
  }), [store])

  const [supply, setSupply] = useSnapshotState<SupplyValues>(
    () => supplyOf(store.snap().supply),
    (v) => { store.snap().supply = v; inner.persist() },
  )
  // Live, so raising it in Settings clears a refusal here at once.
  const [maxV] = useDcSupplyLimit()
  const settings: SupplySettings<R> = {
    ...test.resolve({ ...store.snap(), ...extraRaw } as SupplyRaw<Raw>),
    ...supply,
    maxV,
  }
  const plan = test.plan(settings)
  const plannedMs = test.estimateMs(settings, plan)
  const preflight = useInstrumentPreflight(test.instruments(settings))
  const table = useResultsTable<SupplyRow<Row>>(test as unknown as SweepTest<object, unknown, unknown, SupplyRow<Row>>)
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  // The radio's editor holds the power source in its own state, read from
  // the store once. A source switched as Run is pressed is written to the
  // store, and the editor mounted again to show it.
  const [editorKey, bumpEditor] = useReducer((n: number) => n + 1, 0)
  const powerSource = {
    value: powerSourceOf((store.snap() as { powerSource?: Partial<PowerSourceState> }).powerSource),
    onChange: (v: PowerSourceState) => {
      (store.snap() as { powerSource?: PowerSourceState }).powerSource = v
      inner.persist()
      bumpEditor()
    },
  }
  const [graphOpen, setGraphOpen] = useState(false)

  const run = useAutomationRun<SupplyItem<Item>, SupplyRow<Row>>({
    reporterName: test.label,
    live: { id: `run:${pageId ?? test.id}`, detail: test.label, pageId: pageId ?? test.id },
    loadResults: () => (editor ? [] : (store.snap().results as Array<SupplyRow<Row>> | undefined) ?? []),
    saveResults: (v) => { if (!editor) { store.snap().results = v; store.persist() } },
    plan,
    freqMhz: test.freqMhz,
    plannedMs,
    ready: test.problem(settings) == null && !blocked,
    preflight,
    wire: () => wireStep(test, settings),
    passive: editor,
    onEnd,
    refuse: () => (editor ? 'these are a Test Sequence step’s settings' : null),
    parseCsv: parseCsv ?? (() => { throw new Error('Import is not available here') }),
    onControlsChange,
    powerSource,
  })
  const { results, running } = run

  const supplySection = (
    <SupplySection value={supply} onChange={setSupply} maxV={maxV} disabled={running} editor={editor} />
  )

  if (editor) {
    return (
      <Stack spacing={`${EDITOR_GAP}px`}>
        {editorView === 'sweep' && supplySection}
        {renderEditor(inner, editorView)}
      </Stack>
    )
  }

  // The radio's editor has no run of its own to lock it, so it is held here
  // while this page's run uses its settings.
  const held = (node: ReactNode) => (
    <Box inert={running || undefined} sx={{ opacity: running ? 0.6 : 1, transition: 'opacity .15s' }}>{node}</Box>
  )

  return (
    <Stack spacing={`${GRID_GAP}px`} sx={{ flexGrow: 1, minHeight: 0 }}>
      <Section
        title="Sweep"
        panel
        // The editor's keys (points, settle, unit, Add) land here, on the
        // card's heading, as on a Test Sequence step's tab row.
        action={
          <Stack direction="row" alignItems="center" spacing={0.75}>
            {/* The run's count, every point at every voltage, in place of
                the editor's own: that one counts the radio's CW points once,
                and read "1 point" over a run of three. */}
            <Typography sx={{ fontSize: 12, color: 'text.secondary', whiteSpace: 'nowrap' }}>
              {plan.length} point{plan.length === 1 ? '' : 's'}
            </Typography>
            <Box
              ref={setSlot}
              sx={{ display: 'flex', alignItems: 'center', '& > .MuiStack-root > :first-child': { display: 'none' } }}
            />
          </Stack>
        }
      >
        <SweepActionsSlot.Provider value={slot}>
          {held(<Fragment key={editorKey}>{renderEditor(inner, 'sweep')}</Fragment>)}
        </SweepActionsSlot.Provider>
      </Section>

      {/* Supply beside Measure, as on the LoRa Voltage Sweep and Occupied
          BW pages; stacked on a narrow window. */}
      <Box
        sx={{
          display: 'grid', gap: `${GRID_GAP}px`, alignItems: 'stretch',
          gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) minmax(0, 1fr)' },
        }}
      >
        <Stack sx={{ minWidth: 0, display: 'flex' }}>{supplySection}</Stack>
        <Stack sx={{ minWidth: 0, display: 'flex' }}>
          <Section title="Measure" panel grow>
            {held(<Fragment key={editorKey}>{renderEditor(inner, 'measure')}</Fragment>)}
          </Section>
        </Stack>
      </Box>

      {/* The Results card sets its own height, the same on every page
          (ResultsFloor). */}
      <Box sx={{ display: 'flex', flexDirection: 'column' }}>
        <ResultsCard
          guard={run.guard}
          results={results}
          running={running}
          totalPoints={run.totalPoints}
          onGraph={renderGraph ? () => setGraphOpen(true) : undefined}
          onExport={() => {
            const { header, body } = test.csv(results)
            void saveCsv(header, body, exportName(test.report(settings, []).test, bleStatus?.address ?? null, 'csv'), {
              test: test.label, dut_mac: bleStatus?.address ?? null,
            })
          }}
          report={() => test.report(settings, results)}
          onImport={(f) => void run.importFile(f)}
          onClear={() => run.replaceResults([])}
          minWidth={table.minWidth}
          colWidths={table.colWidths}
          heads={table.heads}
          renderRow={table.renderRow}
        />
      </Box>
      {renderGraph?.(results, graphOpen, () => setGraphOpen(false))}
      {preflight.dialog}
    </Stack>
  )
}
