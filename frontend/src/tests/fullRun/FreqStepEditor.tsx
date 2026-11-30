/**
 * A frequency accuracy step's settings, edited in place: the Frequency
 * accuracy page's own plan table (Sweep tab) and zoom stages (Measure tab),
 * without their cards -- the step is the card -- and with their keys on the
 * step's tab row, where the other tests' editors put theirs.
 */
import { useContext, useState } from 'react'
import { createPortal } from 'react-dom'
import { Stack, Typography } from '@mui/material'
import AddIcon from '@mui/icons-material/AddRounded'
import { MiniAction } from '../../ui'
import { setStepSetting, type FullRunStep } from '../../store/fullRunStore'
import { SweepActionsSlot } from '../engine/automationLayout'
import { BandsModal } from '../lte/BandsModal'
import { ChannelUnitControls } from '../lte/ChannelUnitControls'
import { SweepSettingsMenu } from '../engine/AutomationKit'
import type { ChannelUnit } from '../lte/channel'
import { FreqSweepTable } from '../freqAccuracy/AutomationPanel'
import { MeasureSection } from '../freqAccuracy/MeasureSection'
import { PlanCompact } from '../freqAccuracy/planCompact'
import { convertSpec } from '../freqAccuracy/radio'
import { DEFAULT_ROWS, planPoints, type PlanRow } from '../freqAccuracy/stages'
import { loraFreqAccuracyTest, lteFreqAccuracyTest, type FreqRaw } from '../freqAccuracy/sweepTest'

export function FreqStepEditor({ step, view, onChange }: {
  step: FullRunStep
  view: 'sweep' | 'measure'
  onChange: () => void
}) {
  const lte = step.testId === 'lte-freq-accuracy'
  const test = lte ? lteFreqAccuracyTest : loraFreqAccuracyTest
  const raw = step.settings as FreqRaw
  // Resolved on every render from the step's own settings, which this edits
  // in place; `bump` only re-renders after a write.
  const [, setBump] = useState(0)
  const s = test.resolve(raw)
  const slot = useContext(SweepActionsSlot)
  const [bandsOpen, setBandsOpen] = useState(false)

  const write = (key: keyof FreqRaw, value: unknown) => {
    setStepSetting(step, key, value)
    setBump((n) => n + 1)
    onChange()
  }
  const setRows = (rows: PlanRow[]) => write('rows', rows)

  if (view === 'measure') {
    return (
      <PlanCompact.Provider value>
        <MeasureSection bare slot={slot} value={s.measure} onChange={(m) => write('measure', m)} />
      </PlanCompact.Provider>
    )
  }

  const total = planPoints(s.rows, s.radio).length
  const unit: ChannelUnit = s.radio.id === 'LTE' ? s.radio.unit : 'mhz'
  const bands = s.radio.id === 'LTE' ? s.radio.bands : []
  const keys = (
    <Stack direction="row" alignItems="center" spacing={1}>
      <Typography sx={{ fontSize: 12, color: 'text.secondary', whiteSpace: 'nowrap' }}>
        {total} point{total === 1 ? '' : 's'}
      </Typography>
      {lte && (
        // The Sweep settings menu, as every other step's.
        <SweepSettingsMenu>
          <ChannelUnitControls
            unit={unit}
            onUnitChange={(next) => {
              // The channels keep meaning the same ones in the other unit.
              setStepSetting(step, 'rows', s.rows.map((r) => ({ ...r, freq: convertSpec(r.freq, unit, next, bands) })))
              write('unit', next)
            }}
            onEditBands={() => setBandsOpen(true)}
            bands={bands}
          />
        </SweepSettingsMenu>
      )}
      <MiniAction
        startIcon={<AddIcon />}
        onClick={() => setRows([...s.rows, { ...(s.rows[s.rows.length - 1] ?? DEFAULT_ROWS[0]), freq: '' }])}
      >
        Add
      </MiniAction>
    </Stack>
  )
  return (
    <>
      {slot ? createPortal(keys, slot) : keys}
      <PlanCompact.Provider value>
        <FreqSweepTable radio={s.radio} rows={s.rows} onRowsChange={setRows} disabled={false}
          onEditBands={lte ? () => setBandsOpen(true) : undefined} />
      </PlanCompact.Provider>
      {lte && (
        <BandsModal open={bandsOpen} onClose={() => setBandsOpen(false)} bands={bands} onSave={(b) => write('bands', b)} />
      )}
    </>
  )
}
