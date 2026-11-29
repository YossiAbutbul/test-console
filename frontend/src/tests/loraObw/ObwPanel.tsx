/**
 * The LoRa Occupied Bandwidth sweep: rows of LoRa signals, what judges them,
 * how the analyzer captures them, the results and the trace of the one
 * picked. The run is the backend's (`obwTest`, engine/useAutomationRun).
 */
import { useState, type ReactNode } from 'react'
import { Box, IconButton, MenuItem, Stack, TableCell, TableRow, TextField, Tooltip, Typography } from '@mui/material'
import TuneIcon from '@mui/icons-material/TuneRounded'
import { alpha } from '@mui/material/styles'
import { LabeledField } from '../../components/LabeledField'
import { ValidationAdornment, shouldShowValidation } from '../../components/ValidationAdornment'
import { useConnection } from '../../context/ConnectionContext'
import { downloadCsv as saveCsv, exportName } from '../../lib/download'
import { fmt } from '../../lib/format'
import { parseRangeSpec } from '../../lib/numericList'
import { selectOnFocus } from '../../lib/selectOnFocus'
import { isBadLimit } from '../../lib/verdict'
import {
  obwPageSnapshot, persistObwPage, type ObwCaptureSettings, type ObwLimitSettings, type ObwResultRow,
  type ObwSweepRow,
} from '../../store/obwPageStore'
import { useSnapshotState } from '../../store/useSnapshotState'
import {
  FAIL_ROW_SX, GRID_GAP, HeadCell, NUM_CELL_SX, Section, TEXT, VerdictMark,
} from '../../ui'
import { NumberField } from '../../ui/NumberField'
import {
  ColHead, ResultsCard, SettleEstimate, SettleField, SweepCard, SweepRowShell,
} from '../engine/AutomationKit'
import { BODY_ROW_SX, CELL_SX, useAddRowFocus } from '../engine/automationLayout'
import { wireStep, type SweepSettingsStore } from '../engine/sweepTest'
import { useAutomationRun, type AutomationControls } from '../engine/useAutomationRun'
import { useInstrumentPreflight } from '../engine/useInstrumentPreflight'
import { BW_OPTIONS, SF_MAX, SF_MIN } from '../modulated/signal'
import { CSV_HEADER, parseObwCsv, toCsvBody } from './csv'
import { BW_KHZ, PROFILE_LABEL } from './limits'
import { ObwAnalyzerModal } from './ObwAnalyzerModal'
import { ObwTraceChart } from './ObwTraceChart'
import { useObwLive } from './useObwLive'
import {
  DEFAULT_POWER, DEFAULT_ROW, obwTest, rowPoints, sfValid,
  type ObwRaw, type ObwSettings, type PlanPoint,
} from './sweepTest'

export type { AutomationControls } from '../engine/useAutomationRun'

// Index, Freq, Power, BW, SF, points readout, delete: as the Modulated table
// without its Modem and Tolerance columns.
const COLS = '20px minmax(140px, 2fr) minmax(104px, 1fr) 112px 92px 64px 32px'
const MIN_TABLE_W = 640

// Each share is at least its heading at RESULT_MIN_W ("Peak [dBm]" ~80 px);
// narrower than that the table scrolls sideways rather than cut one.
const RESULT_MIN_W = 1040
// x dB BW holds "20 dB · 143.6": the x varies by row (FCC: 20 or 6).
const RESULT_COLS = [36, '8%', '7%', '4.5%', '7%', '7.5%', '13%', '7%', '8%', '15%', '7%', '13%']

/** This page's run's step id on the backend. */
const RUN_ID = 'run:lora-obw'

const kHz = (hz: number | null, d = 1) => fmt(hz == null ? null : hz / 1000, d)

function snap(): ObwRaw { return obwPageSnapshot }

/** The results, written through a module function as the Modulated panel's
 *  `snap()`: the page store is a module object a component may not assign to. */
function saveResults(v: ObwResultRow[]): void {
  obwPageSnapshot.results = v
  persistObwPage()
}

const PAGE_STORE: SweepSettingsStore<ObwRaw> = { snap, persist: persistObwPage }

const SYNTAX_HINT = <>Freq / Power: "915" · "902.3,915,927.5" · "900-930:5"</>
const SYNTAX_LINE = 'Freq / Power: "915" · "902.3,915,927.5" · "900-930:5"'

function downloadCsv(rows: ObwResultRow[], mac: string | null): void {
  void saveCsv([...CSV_HEADER], toCsvBody(rows), exportName('lora-occupied-bandwidth', mac, 'csv'), {
    test: 'LoRa occupied bandwidth', dut_mac: mac,
  })
}

/** A labelled kHz/MHz/dB field whose blank means "not judged". */
function LimitField({ label, hint, value, onChange, disabled }: {
  label: string; hint: string; value: string; onChange: (v: string) => void; disabled: boolean
}) {
  return (
    <LabeledField
      label={label} hint={hint} value={value} placeholder="none" disabled={disabled}
      error={isBadLimit(value)}
      onChange={(e) => onChange(e.target.value)}
      onFocus={selectOnFocus}
    />
  )
}

function LimitsFields({ l, set, disabled }: {
  l: ObwLimitSettings; set: (patch: Partial<ObwLimitSettings>) => void; disabled: boolean
}) {
  const profile = (
    <LabeledField
      key="profile" label="Limits" select value={l.profile} disabled={disabled}
      onChange={(e) => set({ profile: e.target.value as ObwLimitSettings['profile'] })}
    >
      {(['fcc', 'etsi', 'custom', 'none'] as const).map((p) => (
        <MenuItem key={p} value={p}>{PROFILE_LABEL[p]}</MenuItem>
      ))}
    </LabeledField>
  )
  const f = (label: string, hint: string, key: keyof ObwLimitSettings) => (
    <LimitField
      key={key} label={label} hint={hint} value={l[key] as string} disabled={disabled}
      onChange={(v) => set({ [key]: v } as Partial<ObwLimitSettings>)}
    />
  )
  // A minimum and its maximum share a row: Custom then takes five rows, which
  // stay inside the height the trace beside it gives the card.
  const pair = (key: string, a: ReactNode, b: ReactNode) => (
    <Box key={key} sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5 }}>{a}{b}</Box>
  )
  let slots: ReactNode[]
  switch (l.profile) {
    case 'fcc':
      slots = [
        f('20 dB BW max', 'kHz · 125/250', 'fccHopMaxKhz'),
        f('6 dB BW min', 'kHz · 500', 'fccDtsMinKhz'),
      ]
      break
    case 'etsi':
      slots = [
        f('Operating channel', 'kHz · blank = LoRa BW', 'etsiOcwKhz'),
        pair('band', f('Sub-band low', 'MHz · blank = auto', 'etsiLoMhz'), f('Sub-band high', 'MHz', 'etsiHiMhz')),
      ]
      break
    case 'custom':
      slots = [
        f('OBW', '% of power', 'customPercent'),
        pair('obw', f('OBW min', 'kHz', 'customObwMinKhz'), f('OBW max', 'kHz', 'customObwMaxKhz')),
        f('x', 'dB below peak', 'customXdb'),
        pair('xdb', f('x dB BW min', 'kHz', 'customXdbMinKhz'), f('x dB BW max', 'kHz', 'customXdbMaxKhz')),
      ]
      break
    default:
      slots = []
  }
  // One under the other. No empty slots kept for the longer profiles: the
  // card is as tall as the trace beside it, which holds Custom's five rows
  // too, so switching profile does not change its height.
  return <Stack spacing={1.5}>{[profile, ...slots]}</Stack>
}

interface ObwPanelProps {
  onControlsChange?: (c: AutomationControls) => void
  store?: SweepSettingsStore<ObwRaw>
}

export function ObwPanel({ onControlsChange, store = PAGE_STORE }: ObwPanelProps) {
  const { status: bleStatus } = useConnection()
  const [initial] = useState(() => obwTest.resolve(store.snap()))
  const [rows, setRows] = useSnapshotState<ObwSweepRow[]>(
    () => initial.rows, (v) => { store.snap().rows = v; store.persist() },
  )
  const [settleMs, setSettleMs] = useSnapshotState<number>(
    () => initial.settleMs, (v) => { store.snap().settleMs = v; store.persist() },
  )
  const [limits, setLimits] = useSnapshotState<ObwLimitSettings>(
    () => initial.limits, (v) => { store.snap().limits = v; store.persist() },
  )
  const [capture, setCapture] = useSnapshotState<ObwCaptureSettings>(
    () => initial.capture, (v) => { store.snap().capture = v; store.persist() },
  )
  const settings: ObwSettings = { rows, settleMs, limits, capture }
  const preflight = useInstrumentPreflight(obwTest.instruments(settings))
  const [focusKey, setFocusKey] = useState<string | null>(null)
  const addFocus = useAddRowFocus(rows.length)
  /** The results row the chart shows; null follows the newest. */
  const [picked, setPicked] = useState<number | null>(null)
  const [analyzerOpen, setAnalyzerOpen] = useState(false)

  const addRow = () => {
    addFocus.request(rows.length)
    const last = rows[rows.length - 1] ?? DEFAULT_ROW
    setRows((arr) => [...arr, { ...last, freq: '' }])
  }
  const removeRow = (i: number) => setRows((arr) => arr.filter((_, j) => j !== i))
  const updateRow = (i: number, patch: Partial<ObwSweepRow>) =>
    setRows((arr) => arr.map((x, j) => (j === i ? { ...x, ...patch } : x)))

  const plan: PlanPoint[] = obwTest.plan(settings)
  const estimatedRunMs = obwTest.estimateMs(settings, plan)
  const problem = obwTest.problem(settings)

  const run = useAutomationRun<PlanPoint, ObwResultRow>({
    reporterName: 'Occupied BW automation',
    live: { id: RUN_ID, detail: 'LoRa Occupied BW', pageId: 'lora-obw' },
    loadResults: () => obwPageSnapshot.results ?? [],
    saveResults,
    plan,
    freqMhz: obwTest.freqMhz,
    plannedMs: estimatedRunMs,
    ready: problem == null,
    preflight,
    wire: () => wireStep(obwTest, settings),
    onStart: () => setPicked(null),
    parseCsv: parseObwCsv,
    onControlsChange,
  })
  const { results, running } = run
  const shownIdx = picked != null && picked < results.length ? picked : results.length - 1
  const shown = shownIdx >= 0 ? results[shownIdx] : null
  // While a point holds, its trace as the analyzer has it now.
  const live = useObwLive(running, RUN_ID)

  // Not memoised by hand: the compiler does, keyed on the picked row.
  const renderRow = (r: ObwResultRow, i: number) => (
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
      <TableCell sx={NUM_CELL_SX}>{r.freq_mhz.toFixed(3)}</TableCell>
      <TableCell sx={NUM_CELL_SX}>{BW_KHZ[r.bandwidth] ?? r.bandwidth}</TableCell>
      <TableCell sx={NUM_CELL_SX}>{r.datarate}</TableCell>
      <TableCell sx={NUM_CELL_SX}>{r.set_power_dbm}</TableCell>
      <TableCell sx={NUM_CELL_SX}>{kHz(r.obw_hz)}</TableCell>
      <TableCell sx={NUM_CELL_SX}>
        <Box component="span" sx={{ color: 'text.secondary' }}>{r.x_db} dB · </Box>{kHz(r.xdb_hz)}
      </TableCell>
      <TableCell sx={NUM_CELL_SX}>{kHz(r.center_offset_hz, 2)}</TableCell>
      <TableCell sx={NUM_CELL_SX}>{fmt(r.peak_dbm, 1)}</TableCell>
      <TableCell sx={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={r.limit_label}>
        {r.limit_label || ''}
      </TableCell>
      <TableCell><VerdictMark verdict={r.verdict} /></TableCell>
      <TableCell
        sx={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
        title={r.error ?? r.note}
      >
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
      <SweepCard
        running={running}
        totalPoints={run.totalPoints}
        completedPoints={run.completedPoints}
        startedAt={run.startedAt}
        plannedRunMs={estimatedRunMs}
        controls={<SettleField value={settleMs} onChange={setSettleMs} disabled={running} />}
        onAdd={addRow}
        cols={COLS}
        minTableW={MIN_TABLE_W}
        heads={<>
          <ColHead label="Freq" hint="MHz" />
          <ColHead label="Power" hint="dBm" />
          <ColHead label="Bandwidth" />
          <ColHead label="SF" hint={`${SF_MIN} to ${SF_MAX}`} />
        </>}
        bodyRef={addFocus.bodyRef}
        syntaxHint={SYNTAX_HINT}
        syntaxLine={SYNTAX_LINE}
        estimate={run.totalPoints > 0 && <SettleEstimate ms={estimatedRunMs} settleMs={settleMs} />}
      >
        {rows.map((r, i) => {
          const freqs = parseRangeSpec(r.freq).filter((f) => f > 0)
          const badFreq = r.freq.trim() !== '' && freqs.length === 0
          const badPower = r.power.trim() !== '' && parseRangeSpec(r.power, Number(DEFAULT_POWER)).length === 0
          return (
            <SweepRowShell
              key={i} index={i} cols={COLS} points={rowPoints(r, settings).length}
              onRemove={() => removeRow(i)} disabled={running}
            >
              <TextField
                size="small" sx={CELL_SX} value={r.freq} placeholder="915 or 902.3,915"
                inputRef={addFocus.inputRef(i)} disabled={running} error={badFreq}
                onChange={(e) => updateRow(i, { freq: e.target.value })}
                onFocus={(e) => { selectOnFocus(e); setFocusKey(`${i}-freq`) }}
                onBlur={() => setFocusKey((k) => (k === `${i}-freq` ? null : k))}
                InputProps={{
                  endAdornment: (
                    <ValidationAdornment
                      show={shouldShowValidation(r.freq, !badFreq, focusKey === `${i}-freq`)}
                      message={r.freq.trim() === '' ? 'Enter a value' : 'Invalid. Try 915 or 902.3,915'}
                    />
                  ),
                }}
              />
              <TextField
                size="small" sx={CELL_SX} value={r.power} placeholder="14" disabled={running} error={badPower}
                onChange={(e) => updateRow(i, { power: e.target.value })} onFocus={selectOnFocus}
              />
              <TextField
                size="small" select sx={CELL_SX} value={r.bandwidth} disabled={running}
                onChange={(e) => updateRow(i, { bandwidth: Number(e.target.value) })}
              >
                {BW_OPTIONS.map((bw) => <MenuItem key={bw.code} value={bw.code}>{bw.label}</MenuItem>)}
              </TextField>
              <NumberField
                size="small" sx={CELL_SX} value={r.datarate} disabled={running} error={!sfValid(r)}
                onChange={(e) => updateRow(i, { datarate: Math.round(Number(e.target.value) || 0) })}
                inputProps={{ min: SF_MIN, max: SF_MAX, step: 1 }}
                InputProps={{
                  endAdornment: <ValidationAdornment show={!sfValid(r)} message={`SF ${SF_MIN}-${SF_MAX}`} />,
                }}
              />
            </SweepRowShell>
          )
        })}
      </SweepCard>

      {/* Measure on the left, the trace on the right as the analyzer's own
          screen: the limits beside what they are judged on. Stacked on a
          narrow window. */}
      <Box
        sx={{
          // Both cards the same height; the screen takes the larger share.
          display: 'grid', gap: `${GRID_GAP}px`, alignItems: 'stretch',
          gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 3fr) minmax(0, 7fr)' },
        }}
      >
        <Stack spacing={`${GRID_GAP}px`} sx={{ minWidth: 0, display: 'flex' }}>
          <Section
            title="Measure"
            panel
            grow
            action={
              <Stack direction="row" alignItems="center" spacing={1} sx={{ minWidth: 0 }}>
                <Typography
                  noWrap title={problem ?? undefined}
                  sx={{ ...TEXT.micro, color: 'error.main', minWidth: 0 }}
                >
                  {problem ? `Cannot run: ${problem}` : ''}
                </Typography>
                <Tooltip title="Analyzer settings">
                  <span>
                    <IconButton
                      size="small" aria-label="Analyzer settings" disabled={running}
                      onClick={() => setAnalyzerOpen(true)}
                    >
                      <TuneIcon sx={{ fontSize: 18 }} />
                    </IconButton>
                  </span>
                </Tooltip>
              </Stack>
            }
          >
            <LimitsFields
              l={limits} disabled={running}
              set={(patch) => setLimits({ ...limits, ...patch })}
            />
          </Section>
          <ObwAnalyzerModal
            open={analyzerOpen} onClose={() => setAnalyzerOpen(false)}
            capture={capture} onSave={setCapture} etsi={limits.profile === 'etsi'}
          />
        </Stack>
          <Section title="Trace" panel>
            <ObwTraceChart
              row={live ? live.row : shown}
              live={live ? `Live · ${live.held_s.toFixed(1)} / ${live.hold_s.toFixed(1)} s` : running ? 'Live · waiting for the hold' : undefined}
            />
          </Section>
      </Box>

      {/* A floor for the table: the page scrolls rather than squeeze it. */}
      <Box sx={{ flex: '1 0 auto', minHeight: 320, display: 'flex', flexDirection: 'column' }}>
      <ResultsCard
        guard={run.guard}
        results={results}
        running={running}
        totalPoints={run.totalPoints}
        onExport={() => downloadCsv(results, bleStatus?.address ?? null)}
        report={() => obwTest.report(settings, results)}
        onImport={(f) => void run.importFile(f)}
        onClear={() => { run.replaceResults([]); setPicked(null) }}
        minWidth={RESULT_MIN_W}
        colWidths={RESULT_COLS}
        heads={<>
          <HeadCell label="#" numeric />
          <HeadCell label="Freq" unit="MHz" numeric />
          <HeadCell label="BW" unit="kHz" numeric />
          <HeadCell label="SF" numeric />
          <HeadCell label="Set" unit="dBm" numeric />
          <HeadCell label="OBW" unit="kHz" numeric />
          <HeadCell label="x dB BW" unit="kHz" numeric />
          <HeadCell label="Δc" unit="kHz" numeric />
          <HeadCell label="Peak" unit="dBm" numeric />
          <HeadCell label="Limit" />
          <HeadCell label="Verdict" />
          <HeadCell label="Note" />
        </>}
        renderRow={renderRow}
      />
      </Box>
      {preflight.dialog}
    </Stack>
  )
}
