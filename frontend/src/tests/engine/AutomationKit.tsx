/**
 * The layout half of a sweep panel, shared by the five automation panels:
 * the Sweep card (plan rows, Settle, Add, the syntax line and the estimate)
 * and the Results card (tally, table, and `ResultsToolbar`: Graph / Export /
 * Add to report / Import | Undo / Clear). The run half is `useAutomationRun`.
 *
 * Each panel still owns what is its own: the columns of its sweep rows and
 * results table, extra header controls (unit, bands, tone), and the
 * estimate's wording.
 */
import { ResultsFloor } from '../../ui/ResultsFloor'
import { memo, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { collapseRows } from '../../lib/expandRows'
import { createPortal } from 'react-dom'
import {
  Box, Button, Divider, IconButton, Popover, Stack, Table, TableBody, TableHead, TableRow,
  Tooltip, Typography,
} from '@mui/material'
import AddIcon from '@mui/icons-material/AddRounded'
import DeleteIcon from '@mui/icons-material/DeleteRounded'
import DeleteSweepIcon from '@mui/icons-material/DeleteSweepRounded'
import DownloadIcon from '@mui/icons-material/DownloadRounded'
import ShowChartIcon from '@mui/icons-material/ShowChartRounded'
import SettingsIcon from '@mui/icons-material/SettingsRounded'
import UploadIcon from '@mui/icons-material/UploadRounded'
import WarningAmberIcon from '@mui/icons-material/WarningAmberRounded'
import { AddToReport } from '../../components/reports/AddToReport'
import type { ReportEntryDraft } from '../../api/reports'
import { TopProgress } from '../../components/TopProgress'
import { formatDuration } from '../../lib/async'
import { MIN_SETTLE_MS, clampSettleMs } from '../../lib/settle'
import { tallyVerdicts } from '../../lib/verdict'
import {
  CONTROL_H, FollowLatest, MiniAction, ModalShell, Section, TEXT, VerdictTally, useFollowBottom,
  type VerdictFilter,
} from '../../ui'
import { RunTiming } from '../../ui/RunTiming'
import type { JudgedRow, ResultsGuard } from './useAutomationRun'
import UndoIcon from '@mui/icons-material/UndoRounded'
import {
  LONG_SETTLE_MS, MENU_LABEL_W, PANEL_HEIGHT, PANEL_MIN_HEIGHT, SweepActionsSlot, SweepCompactContext,
  SweepMenuContext, withoutIndex,
} from './automationLayout'
import { NumberField } from '../../ui/NumberField'

/** Column heading, in the same shape as `LabeledField`: name, then a quieter
 *  unit or range beside it. */
export function ColHead({ label, hint }: { label: string; hint?: string }) {
  return (
    <Typography
      component="span"
      // Read by SweepCard to name each row's field after its column.
      data-col-label={label}
      sx={{
        fontSize: 13, fontWeight: 500, color: 'text.primary',
        // Truncate rather than run into the next column. A hint that outgrew
        // its column used to sit on top of the heading beside it.
        display: 'block', whiteSpace: 'nowrap', overflow: 'hidden',
        textOverflow: 'ellipsis',
      }}
    >
      {label}
      {hint && (
        <Box
          component="span"
          sx={{ ml: 0.5, fontSize: 12, fontWeight: 400, color: 'text.secondary' }}
        >
          {hint}
        </Box>
      )}
    </Typography>
  )
}

/** A small labelled number field for the Sweep card's heading: Settle, Tone. */
export function HeaderField({ label, unit, children }: { label: string; unit: string; children: ReactNode }) {
  const inMenu = useContext(SweepMenuContext)
  if (inMenu) {
    return (
      <Stack direction="row" alignItems="center" spacing={0.75}>
        <Typography sx={{ fontSize: 13, color: 'text.secondary', width: MENU_LABEL_W, flexShrink: 0 }}>{label}</Typography>
        {children}
        <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{unit}</Typography>
      </Stack>
    )
  }
  return (
    <Stack direction="row" alignItems="center" spacing={0.75}>
      <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{label}</Typography>
      {children}
      <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{unit}</Typography>
    </Stack>
  )
}

/**
 * Settle, in the Sweep card's heading. It is the one thing there that is
 * genuinely run-wide: it is about instrument timing, not about the signal or
 * the channel, so it stays out of the table.
 */
export function SettleField({ value, onChange, disabled }: {
  value: number
  onChange: (update: number | ((v: number) => number)) => void
  disabled: boolean
}) {
  return (
    <HeaderField label="Settle" unit="ms">
      <NumberField
        size="small"
        value={value}
        onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))}
        // Clamped once the operator leaves the field, not while typing: a
        // value below the floor is a step on the way to a larger one.
        onBlur={() => onChange((v) => clampSettleMs(v))}
        disabled={disabled}
        inputProps={{ min: MIN_SETTLE_MS, step: 50 }}
        // The heading's one control height, shared with the segmented
        // choice and the text actions beside it; the theme's small input
        // is 32.
        sx={{ width: 84, '& .MuiInputBase-root': { height: CONTROL_H.sm } }}
      />
    </HeaderField>
  )
}

/** The plan's cost before it runs: settle dominates, so a long one is
 *  flagged -- it looks identical to a hung run. */
export function SettleEstimate({ ms, settleMs, suffix }: { ms: number; settleMs: number; suffix?: string }) {
  const long = settleMs >= LONG_SETTLE_MS
  return (
    <Typography
      sx={{
        ...TEXT.micro,
        whiteSpace: 'nowrap',
        flexShrink: 0,
        color: long ? 'warning.main' : 'text.secondary',
      }}
    >
      {long && <WarningAmberIcon sx={{ fontSize: 14, verticalAlign: '-2px', mr: 0.5 }} />}
      ≈ {formatDuration(ms)}{suffix}
    </Typography>
  )
}

/** One plan row: the panel's fields, its point count, Remove.
 *
 *  No row number: nothing refers to a plan row by it (a problem marks the
 *  field itself), so "1. 2. 3." was only a column of grey to read past.
 *  The results tables keep their #, which the log's "point 7" points at.
 *  Every panel's COLS still starts with the old index track; `withoutIndex`
 *  drops it here and in the heading. */
export function SweepRowShell({ index, cols, points, readout, onRemove, disabled, children }: {
  index: number
  cols: string
  points: number
  /** In place of the plain point count, for a row that also states what its
   *  first value resolved to. */
  readout?: ReactNode
  onRemove: () => void
  disabled: boolean
  children: ReactNode
}) {
  const compact = useContext(SweepCompactContext)
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: withoutIndex(cols), gap: 1, alignItems: 'center' }}>
      {children}
      {/* Compact, just the count: the other-unit readout (an EARFCN beside
          MHz, a frequency beside a channel) crowded a sequence step's row. */}
      {(compact ? null : readout) ?? (
        // "points", the heading's word for the same count.
        <Typography sx={{ fontSize: 12, color: 'text.secondary', whiteSpace: 'nowrap' }}>
          {points} point{points === 1 ? '' : 's'}
        </Typography>
      )}
      {/* Pinned to the right edge, on the card's own fill, so when a narrow
          panel scrolls the row sideways the key that removes it stays in
          reach. */}
      <Box sx={{ display: 'flex', position: 'sticky', right: 0, zIndex: 1, bgcolor: 'background.paper' }}>
        <Tooltip title="Remove row">
          <span>
            <IconButton
              size="small"
              aria-label={`Remove row ${index + 1}`}
              onClick={onRemove}
              disabled={disabled}
            >
              <DeleteIcon sx={{ fontSize: 18 }} />
            </IconButton>
          </span>
        </Tooltip>
      </Box>
    </Box>
  )
}

/**
 * The Sweep settings key: a gear that opens the sweep's settings as named
 * rows (SweepMenuContext). One menu on every sweep, on the page and in a
 * Test Sequence step; a page that builds its own heading (Frequency
 * Accuracy) uses it as well.
 */
export function SweepSettingsMenu({ disabled, title = 'Sweep settings', children }: {
  disabled?: boolean
  /** The menu's name, on its key and at its top ("Measure settings"). */
  title?: string
  children: ReactNode
}) {
  const [settingsAt, setSettingsAt] = useState<HTMLElement | null>(null)
  return (
    <>
      <Tooltip title={title}>
        <span>
          <IconButton
            size="small"
            aria-label={title}
            aria-haspopup="dialog"
            disabled={disabled}
            onClick={(e) => setSettingsAt(e.currentTarget)}
          >
            <SettingsIcon sx={{ fontSize: 18 }} />
          </IconButton>
        </span>
      </Tooltip>
      <Popover
        open={!!settingsAt}
        anchorEl={settingsAt}
        onClose={() => setSettingsAt(null)}
        // Grows out of the key that opened it.
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: { sx: { p: 1.75, mt: 0.5, borderRadius: '12px' } } }}
      >
        <Stack spacing={1.25} alignItems="stretch" sx={{ minWidth: 248 }}>
          <Typography sx={{ ...TEXT.label, fontWeight: 600 }}>{title}</Typography>
          <SweepMenuContext.Provider value>{children}</SweepMenuContext.Provider>
        </Stack>
      </Popover>
    </>
  )
}

/**
 * The Sweep card: heading (point count, the panel's controls, Add), column
 * headings, rows, and a footer with the syntax line and the run's cost.
 */
export function SweepCard({
  running, totalPoints, completedPoints, plannedRunMs, startedAt = null, controls, onAdd,
  cols, minTableW, heads, bodyRef, syntaxHint, syntaxLine, estimate, compact, children,
}: {
  running: boolean
  totalPoints: number
  completedPoints: number
  plannedRunMs: number
  /** When the backend started the run (epoch ms), so elapsed survives a reload. */
  startedAt?: number | null
  /** Between the point count and Add: unit, bands, Settle, Tone. */
  controls: ReactNode
  onAdd: () => void
  /** One grid template shared by the header and every row, so the two
   *  cannot drift apart the way per-cell fixed widths do. */
  cols: string
  minTableW: number
  /** The column headings, without the leading index and trailing two cells. */
  heads: ReactNode
  bodyRef: RefObject<HTMLDivElement | null>
  /** The range-spec syntax, whole, for the tooltip on the footer line. */
  syntaxHint: ReactNode
  /** The same, cut down so it fits a 1440 window with the inspector open. */
  syntaxLine: string
  /** The cost before a run, or null to show nothing. */
  estimate: ReactNode
  /**
   * Inside something that is already a card (a Test Sequence step): no
   * border or heading, only as tall as its rows, and the heading's controls
   * behind a settings key -- the keys go to `SweepActionsSlot` when one is
   * given. The floor that keeps a page's Results card still has nothing under
   * it to keep still here.
   */
  compact?: boolean
  children: ReactNode
}) {
  const slot = useContext(SweepActionsSlot)
  const count = (
    <Typography sx={{ fontSize: 12, color: 'text.secondary', whiteSpace: 'nowrap' }}>
      {totalPoints} point{totalPoints === 1 ? '' : 's'}
    </Typography>
  )
  const add = (
    <MiniAction startIcon={<AddIcon />} onClick={onAdd} disabled={running}>
      Add
    </MiniAction>
  )
  // Each row's fields named after their column, for assistive tech: the
  // heads are a separate grid above the rows, so a screen reader heard "edit
  // text, 14" with no column and no row. Read off the rendered heads rather
  // than passed in, so every panel gets it without listing its columns twice.
  // A field that already has a name keeps it.
  const headsRef = useRef<HTMLDivElement | null>(null)
  const rowsRef = useRef<HTMLDivElement | null>(null)
  useLayoutEffect(() => {
    const heads = headsRef.current
    const rows = rowsRef.current
    if (!heads || !rows) return
    const names = [...heads.children].map((c) =>
      (c.querySelector('[data-col-label]') ?? c).getAttribute?.('data-col-label') ?? '')
    ;[...rows.children].forEach((row, r) => {
      ;[...row.children].forEach((cell, j) => {
        const name = names[j]
        if (!name) return
        const field = cell.querySelector<HTMLElement>('input:not([type=hidden]), [role=combobox]')
        if (!field) return
        // Marked as ours, so a renumbered row is renamed and a field the
        // panel named itself is left alone.
        if (field.getAttribute('aria-label') && field.dataset.autoLabel == null) return
        field.dataset.autoLabel = ''
        field.setAttribute('aria-label', `${name}, row ${r + 1}`)
      })
    })
  })

  const body = (
    <>
      <Box ref={bodyRef} sx={{ flexGrow: 1, minHeight: 0, overflowY: 'auto', overflowX: 'auto' }}>
        {/* Less the old index track and its gap (see SweepRowShell). */}
        <Box sx={{ minWidth: minTableW - 28 }}>
          {/* Compact, heads sit 4 px over the inputs as a LabeledField's label
              does, so a step's tabs all put their controls at one height. */}
          <Box ref={headsRef} sx={{ display: 'grid', gridTemplateColumns: withoutIndex(cols), gap: 1, alignItems: 'end', mb: compact ? 0.5 : 0.75 }}>
            {heads}
            <Box />
            <Box />
          </Box>
          <Stack ref={rowsRef} spacing={0.75}>{children}</Stack>
        </Box>
      </Box>

      {/* The syntax and the cost, under a page's sweep. Not in a compact
          one: a Test Sequence step's row already states its points and
          time, and the line only crowded the step. */}
      {!compact && (
        <Stack
          direction="row"
          justifyContent="space-between"
          spacing={2}
          sx={{ mt: 1, pt: 1, borderTop: 1, borderColor: 'divider', flexShrink: 0 }}
        >
          {/* Shrinks and ellipsizes rather than pushing the estimate out of the
              panel: both used to be nowrap in a fixed-height box, and the
              estimate was the one that got clipped. The full text is on hover. */}
          <Tooltip title={syntaxHint} placement="top-start">
            <Typography
              sx={{
                fontSize: 12, color: 'text.secondary', whiteSpace: 'nowrap',
                minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis',
              }}
            >
              {syntaxLine}
            </Typography>
          </Tooltip>
          {/* A long run looks identical to a hung one, so state the cost up
              front rather than letting the operator guess. */}
          {running ? (
            <RunTiming
              running={running}
              completed={completedPoints}
              total={totalPoints}
              plannedTotalMs={plannedRunMs}
              startedAt={startedAt}
              sx={{ flexShrink: 0 }}
            />
          ) : estimate}
        </Stack>
      )}
    </>
  )

  // Settle, tone, channel unit, bands: set once and left, so they sit behind
  // a key that opens them where it is, as named rows, rather than taking the
  // heading as a line of bare controls -- LTE's Bands was a lone glyph there
  // nobody read as Bands. One menu on the page and in a Test Sequence step.
  const settingsKey = <SweepSettingsMenu disabled={running}>{controls}</SweepSettingsMenu>

  if (compact) {
    const keys = (
      <Stack direction="row" alignItems="center" spacing={0.75}>
        {count}
        {settingsKey}
        {add}
      </Stack>
    )
    return (
      <Box sx={{ maxHeight: PANEL_HEIGHT, display: 'flex', flexDirection: 'column', flexShrink: 0 }}>
        {slot
          ? createPortal(keys, slot)
          : <Stack direction="row" justifyContent="flex-end" sx={{ mb: 1 }}>{keys}</Stack>}
        <SweepCompactContext.Provider value>{body}</SweepCompactContext.Provider>
      </Box>
    )
  }

  return (
    <Box
      sx={{
        maxHeight: PANEL_HEIGHT, minHeight: PANEL_MIN_HEIGHT,
        display: 'flex', flexDirection: 'column', flexShrink: 0,
      }}
    >
      {/* Same bar the Mode Sweep pins under the top bar. Fixed, so it takes
          no room here, and it disappears with the tab or page it is on. */}
      <TopProgress
        pct={totalPoints > 0 ? (completedPoints / totalPoints) * 100 : 0}
        hidden={!running}
      />
      <Section
        title="Sweep"
        panel
        grow
        action={
          <Stack direction="row" alignItems="center" spacing={0.75}>
            {count}
            {settingsKey}
            {add}
          </Stack>
        }
      >
        {body}
      </Section>
    </Box>
  )
}

/** A results row, memoised: a run appends one row at a time to a table
 *  that can hold hundreds. */
const ResultRow = memo(function ResultRow<Row>({ r, i, render }: {
  r: Row
  i: number
  render: (r: Row, i: number) => ReactNode
}) {
  return <>{render(r, i)}</>
}) as <Row>(p: { r: Row; i: number; render: (r: Row, i: number) => ReactNode }) => ReactNode

/**
 * The Results card's keys, in the one order every results panel uses:
 *
 *     Graph · Export · Add to report · Import  |  Undo · Clear
 *
 * Its own component so a panel that draws its own results table (Frequency
 * Accuracy) still gets the same keys in the same places; the toolbars had
 * drifted, with Graph, Import and Add to report on some pages and not others
 * for no reason the operator could see. A key a page cannot offer is left out
 * and the rest keep their order: there is no ghost Graph on a page with
 * nothing to plot.
 */
export function ResultsToolbar({
  onGraph, empty, running, onExport, report, onAdded, onImport, undo, onClear,
}: {
  /** Absent on a panel without a graph. */
  onGraph?: () => void
  /** No rows: nothing to graph, export, add or clear. */
  empty: boolean
  /** A run is filling the table: nothing may replace or discard it. */
  running: boolean
  onExport: () => void
  /** The table as Export writes it, into a product's report. */
  report: () => ReportEntryDraft
  onAdded?: () => void
  /** Absent on a panel that cannot read its export back. */
  onImport?: (f: File) => void
  /** Absent on a panel with no undo. */
  undo?: { disabled: boolean; title?: string; onUndo: () => void }
  onClear: () => void
}) {
  const fileInput = useRef<HTMLInputElement | null>(null)
  return (
    <Stack direction="row" alignItems="center" spacing={0.75} sx={{ minWidth: 0 }}>
      {onGraph && (
        <MiniAction startIcon={<ShowChartIcon />} onClick={onGraph} disabled={empty}>
          Graph
        </MiniAction>
      )}
      <MiniAction startIcon={<DownloadIcon />} onClick={onExport} disabled={empty}>
        Export
      </MiniAction>
      <AddToReport disabled={empty || running} build={report} onAdded={onAdded} />
      {onImport && (
        <>
          <MiniAction
            startIcon={<UploadIcon />}
            onClick={() => fileInput.current?.click()}
            disabled={running}
          >
            Import
          </MiniAction>
          <input
            ref={fileInput}
            type="file"
            accept=".csv"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0]
              // Reset first: re-picking the same file fires no change event
              // otherwise, so a second import would look ignored.
              e.target.value = ''
              if (f) onImport(f)
            }}
          />
        </>
      )}
      {/* Clear last and apart: it is the one action here that throws
          results away, and it used to sit between Import and Graph. */}
      <Divider orientation="vertical" flexItem sx={{ mx: 0.5, my: 0.5 }} />
      {/* Always drawn, greyed when there is nothing to undo, so it never
          pushes Clear along when it appears. */}
      {undo && (
        <MiniAction
          startIcon={<UndoIcon />}
          disabled={undo.disabled || running}
          onClick={undo.onUndo}
          title={undo.title}
        >
          Undo
        </MiniAction>
      )}
      <MiniAction
        tone="destructive"
        startIcon={<DeleteSweepIcon />}
        onClick={onClear}
        disabled={empty || running}
      >
        Clear
      </MiniAction>
    </Stack>
  )
}

/**
 * The Results card: actions, the verdict tally (which also filters), and the
 * table, following the newest row unless the operator has scrolled up.
 */
export function ResultsCard<Row extends JudgedRow>({
  results, running, totalPoints, onGraph, onExport, report, onImport, onClear,
  minWidth, colWidths, heads, renderRow, guard,
}: {
  /** Undo for Clear and Import, and the ask before a run replaces unsaved
   *  results. */
  guard?: ResultsGuard<Row>
  results: Row[]
  running: boolean
  totalPoints: number
  /** Absent on a panel without a graph. */
  onGraph?: () => void
  onExport: () => void
  /** The table as Export writes it, into a product's report. */
  report: () => ReportEntryDraft
  onImport: (f: File) => void
  onClear: () => void
  /** The width under which the table scrolls sideways rather than cut a
   *  heading or a value. */
  minWidth: number
  /** One per column, `#` first: px, or a share of the table. */
  colWidths: Array<number | string>
  heads: ReactNode
  /** One `<TableRow>`. Must be stable (module-level), or every row
   *  re-renders on every point. */
  renderRow: (r: Row, i: number) => ReactNode
}) {
  const scrollRef = useRef<HTMLDivElement | null>(null)
  // Follow the newest row, unless the operator has scrolled up to read one.
  const follow = useFollowBottom(scrollRef, results.length)

  // The tally's keys filter the table. A filter whose rows are all gone --
  // Clear, a new run -- falls back to everything rather than leaving an
  // empty table with a key still lit.
  const [verdictFilter, setVerdictFilter] = useState<VerdictFilter>('all')
  const t = tallyVerdicts(results)
  const shown: VerdictFilter = verdictFilter !== 'all' && t[verdictFilter as 'pass' | 'fail'] === 0
    ? 'all'
    : verdictFilter

  // One step back from Clear or Import. Dropped once a run starts, which
  // has its own guard (the ask before Run).
  const [undo, setUndo] = useState<{ label: string; rows: Row[]; saved: boolean } | null>(null)
  const [wasRunning, setWasRunning] = useState(running)
  if (running !== wasRunning) {
    setWasRunning(running)
    if (running) setUndo(null)
  }
  const keep = (label: string) => {
    collapseRows(scrollRef.current)
    if (guard) setUndo({ label, rows: results, saved: !guard.unsaved })
  }
  // Rows keep their index across runs, so a row opened (lib/expandRows) in
  // the last run would stay open on the new run's point.
  useEffect(() => { if (running) collapseRows(scrollRef.current) }, [running])

  const empty = results.length === 0
  return (
    <>
    {guard && (
      <ModalShell
        open={guard.confirm.open}
        onClose={guard.confirm.cancel}
        title="Replace unsaved results?"
        maxWidth="xs"
        footer={{
          secondary: <Button onClick={guard.confirm.cancel} autoFocus>Keep them</Button>,
          primary: <Button variant="contained" color="error" onClick={guard.confirm.go}>Run and replace</Button>,
        }}
      >
        <Typography sx={{ fontSize: 14, lineHeight: 1.5 }}>
          The table holds {guard.confirm.points} point{guard.confirm.points === 1 ? '' : 's'} that
          were not exported or added to a report. A new run replaces them, and this is the only copy.
        </Typography>
      </ModalShell>
    )}
    <ResultsFloor>
      <Section
        title="Results"
        panel
        grow
        action={
          <ResultsToolbar
            onGraph={onGraph}
            empty={empty}
            running={running}
            onExport={() => { onExport(); guard?.markSaved() }}
            report={report}
            onAdded={guard?.markSaved}
            onImport={(f) => { keep('Undo import'); onImport(f) }}
            undo={guard && {
              disabled: !undo,
              title: undo?.label,
              onUndo: () => {
                if (!undo) return
                guard.restore(undo.rows)
                if (undo.saved) guard.markSaved()
                setUndo(null)
              },
            }}
            onClear={() => { keep('Undo clear'); onClear() }}
          />
        }
      >
        {/* Shown with zeros before the first result too, so the first row of
            a run lands in a table that is already where it will stay. */}
        <VerdictTally
          pass={t.pass}
          fail={t.fail}
          na={results.length - t.total}
          measured={results.length}
          planned={running ? totalPoints : undefined}
          filter={shown}
          onFilter={setVerdictFilter}
        />

        {/* No "no data yet" line: the table itself, header and an empty body,
            so the panel looks the same before the first row as after. */}
        <Box ref={scrollRef} sx={{ flexGrow: 1, minHeight: 0, overflowY: 'scroll', overflowX: 'auto' }}>
          <Table size="small" stickyHeader sx={{ tableLayout: 'fixed', width: '100%', minWidth }}>
            <colgroup>
              {colWidths.map((w, i) => <col key={i} style={{ width: w }} />)}
            </colgroup>
            <TableHead>
              <TableRow>{heads}</TableRow>
            </TableHead>
            <TableBody>
              {/* Filtered by the tally's keys; each row keeps its own index,
                  so "#7" is still the seventh point. */}
              {results.map((r, i) => (shown === 'all' || r.verdict === shown) && (
                <ResultRow key={i} r={r} i={i} render={renderRow} />
              ))}
            </TableBody>
          </Table>
          <FollowLatest follow={follow} />
        </Box>
      </Section>
    </ResultsFloor>
    </>
  )
}
