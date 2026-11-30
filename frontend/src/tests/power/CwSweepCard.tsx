/**
 * The LoRa CW sweep table: frequency, power, PA mode and tolerance per row,
 * with its settle and the run's progress. Shared by the CW page and the
 * Voltage Sweep page, which runs the same points at each supply voltage --
 * one editor, so a row means the same thing on both.
 */
import { useState, type ReactNode } from 'react'
import { Box, MenuItem, Stack, TextField } from '@mui/material'
import { ValidationAdornment, shouldShowValidation } from '../../components/ValidationAdornment'
import { parseRangeSpec } from '../../lib/numericList'
import { selectOnFocus } from '../../lib/selectOnFocus'
import type { AutomationSweepRow } from '../../store/powerPageStore'
import { ColHead, SettleEstimate, SettleField, SweepCard, SweepRowShell } from '../engine/AutomationKit'
import { CELL_SX, useAddRowFocus } from '../engine/automationLayout'
import { PA_MODE_LABEL } from './csv'
import { DEFAULT_POWER, DEFAULT_ROW, marginValid, rowPoints } from './sweepTest'

type SweepRow = AutomationSweepRow

/**
 * Sweep table columns.
 *
 * The range-spec columns flex and the pickers stay fixed, so the table fills
 * the panel without the five inputs becoming equal-width — a picker stretched
 * to match a text field reads as a form inflated to fill space.
 */
// 120 px floors on the two spec columns (was 150): the rows then need 600 px,
// which is under what the panel has inside its padding on a 1280 px laptop
// with the log docked, so the sweep does not scroll sideways there. Tolerance
// is one short number, fixed at 80 like the other three sweep pages, and the
// points readout gets 64 for "128 points".
// Tolerance is 104 px: its heading, "Tolerance ± dB", has to fit whole --
// at 80 it was cut to "Tolerance ±…".
const COLS = '20px minmax(120px, 1fr) minmax(120px, 1fr) 116px 104px 64px 32px'
export const CW_MIN_TABLE_W = 624

// The range-spec syntax under the table. Built once for both the footer
// line and its tooltip, which shows it whole when the line is cut short.
const SYNTAX_HINT = (
  <>
    Freq / Power: "915" · "900-930" · "900-930:5" · "902.3,915,927.5"
    <Box component="span" sx={{ ml: 1.5 }}>
      Tolerance: within ± dB of the set power · blank for no verdict
    </Box>
  </>
)
const SYNTAX_LINE = 'Freq / Power: "915" · "900-930" · "900-930:5" · "902.3,915" · Tolerance blank = no verdict'

interface Props {
  rows: SweepRow[]
  setRows: (next: SweepRow[] | ((prev: SweepRow[]) => SweepRow[])) => void
  settleMs: number
  setSettleMs: (update: number | ((v: number) => number)) => void
  running: boolean
  compact?: boolean
  totalPoints: number
  completedPoints: number
  startedAt: number | null
  plannedRunMs: number
  /** How many times each row's points run: once on the CW page, once per
   *  supply voltage on the Voltage Sweep page. The row's count says so. */
  repeat?: number
  /** Beside the settle, for a page that adds its own run-wide setting. */
  controls?: ReactNode
}

export function CwSweepCard({
  rows, setRows, settleMs, setSettleMs, running, compact = false,
  totalPoints, completedPoints, startedAt, plannedRunMs, repeat = 1, controls,
}: Props) {
  const [focusKey, setFocusKey] = useState<string | null>(null)
  const addFocus = useAddRowFocus(rows.length)

  const addRow = () => {
    // Index the new row will land at. Recorded before the update rather than
    // inside it, so the updater stays free of side effects. The new row copies
    // the last one's settings: adding a frequency to an existing sweep is far
    // more common than starting a different kind of measurement.
    addFocus.request(rows.length)
    const last = rows[rows.length - 1] ?? DEFAULT_ROW
    setRows((arr) => [...arr, { ...last, freq: '' }])
  }
  const removeRow = (i: number) => setRows((arr) => arr.filter((_, j) => j !== i))
  const updateRow = (i: number, patch: Partial<SweepRow>) =>
    setRows((arr) => arr.map((x, j) => (j === i ? { ...x, ...patch } : x)))

  return (
    <SweepCard
      compact={compact}
      running={running}
      totalPoints={totalPoints}
      completedPoints={completedPoints}
      startedAt={startedAt}
      plannedRunMs={plannedRunMs}
      controls={controls
        ? <Stack direction="row" spacing={1.5} alignItems="flex-end">{controls}<SettleField value={settleMs} onChange={setSettleMs} disabled={running} /></Stack>
        : <SettleField value={settleMs} onChange={setSettleMs} disabled={running} />}
      onAdd={addRow}
      cols={COLS}
      minTableW={CW_MIN_TABLE_W}
      heads={<>
        <ColHead label="Freq" hint="MHz" />
        <ColHead label="Power" hint="dBm" />
        <ColHead label="PA mode" />
        <ColHead label="Tolerance" hint="± dB" />
      </>}
      bodyRef={addFocus.bodyRef}
      syntaxHint={SYNTAX_HINT}
      syntaxLine={SYNTAX_LINE}
      estimate={totalPoints > 0 && <SettleEstimate ms={plannedRunMs} settleMs={settleMs} />}
    >
      {rows.map((r, i) => {
        const freqs = parseRangeSpec(r.freq).filter((f) => f > 0)
        const badFreq = r.freq.trim() !== '' && freqs.length === 0
        const powers = parseRangeSpec(r.power, Number(DEFAULT_POWER))
        const badPower = r.power.trim() !== '' && powers.length === 0
        const badMargin = !marginValid(r)
        return (
          <SweepRowShell
            key={i} index={i} cols={COLS} points={rowPoints(r).length * repeat}
            onRemove={() => removeRow(i)} disabled={running}
          >
            <TextField
              size="small" sx={CELL_SX}
              value={r.freq}
              onChange={(e) => updateRow(i, { freq: e.target.value })}
              inputRef={addFocus.inputRef(i)}
              placeholder="915 or 900-930"
              disabled={running}
              error={badFreq}
              onFocus={(e) => { selectOnFocus(e); setFocusKey(`${i}-freq`) }}
              onBlur={() => setFocusKey((k) => (k === `${i}-freq` ? null : k))}
              InputProps={{
                endAdornment: (
                  <ValidationAdornment
                    show={shouldShowValidation(r.freq, !badFreq, focusKey === `${i}-freq`)}
                    message={r.freq.trim() === '' ? 'Enter a value' : 'Invalid. Try 915 or 900-930'}
                  />
                ),
              }}
            />

            <TextField
              size="small" sx={CELL_SX}
              placeholder="14 or 10-20"
              value={r.power}
              onChange={(e) => updateRow(i, { power: e.target.value })}
              onFocus={(e) => { selectOnFocus(e); setFocusKey(`${i}-power`) }}
              onBlur={() => setFocusKey((k) => (k === `${i}-power` ? null : k))}
              disabled={running}
              error={badPower}
              InputProps={{
                endAdornment: (
                  <ValidationAdornment
                    show={shouldShowValidation(r.power, !badPower, focusKey === `${i}-power`)}
                    message="Invalid. Try 14 or 10-20"
                  />
                ),
              }}
            />

            <TextField
              size="small" select sx={CELL_SX}
              value={r.paMode}
              disabled={running}
              onChange={(e) => updateRow(i, { paMode: Number(e.target.value) })}
            >
              {PA_MODE_LABEL.map((label, code) => (
                <MenuItem key={code} value={code}>{label}</MenuItem>
              ))}
            </TextField>

            {/* No "±" in front of the field: the column heading
                already says "± dB", and printing it again on every
                row read as a second, different sign. */}
            <TextField
              size="small" type="number"
              sx={{ ...CELL_SX, minWidth: 0 }}
              value={r.marginDb}
              placeholder="none"
              disabled={running}
              error={badMargin}
              onChange={(e) => updateRow(i, { marginDb: e.target.value })}
              onFocus={selectOnFocus}
              inputProps={{ min: 0, step: 0.5 }}
              InputProps={{
                endAdornment: (
                  <ValidationAdornment
                    show={badMargin}
                    message="A tolerance in dB, 0 or more, or blank for no verdict"
                  />
                ),
              }}
            />
          </SweepRowShell>
        )
      })}
    </SweepCard>
  )
}
