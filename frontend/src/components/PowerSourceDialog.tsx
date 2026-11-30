/**
 * "Measure power from", asked as Run is pressed: the power sensor or the
 * spectrum analyzer, for this run.
 *
 * The choice already sits in each page's Measure section, but that is far
 * from Run, and a sweep started on the wrong instrument was only found out
 * from its numbers. Asked here, the source is the last thing confirmed
 * before the rig moves. Starting with a different one writes it back to the
 * page (or the step), so the page reads afterwards as the run went.
 *
 * One item for a page's run; one per power-measuring step for a Test
 * Sequence, each named, with a key that sets them all at once.
 */
import { useState } from 'react'
import { Box, Button, Stack, Typography } from '@mui/material'
import { ModalShell, SegmentedChoice, TEXT } from '../ui'
import { powerSourceValid, type PowerSource, type PowerSourceState } from '../lib/powerSource'
import { PowerSourceFields } from './PowerSourceFields'

export interface PowerSourceItem {
  key: string
  /** The step's name, in a sequence. Left out for a page's own run. */
  label?: string
  value: PowerSourceState
}

const ALL: { value: PowerSource; label: string }[] = [
  { value: 'sensor', label: 'All power sensor' },
  { value: 'spectrum', label: 'All spectrum analyzer' },
]

function Body({ items, onStart, onCancel }: {
  items: PowerSourceItem[]
  onStart: (values: PowerSourceState[]) => void
  onCancel: () => void
}) {
  const [values, setValues] = useState(() => items.map((i) => i.value))
  const set = (n: number, v: PowerSourceState) => setValues((all) => all.map((x, j) => (j === n ? v : x)))
  const ok = values.every(powerSourceValid)
  const many = items.length > 1
  const common = values.every((v) => v.source === values[0]?.source) ? values[0]?.source : undefined
  return (
    <ModalShell
      open
      onClose={onCancel}
      maxWidth={many ? 'md' : 'sm'}
      title="Measure power from"
      subtitle={many ? 'Each step that measures power, before the sequence starts' : 'What reads TX power on this run'}
      dividers={many}
      // Stops below the toolbar like the instrument check that follows it,
      // so E-STOP stays in reach.
      keepToolbar
      footer={{
        secondary: <Button variant="outlined" color="inherit" onClick={onCancel}>Cancel</Button>,
        primary: (
          <Button variant="contained" disableElevation disabled={!ok} onClick={() => onStart(values)}>
            Start Run
          </Button>
        ),
      }}
    >
      {many ? (
        <Stack spacing={2} sx={{ containerType: 'inline-size' }}>
          <SegmentedChoice
            // Neither lit while the steps differ.
            text size="md" aria-label="Set every step" value={common ?? ('' as PowerSource)} options={ALL}
            onChange={(src: PowerSource) => setValues((all) => all.map((v) => ({ ...v, source: src })))}
          />
          {items.map((item, n) => (
            <Stack key={item.key} spacing={0.75}>
              <Typography sx={{ ...TEXT.label, fontWeight: 600 }}>{item.label}</Typography>
              <PowerSourceFields value={values[n]} onChange={(v) => set(n, v)} compact />
            </Stack>
          ))}
        </Stack>
      ) : (
        <Box sx={{ pt: 0.5 }}>
          <PowerSourceFields value={values[0]} onChange={(v) => set(0, v)} />
        </Box>
      )}
    </ModalShell>
  )
}

export function PowerSourceDialog({ items, onStart, onCancel }: {
  /** Null while closed. */
  items: PowerSourceItem[] | null
  onStart: (values: PowerSourceState[]) => void
  onCancel: () => void
}) {
  // Mounted only while asking, so each ask starts from the values it was
  // given rather than the last one's edits.
  return items ? <Body items={items} onStart={onStart} onCancel={onCancel} /> : null
}
