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
 * Two large cards, one per instrument, set every test at once: the common
 * answer is one click. The analyzer's settings and a choice per test (a
 * Test Sequence) wait behind "Edit per test". It first showed every field
 * up front, which made a one-click confirmation read as a form to fill in.
 */
import { useContext, useState, type ReactNode } from 'react'
import { Box, Button, ButtonBase, Collapse, Link, Stack, Typography, useMediaQuery } from '@mui/material'
import { alpha } from '@mui/material/styles'
import SpeedIcon from '@mui/icons-material/SpeedRounded'
import GraphicEqIcon from '@mui/icons-material/GraphicEqRounded'
import CheckIcon from '@mui/icons-material/CheckRounded'
import ChevronRightIcon from '@mui/icons-material/ChevronRightRounded'
import { DETECTOR_NAMES } from '../api/spectrum'
import { ModalShell, TEXT } from '../ui'
import { powerSourceValid, type PowerSource, type PowerSourceState } from '../lib/powerSource'
import { noteBenchPower } from '../lib/benchPower'
import { PageIdContext } from '../context/tabBadges'
import { PowerSourceFields } from './PowerSourceFields'

export interface PowerSourceItem {
  key: string
  /** The step's name, in a sequence. Left out for a page's own run. */
  label?: string
  value: PowerSourceState
}

/** "1 MHz span · 100 kHz RBW · Max peak": the analyzer as it would read. */
function analyzerLine(v: PowerSourceState): string {
  const khz = (s: string) => {
    const n = Number(s)
    return Number.isFinite(n) && n >= 1000 ? `${n / 1000} MHz` : `${s} kHz`
  }
  return `${khz(v.spanKhz)} span · ${khz(v.rbwKhz)} RBW · ${DETECTOR_NAMES[v.detector] ?? v.detector}`
}

/**
 * One choice, side by side with the other: its glyph on a tile that fills
 * with the accent when chosen, the name and its detail, and a radio mark at
 * the end. It was a tall card with the glyph floating in its corner and most
 * of it empty; compact, the two read as one question with two answers.
 */
function SourceCard({ selected, icon, title, detail, onClick }: {
  selected: boolean
  icon: ReactNode
  title: string
  detail: string
  onClick: () => void
}) {
  return (
    <ButtonBase
      onClick={onClick}
      role="radio"
      aria-checked={selected}
      sx={(t) => ({
        flex: '1 1 0', minWidth: 0, display: 'flex', alignItems: 'center', gap: 1.5,
        px: 1.75, py: 1.5, borderRadius: '12px', textAlign: 'left',
        // The ring is a shadow, not a thicker border, so choosing a card
        // never shifts its contents by a pixel.
        border: `1px solid ${selected ? t.palette.primary.main : t.palette.divider}`,
        boxShadow: selected ? `inset 0 0 0 1px ${t.palette.primary.main}` : 'none',
        bgcolor: selected ? alpha(t.palette.primary.main, t.palette.mode === 'light' ? 0.05 : 0.12) : 'transparent',
        transition: 'border-color .15s, background-color .15s, box-shadow .15s, transform .1s',
        '&:hover': selected ? {} : { bgcolor: alpha(t.palette.text.primary, 0.03), borderColor: alpha(t.palette.text.primary, 0.28) },
        '&:active': { transform: 'scale(0.995)' },
        '&.Mui-focusVisible': { outline: `2px solid ${t.palette.primary.main}`, outlineOffset: 2 },
      })}
    >
      <Box
        sx={(t) => ({
          width: 36, height: 36, flexShrink: 0, borderRadius: '9px',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          color: selected ? t.palette.primary.contrastText : t.palette.text.secondary,
          bgcolor: selected ? t.palette.primary.main : alpha(t.palette.text.primary, 0.07),
          transition: 'background-color .15s, color .15s',
          '& svg': { fontSize: 20 },
        })}
      >
        {icon}
      </Box>
      <Box sx={{ flexGrow: 1, minWidth: 0 }}>
        <Typography sx={{ fontSize: 14, fontWeight: 600, lineHeight: 1.3, color: 'text.primary' }}>{title}</Typography>
        {/* Two lines kept either way, so both cards are one height. */}
        <Typography sx={{ fontSize: 12, lineHeight: 1.4, color: 'text.secondary', mt: 0.25, minHeight: '2.8em' }}>{detail}</Typography>
      </Box>
      {/* A radio mark: an empty ring, filled with a check when chosen. */}
      <Box
        sx={(t) => ({
          width: 20, height: 20, flexShrink: 0, borderRadius: '50%',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          border: selected ? 'none' : `1.5px solid ${alpha(t.palette.text.primary, 0.25)}`,
          bgcolor: selected ? t.palette.primary.main : 'transparent',
          color: t.palette.primary.contrastText,
          transition: 'background-color .15s',
        })}
      >
        {selected && <CheckIcon sx={{ fontSize: 14 }} />}
      </Box>
    </ButtonBase>
  )
}

function Body({ items, onStart, onCancel }: {
  items: PowerSourceItem[]
  onStart: (values: PowerSourceState[]) => void
  onCancel: () => void
}) {
  const [values, setValues] = useState(() => items.map((i) => i.value))
  // The Run answer is how the bench is cabled now: tell the Test setup
  // drawing, when every test measures with the same one.
  const pageId = useContext(PageIdContext)
  const noteStart = (v: PowerSourceState[]) => {
    if (pageId && v.length && v.every((x) => x.source === v[0].source)) noteBenchPower(pageId, v[0].source)
  }
  const [perTest, setPerTest] = useState(false)
  // Instant for an operator who asked for less motion, as every MUI
  // transition is (theme.ts); a timeout given here would override that.
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)')
  const set = (n: number, v: PowerSourceState) => setValues((all) => all.map((x, j) => (j === n ? v : x)))
  const setAll = (src: PowerSource) => setValues((all) => all.map((v) => ({ ...v, source: src })))
  const ok = values.every(powerSourceValid)
  const many = items.length > 1
  const count = (src: PowerSource) => values.filter((v) => v.source === src).length
  const common = count('sensor') === values.length ? 'sensor' : count('spectrum') === values.length ? 'spectrum' : null
  const firstAnalyzer = values.find((v) => v.source === 'spectrum') ?? values[0]
  const analyzerSame = values.every((v) => analyzerLine(v) === analyzerLine(values[0]))
  return (
    <ModalShell
      open
      onClose={onCancel}
      // One width, open or closed: widening as the details opened made the
      // dialog grow sideways and down at once. A sequence takes the width its
      // rows need from the start; a page's run, with one row, stays narrow.
      maxWidth={many ? 'md' : 'sm'}
      title="Measure power from"
      subtitle={many ? `${items.length} tests measure power` : 'What reads TX power on this run'}
      // Over the whole window, top bar included, as any dialog: nothing is
      // live yet (it is asked before the rig is touched), so E-STOP has
      // nothing to stop while it is up.
      footer={{
        secondary: <Button variant="outlined" color="inherit" onClick={onCancel}>Cancel</Button>,
        primary: (
          <Button variant="contained" disableElevation disabled={!ok} onClick={() => { noteStart(values); onStart(values) }}>
            Start Run
          </Button>
        ),
      }}
    >
      <Stack direction="row" spacing={1.25} role="radiogroup" aria-label="Measure power from" sx={{ pt: 0.5 }}>
        <SourceCard
          selected={common === 'sensor'}
          icon={<SpeedIcon />}
          title={many ? 'All power sensor' : 'Power sensor'}
          detail="The USB sensor, at each point's frequency"
          onClick={() => setAll('sensor')}
        />
        <SourceCard
          selected={common === 'spectrum'}
          icon={<GraphicEqIcon />}
          title={many ? 'All spectrum analyzer' : 'Spectrum analyzer'}
          detail={analyzerSame ? analyzerLine(firstAnalyzer) : 'Each test at its own analyzer settings'}
          onClick={() => setAll('spectrum')}
        />
      </Stack>

      <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mt: 1.5, minHeight: 20 }}>
        <Link
          component="button" type="button" underline="none"
          onClick={() => setPerTest((o) => !o)}
          aria-expanded={perTest}
          sx={{
            display: 'inline-flex', alignItems: 'center', gap: 0.25, fontSize: 13, fontWeight: 500,
            '&:hover': { opacity: 0.8 },
          }}
        >
          {many ? 'Edit per test' : 'Edit analyzer settings'}
          {/* Turns to say open or closed; the label stays put. */}
          <ChevronRightIcon
            sx={{ fontSize: 18, transform: perTest ? 'rotate(90deg)' : 'none', transition: 'transform .2s' }}
          />
        </Link>
        {/* The mixed case says so, as neither card is lit. */}
        {many && !common && (
          <Typography sx={{ ...TEXT.hint, color: 'text.secondary' }}>
            {count('sensor')} power sensor · {count('spectrum')} spectrum analyzer
          </Typography>
        )}
      </Stack>

      {/* A steady ease-out over a quarter second: the centred dialog grows
          from its middle, evenly up and down, rather than snapping to its
          new height. */}
      <Collapse in={perTest} unmountOnExit timeout={reduced ? 0 : 260} easing="cubic-bezier(0.2, 0, 0, 1)">
        {/* One inset, grouped list, a row per test with a hairline between,
            as a settings list reads; not a stack of loose forms. */}
        <Box
          sx={(t) => ({
            mt: 1.25, borderRadius: '12px', overflow: 'hidden', containerType: 'inline-size',
            bgcolor: alpha(t.palette.text.primary, t.palette.mode === 'light' ? 0.025 : 0.05),
            border: `1px solid ${t.palette.divider}`,
          })}
        >
          {items.map((item, n) => (
            <Box
              key={item.key}
              sx={{ px: 1.75, py: 1.5, '& + &': { borderTop: 1, borderColor: 'divider' } }}
            >
              {many && (
                <Typography sx={{ fontSize: 13, fontWeight: 600, color: 'text.primary', mb: 1 }}>{item.label}</Typography>
              )}
              <PowerSourceFields value={values[n]} onChange={(v) => set(n, v)} compact />
            </Box>
          ))}
        </Box>
      </Collapse>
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
