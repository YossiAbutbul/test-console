/**
 * A Mode Sweep step's settings, edited in place: its ranges (Sweep tab) and
 * what reads it (Measure tab), in the compact Sweep card every step editor
 * uses, with its keys on the step's tab row.
 *
 * The Mode Sweep page keeps its plan in its own component state, with a
 * simple form and an advanced range list; a step has only the list -- the
 * simple form is one range of it -- written back in the page snapshot's
 * shape (`advBlocks`), so a step file still reads as that page's settings.
 */
import { useState } from 'react'
import { FormControlLabel, MenuItem, Stack, Switch, TextField } from '@mui/material'
import { PowerSourceFields } from '../../components/PowerSourceFields'
import { LabeledField } from '../../components/LabeledField'
import type { PowerSourceState } from '../../lib/powerSource'
import { selectOnFocus } from '../../lib/selectOnFocus'
import { setStepSetting, type FullRunStep } from '../../store/fullRunStore'
import { NumberField } from '../../ui/NumberField'
import { ColHead, HeaderField, SettleField, SweepCard, SweepRowShell } from '../engine/AutomationKit'
import { CELL_SX, useAddRowFocus } from '../engine/automationLayout'
import { blockSteps, newBlock, type BlockDraft } from '../powerSweep/blocks'
import {
  MODE_SWEEP_RANGES, PA_MODE_LABEL, modeSweepTest, type ModeSweepRaw,
} from '../powerSweep/sweepTest'

// Six span ends, the range's PA mode, its count, Remove.
const COLS = '20px repeat(6, minmax(60px, 1fr)) 104px 64px 32px'
const MIN_TABLE_W = 680

type Axis = 'power' | 'duty' | 'hp'
const ENDS: Array<[Axis, 'Lo' | 'Hi', string]> = [
  ['power', 'Lo', 'Power from'], ['power', 'Hi', 'to'],
  ['duty', 'Lo', 'PA duty from'], ['duty', 'Hi', 'to'],
  ['hp', 'Lo', 'HP max from'], ['hp', 'Hi', 'to'],
]

export function ModeSweepStepEditor({ step, view, onChange }: {
  step: FullRunStep
  view: 'sweep' | 'measure'
  onChange: () => void
}) {
  const raw = step.settings as ModeSweepRaw
  // Resolved on every render from the step's own settings, which this edits
  // in place; `bump` only re-renders after a write.
  const [, setBump] = useState(0)
  const s = modeSweepTest.resolve(raw)
  const plan = modeSweepTest.plan(s)
  const addFocus = useAddRowFocus(s.blocks.length)

  const write = (patch: Partial<ModeSweepRaw>) => {
    for (const [k, v] of Object.entries(patch)) setStepSetting(step, k, v)
    setBump((n) => n + 1)
    onChange()
  }
  const setBlocks = (blocks: BlockDraft[]) => write({ advBlocks: blocks })
  const setBlock = (i: number, patch: Partial<BlockDraft>) =>
    setBlocks(s.blocks.map((b, j) => (j === i ? { ...b, ...patch } : b)))

  if (view === 'measure') {
    const setSrc = (p: PowerSourceState) => write({
      powerSource: p.source, specSpanKhz: p.spanKhz, specRbwKhz: p.rbwKhz, specVbwKhz: p.vbwKhz, specDetector: p.detector,
    })
    return (
      <Stack direction="row" spacing={2} alignItems="flex-end">
        <PowerSourceFields value={s.powerSrc} onChange={setSrc} compact />
        {/* Off, the DC analyzer is neither preflighted nor read, so a
            power-only sweep runs on a bench without one. */}
        <FormControlLabel
          sx={{ ml: 0, height: 32, whiteSpace: 'nowrap' }}
          control={(
            <Switch size="small" checked={s.measureCurrent} onChange={(e) => write({ measureCurrent: e.target.checked })} />
          )}
          label="Measure current"
          slotProps={{ typography: { fontSize: 13 } }}
        />
      </Stack>
    )
  }

  const bad = (v: number, axis: Axis) => !Number.isInteger(v) || v < MODE_SWEEP_RANGES[axis].min || v > MODE_SWEEP_RANGES[axis].max
  return (
    <SweepCard
      compact
      running={false}
      totalPoints={plan.length}
      completedPoints={0}
      plannedRunMs={0}
      controls={(
        <Stack spacing={1.5}>
          <LabeledField
            label="Frequency" hint="MHz" width={160} value={s.freqMhz}
            error={plan.length === 0 && s.freqMhz.trim() !== '' && !(Number(s.freqMhz) > 0)}
            onChange={(e) => write({ freqMhz: e.target.value })}
          />
          <HeaderField label="PA mode" unit="">
            <TextField
              size="small" select value={s.paMode} sx={{ width: 96 }}
              onChange={(e) => write({ paMode: Number(e.target.value) })}
              slotProps={{ htmlInput: { 'aria-label': 'PA mode' } }}
            >
              {[0, 1, 2].map((m) => <MenuItem key={m} value={m}>{PA_MODE_LABEL[m]}</MenuItem>)}
            </TextField>
          </HeaderField>
          <SettleField
            value={s.settleMs}
            onChange={(u) => write({ settleMs: typeof u === 'function' ? u(s.settleMs) : u })}
            disabled={false}
          />
        </Stack>
      )}
      onAdd={() => {
        addFocus.request(s.blocks.length)
        setBlocks([...s.blocks, newBlock(MODE_SWEEP_RANGES, s.blocks[s.blocks.length - 1])])
      }}
      cols={COLS}
      minTableW={MIN_TABLE_W}
      heads={<>
        {ENDS.map(([, end, label]) => <ColHead key={label + end} label={label} />)}
        <ColHead label="PA mode" />
      </>}
      bodyRef={addFocus.bodyRef}
      syntaxHint=""
      syntaxLine=""
      estimate={null}
    >
      {s.blocks.map((b, i) => (
        <SweepRowShell
          key={b.id} index={i} cols={COLS} points={blockSteps(b)}
          onRemove={() => setBlocks(s.blocks.filter((_, j) => j !== i))} disabled={s.blocks.length === 1}
        >
          {ENDS.map(([axis, end], k) => {
            const key = `${axis}${end}` as keyof BlockDraft
            const v = b[key] as number
            return (
              <NumberField
                key={key} size="small" sx={CELL_SX} value={v} error={bad(v, axis)}
                inputRef={k === 0 ? addFocus.inputRef(i) : undefined}
                onFocus={selectOnFocus}
                onChange={(e) => setBlock(i, { [key]: Math.round(Number(e.target.value)) } as Partial<BlockDraft>)}
                inputProps={{ min: MODE_SWEEP_RANGES[axis].min, max: MODE_SWEEP_RANGES[axis].max, step: 1 }}
              />
            )
          })}
          <TextField
            size="small" select sx={CELL_SX} value={b.paMode ?? -1}
            onChange={(e) => {
              const m = Number(e.target.value)
              const { paMode: _drop, ...rest } = b
              void _drop
              setBlocks(s.blocks.map((x, j) => (j === i ? (m < 0 ? rest : { ...rest, paMode: m }) : x)))
            }}
          >
            <MenuItem value={-1}>Run&apos;s</MenuItem>
            {[0, 1, 2].map((m) => <MenuItem key={m} value={m}>{PA_MODE_LABEL[m]}</MenuItem>)}
          </TextField>
        </SweepRowShell>
      ))}
    </SweepCard>
  )
}
