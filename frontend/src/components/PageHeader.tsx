import { Stack, Typography, Box } from '@mui/material'
import { createPortal } from 'react-dom'
import type { ReactNode } from 'react'
import { usePageActive, useToolbarSlot } from '../ui/toolbarSlot'
import { TEXT } from '../ui/tokens'

interface Props {
  protocol?: string
  group?: string
  label: string
  /** The page's header keys, right-aligned, in the order every page uses:
   *  hardware power (Modem off), then the primary action and Stop. */
  actions?: ReactNode
  /** Live state that is not a key -- "On air · 148 s · ch 22" -- drawn at the
   *  far end of the title, left of the shell's own Connect DUT pill. */
  status?: ReactNode
}

/**
 * The page's title and header keys, drawn into the window toolbar.
 *
 * The title is the toolbar's, as in a macOS window: one line. It used to be a
 * 26 px heading in the page with the keys beside it, which spent a 60 px band
 * of every page on a name the sidebar already highlights. In the toolbar the
 * keys stay put whatever the page scrolls to -- and, in their own slot,
 * whatever the live-output pills beside them do (see ToolbarSlots).
 *
 * The protocol leads the page name on the same line, "LoRa CW", in the same
 * ink and weight -- the operator read it as one name, and a grey "LoRa" as
 * less important than it is. It was a caption under the title; the operator
 * found the two-line stack fussy. Rig pages have no protocol and
 * show the page name alone -- "Components DC Analyzer" would read as one name.
 *
 * One layout for every page, left to right: the title, the page's `status`,
 * the shell's Connect DUT pill and E-STOP, then the page's `actions`. Status
 * goes in the title's slot, never among the keys: BLE CW drew its link chip
 * as the first of its keys, which pushed Connect DUT a chip's width left of
 * where it sits on the LoRa and LTE pages, so it moved between sibling pages.
 * In the title's slot it takes its room from the title, and nothing to the
 * right of it moves when it changes or goes.
 */
export function PageHeader({ protocol, group, label, actions, status }: Props) {
  const slots = useToolbarSlot()
  const active = usePageActive()
  if (!active) return null
  // Rig-level pages belong to no protocol, so their titles carry none.
  const prefix = group === 'Components' || group === 'Runs & Reports' ? undefined : protocol
  return (
    <>
      {slots.title && createPortal(
        <>
          {/* On a narrow window the title gives way first (a far larger
              shrink weight), all of it if need be: the status is live ("On
              air · 148 s") and the sidebar already names the page. Then the
              status ends in an ellipsis. Set never to shrink, it ran on over
              the toolbar's pills and keys beside it. */}
          <Box sx={{ minWidth: 0, flexShrink: 1000 }}>
            <Typography component="h1" noWrap sx={{ ...TEXT.title, color: 'text.primary' }}>
              {prefix && (
                <>{prefix}{' '}</>
              )}
              {label}
            </Typography>
          </Box>
          {status && (
            <Box sx={{ ml: 'auto', pl: 1.5, flexShrink: 1, minWidth: 0, overflow: 'hidden', display: 'flex', alignItems: 'center' }}>
              {status}
            </Box>
          )}
        </>,
        slots.title,
      )}
      {actions && slots.actions && createPortal(
        // Header keys are fixed-width, so a state change never moves them.
        <Stack direction="row" alignItems="center">{actions}</Stack>,
        slots.actions,
      )}
    </>
  )
}
