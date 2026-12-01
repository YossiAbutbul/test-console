/**
 * "Test setup": how the bench is cabled for the page you are on.
 *
 * The drawing, and beside it the same cabling as a numbered checklist --
 * the drawing for where things sit, the list for going round the bench
 * cable by cable. Pointing at a step lights its cable in the drawing.
 */
import { useState } from 'react'
import { Box, Stack, Typography } from '@mui/material'
import { alpha } from '@mui/material/styles'
import ArrowIcon from '@mui/icons-material/ArrowForwardRounded'
import { ModalShell, SegmentedChoice, TEXT } from '../../ui'
import {
  BENCH_SETUPS, benchView, pageSetup, partOn, type BenchSetupId,
} from './benchSetups'
import { SetupDiagram } from './SetupDiagram'
import { useSetupColors } from './colors'
import { useBenchPower } from '../../lib/benchPower'

/**
 * Everything in the dialog's height but the drawing, px: its margins (64),
 * title (62), content padding (28), the drawing's frame (42) and the legend
 * under it (28) -- 224 measured at 1366x640 -- with a little slack for a
 * legend that wraps. The drawing is held to the window less this, so the
 * dialog fits the window and never scrolls.
 */
const CHROME_H = 240

export function SetupModal({ open, onClose, pageId, pageLabel, keepToolbar }: {
  open: boolean
  onClose: () => void
  pageId: string
  /** "LoRa CW", for the subtitle. */
  pageLabel: string
  /** Stop below the toolbar -- pass while a run is on, so E-STOP and Stop
   *  stay in reach. */
  keepToolbar?: boolean
}) {
  const page = pageSetup(pageId)
  const [picked, setPicked] = useState<BenchSetupId | null>(null)
  const [hotStep, setHotStep] = useState<number | null>(null)
  const [hotPart, setHotPart] = useState<string | null>(null)
  const colors = useSetupColors()
  const power = useBenchPower(pageId)

  // Back to the page's own setup each time it opens (render-time adjust).
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) { setPicked(null); setHotStep(null); setHotPart(null) }
  }

  if (!page) return null
  const id = picked && page.setups.includes(picked) ? picked : page.setups[0]
  const setup = benchView(BENCH_SETUPS[id], page, power)
  const on = (part: string) => {
    const p = setup.parts.find((x) => x.id === part)
    return !!p && partOn(page, p)
  }
  const steps = setup.steps
    .map((s) => ({ wires: s.wires, text: s.text(on) }))
    .filter((s): s is { wires: string[]; text: string } => s.text != null)
  const idle = setup.parts.some((p) => !partOn(page, p))

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      maxWidth="xl"
      keepToolbar={keepToolbar}
      title="Test setup"
      subtitle={`${pageLabel}: how the bench is cabled`}
      headerActions={page.setups.length > 1 && (
        <Box sx={{ mr: 1 }}>
          <SegmentedChoice
            aria-label="Bench setup"
            value={id}
            onChange={(v) => { setPicked(v); setHotStep(null); setHotPart(null) }}
            options={page.setups.map((s) => ({ value: s, label: BENCH_SETUPS[s].name }))}
          />
        </Box>
      )}
      contentSx={{ pt: '8px !important' }}
    >
      <Box
        sx={{
          display: 'grid', gap: 2.5,
          gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1fr) 280px' },
          alignItems: 'start',
        }}
      >
        <Box>
          <Box
            sx={{
              borderRadius: '14px', border: 1, borderColor: 'divider',
              bgcolor: colors.canvas,
              backgroundImage: `radial-gradient(${colors.dots} 1px, transparent 1.2px)`,
              backgroundSize: '18px 18px',
              p: { xs: 1.5, md: 2.5 },
              // The drawing scales with the dialog; held under the window's
              // height so the whole bench is in view and the dialog never
              // scrolls. `!important`: the drawing's own inline maxHeight
              // (100%, for other hosts) won over this, and on a short
              // window it kept its full height and the dialog scrolled.
              display: 'flex', justifyContent: 'center',
              '& > svg': { maxHeight: `calc(100vh - ${CHROME_H}px) !important`, width: '100%' },
            }}
          >
            <SetupDiagram
              key={id}
              setup={setup}
              page={page}
              hotWires={hotStep != null ? steps[hotStep]?.wires ?? [] : []}
              hotPart={hotPart}
              onHoverPart={setHotPart}
            />
          </Box>
          <Stack direction="row" spacing={2.5} alignItems="center" useFlexGap flexWrap="wrap" sx={{ mt: 1.25, px: 0.5 }}>
            <LegendLine color={colors.rf} label="RF" />
            {setup.wires.some((w) => w.kind === 'dc') && <LegendLine color={colors.dc} label="DC supply" dashed />}
            {idle && <LegendSwatch label="Not used on this page" />}
            {setup.fork && setup.fork.between.every(on) && (
              <Typography sx={{ ...TEXT.hint, color: 'text.secondary' }}>
                <Box component="span" sx={{ fontWeight: 600, color: colors.rf }}>or</Box>
                {' '}one of the two, chosen at Run
              </Typography>
            )}
          </Stack>
        </Box>

        <Box>
          <Typography
            sx={{ fontSize: 13, fontWeight: 600, color: 'text.secondary', px: 1.5, mb: 0.75 }}
          >
            {setup.name} cabling
          </Typography>
          {/* An inset grouped list: one card, hairlines between rows inset
              past the number, so the steps read as one sequence. */}
          <Box
            component="ol"
            sx={(t) => ({
              listStyle: 'none', m: 0, p: 0.5, borderRadius: '12px',
              bgcolor: t.palette.mode === 'dark' ? alpha('#fff', 0.05) : alpha('#000', 0.035),
            })}
          >
            {steps.map((s, i) => {
              const hot = hotStep === i
              const [from, to] = s.text.split(' → ')
              return (
                <Box
                  component="li"
                  key={s.text}
                  onMouseEnter={() => setHotStep(i)}
                  onMouseLeave={() => setHotStep(null)}
                  sx={(t) => ({
                    position: 'relative',
                    display: 'flex', gap: 1.25, alignItems: 'center',
                    px: 1, py: 1, borderRadius: '9px',
                    transition: 'background-color 150ms ease',
                    bgcolor: hot ? alpha(t.palette.primary.main, 0.1) : 'transparent',
                    // Hairline under every row but the last, starting past
                    // the number; hidden beside a lit row.
                    '&:not(:last-of-type)::after': {
                      content: '""', position: 'absolute', left: 40, right: 8, bottom: 0,
                      borderBottom: `1px solid ${t.palette.divider}`,
                      opacity: hot || hotStep === i + 1 ? 0 : 1,
                      transition: 'opacity 150ms ease',
                    },
                  })}
                >
                  <Box
                    sx={(t) => ({
                      width: 22, height: 22, flexShrink: 0, borderRadius: '50%',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      fontSize: 12, fontWeight: 700, fontVariantNumeric: 'tabular-nums',
                      color: hot ? t.palette.primary.contrastText : t.palette.primary.main,
                      bgcolor: hot ? t.palette.primary.main : alpha(t.palette.primary.main, 0.12),
                      transition: 'background-color 150ms ease, color 150ms ease',
                    })}
                  >
                    {i + 1}
                  </Box>
                  <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', columnGap: 0.75, rowGap: 0.25, minWidth: 0 }}>
                    <Typography component="span" sx={{ fontSize: 13, fontWeight: 600, lineHeight: 1.35 }}>{from}</Typography>
                    {to && (
                      <>
                        <ArrowIcon sx={{ fontSize: 14, color: hot ? 'primary.main' : 'text.disabled', transition: 'color 150ms ease' }} />
                        <Typography component="span" sx={{ fontSize: 13, lineHeight: 1.35, color: 'text.secondary' }}>{to}</Typography>
                      </>
                    )}
                  </Box>
                </Box>
              )
            })}
          </Box>
          <Typography sx={{ ...TEXT.hint, color: 'text.secondary', mt: 1.25, px: 1.5, lineHeight: 1.5 }}>
            {setup.note}
          </Typography>
        </Box>
      </Box>
    </ModalShell>
  )
}

function LegendLine({ color, label, dashed }: { color: string; label: string; dashed?: boolean }) {
  return (
    <Stack direction="row" spacing={0.75} alignItems="center">
      <svg width="22" height="6" aria-hidden>
        <line x1="1" y1="3" x2="21" y2="3" stroke={color} strokeWidth="2.5" strokeLinecap="round"
          strokeDasharray={dashed ? '5 4' : undefined} />
      </svg>
      <Typography sx={{ ...TEXT.hint, color: 'text.secondary' }}>{label}</Typography>
    </Stack>
  )
}

function LegendSwatch({ label }: { label: string }) {
  return (
    <Stack direction="row" spacing={0.75} alignItems="center">
      <Box sx={{ width: 14, height: 10, borderRadius: '3px', border: 1, borderColor: 'divider', bgcolor: 'background.paper', opacity: 0.45 }} />
      <Typography sx={{ ...TEXT.hint, color: 'text.secondary' }}>{label}</Typography>
    </Stack>
  )
}
