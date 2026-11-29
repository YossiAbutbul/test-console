/**
 * How the spectrum analyzer captures each point: the max-hold time, and span,
 * RBW and VBW per LoRa bandwidth. Kept out of the page: set once for a rig and
 * rarely touched, while the limits beside the sweep change with each standard.
 *
 * Edits a draft: Cancel leaves the run's settings as they were. Under the
 * ETSI profile it edits the ETSI method's own span/RBW/VBW (`methodOf`).
 */
import { useState } from 'react'
import { Box, Button, TextField, Typography } from '@mui/material'
import { LabeledField } from '../../components/LabeledField'
import { selectOnFocus } from '../../lib/selectOnFocus'
import type { ObwCaptureSettings } from '../../store/obwPageStore'
import { FieldGrid, MONO, ModalShell, TEXT } from '../../ui'
import { CELL_SX } from '../engine/automationLayout'
import { BW_KHZ } from './limits'
import { DEFAULT_CAPTURE, HOLD_MAX_S, HOLD_MIN_S, captureHz, holdOf } from './sweepTest'

const METHOD = {
  fcc: { key: 'byBw', detector: 'Peak · max hold' },
  etsi: { key: 'etsiByBw', detector: 'RMS · max hold (EN 300 220)' },
} as const

const FIELDS = [
  { key: 'spanKhz', label: 'Span' },
  { key: 'rbwKhz', label: 'RBW' },
  { key: 'vbwKhz', label: 'VBW' },
] as const

interface Props {
  open: boolean
  onClose: () => void
  capture: ObwCaptureSettings
  onSave: (c: ObwCaptureSettings) => void
  /** Edit the ETSI method's settings rather than the FCC one's. */
  etsi?: boolean
}

export function ObwAnalyzerModal({ open, onClose, capture, onSave, etsi = false }: Props) {
  const m = METHOD[etsi ? 'etsi' : 'fcc']
  const [draft, setDraft] = useState(capture)
  // A fresh draft each time it opens, from what the run uses now.
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) setDraft(capture)
  }

  const holdBad = holdOf(draft) == null
  const set = draft[m.key]
  const bwBad = set.map((b) => !captureHz(b))
  const valid = !holdBad && !bwBad.some(Boolean)
  const setBw = (i: number, k: (typeof FIELDS)[number]['key'], v: string) =>
    setDraft((d) => ({ ...d, [m.key]: d[m.key].map((b, j) => (j === i ? { ...b, [k]: v } : b)) }))

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      maxWidth="sm"
      dividers
      title="Analyzer settings"
      footer={{
        leading: (
          <Button color="inherit" onClick={() => setDraft((d) => ({
            ...d, holdS: DEFAULT_CAPTURE.holdS, [m.key]: structuredClone(DEFAULT_CAPTURE[m.key]),
          }))}>
            Reset
          </Button>
        ),
        secondary: <Button variant="outlined" color="inherit" onClick={onClose}>Cancel</Button>,
        primary: (
          <Button variant="contained" disabled={!valid} onClick={() => { onSave(draft); onClose() }}>
            Save
          </Button>
        ),
      }}
    >
      <FieldGrid>
        <LabeledField
          label="Max hold" hint={`s · ${HOLD_MIN_S} to ${HOLD_MAX_S}`} value={draft.holdS}
          error={holdBad} onFocus={selectOnFocus}
          onChange={(e) => setDraft((d) => ({ ...d, holdS: e.target.value }))}
        />
        {/* Fixed by the method (ANSI C63.10 6.9, EN 300 220-1 Table 12): shown, not chosen. */}
        <LabeledField label="Detector" value={m.detector} disabled InputProps={{ readOnly: true }} />
      </FieldGrid>

      <Box
        sx={{
          mt: 2.5, display: 'grid', gridTemplateColumns: '72px repeat(3, minmax(80px, 1fr))',
          gap: '8px 12px', alignItems: 'center',
        }}
      >
        <Box />
        {FIELDS.map((f) => (
          <Typography key={f.key} sx={{ ...TEXT.label, color: 'text.secondary' }}>
            {f.label} <Box component="span" sx={TEXT.hint}>kHz</Box>
          </Typography>
        ))}
        {set.map((b, i) => [
          <Typography key={`l${i}`} sx={{ ...TEXT.label, fontFamily: MONO }}>{BW_KHZ[i]} kHz</Typography>,
          ...FIELDS.map((f) => (
            <TextField
              key={`${i}${f.key}`} size="small" sx={CELL_SX} value={b[f.key]}
              error={bwBad[i] && !(Number(b[f.key]) > 0)}
              onChange={(e) => setBw(i, f.key, e.target.value)} onFocus={selectOnFocus}
              inputProps={{ 'aria-label': `${BW_KHZ[i]} kHz ${f.label}` }}
            />
          )),
        ])}
      </Box>
    </ModalShell>
  )
}
