/**
 * What the rig is doing on its own, in the toolbar: the DUT on air after a
 * manual Send, and a run going on another page.
 *
 * The earlier live-output pills were removed because the DC badge read as a
 * key with no purpose. These two came back because their absence was a
 * safety gap: a carrier left up after Send, or a run waiting on another
 * page, had no sign anywhere once the operator navigated away. So they are
 * deliberately few, show only while something is live, and each says what it
 * is in words. The DUT one carries its own Stop, since stopping is the one
 * thing anyone does with it.
 *
 * Sits in the toolbar slot between the title and the keys, so it takes its
 * room from the title and never moves a key.
 */
import { Box, Button, Stack, Tooltip, Typography } from '@mui/material'
import { alpha } from '@mui/material/styles'
import { useMutation } from '@tanstack/react-query'
import { device } from '../api/device'
import { useLog } from '../context/LogContext'
import { useLiveOutputs } from '../context/liveOutput'
import { useTxBelief } from '../lib/txState'
import { useAppPalette } from '../context/ThemeModeContext'
import { HazardGlyph } from '../ui/HazardGlyph'
import { CONTROL_H, SHELL_NARROW_W, TEXT } from '../ui/tokens'

export function RigStatus({ activeId, onGo }: { activeId: string; onGo: (pageId: string) => void }) {
  const tx = useTxBelief()
  // Runs only: the DC and signal-generator entries are what the operator
  // asked to be rid of, and their own pages show them.
  const runs = useLiveOutputs().filter((o) => o.kind === 'run' && o.pageId !== activeId)
  if (!tx && runs.length === 0) return null
  return (
    <Stack direction="row" spacing={0.75} alignItems="center" sx={{ minWidth: 0 }}>
      {tx && <OnAir tx={tx} />}
      {runs.map((r) => (
        <Tooltip key={r.key} title={`${r.label} · ${r.detail ?? ''}. Click to open its page.`}>
          <Button
            size="small"
            variant="outlined"
            onClick={() => onGo(r.pageId)}
            sx={{ height: CONTROL_H.sm, borderRadius: 999, px: 1.25, whiteSpace: 'nowrap', minWidth: 0 }}
          >
            <Typography component="span" noWrap sx={{ ...TEXT.label, fontWeight: 600 }}>
              Running
            </Typography>
            <Typography component="span" noWrap sx={{ ...TEXT.label, ml: 0.75, color: 'text.secondary' }}>
              {r.detail}
            </Typography>
          </Button>
        </Tooltip>
      ))}
    </Stack>
  )
}

function OnAir({ tx }: { tx: NonNullable<ReturnType<typeof useTxBelief>> }) {
  const p = useAppPalette()
  const { log } = useLog()
  const stop = useMutation({
    // LTE is held up by the modem: its abort is `start: false`; the LoRa stop
    // does not reach it.
    mutationFn: () => tx.lte ? device.lteModemOff() : device.stop(),
    onSuccess: (r) => log('DUT', `Stop sent from the on-air indicator: ok=${r.ok}`),
    onError: (e: Error) => log('DUT', `Stop from the on-air indicator failed: ${e.message}`, 'error'),
  })
  const note = tx.unsure
    ? 'The command got no answer, so the DUT may or may not be transmitting.'
    : tx.unstoppable
      ? 'A BLE tone runs its full length and cannot be cut short.'
      : 'Believed from the last command sent; the DUT cannot be asked.'
  return (
    <Tooltip title={`${tx.what} · ${tx.detail}. ${note}`}>
      <Box
        role="status"
        aria-live="polite"
        sx={{
          display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0,
          height: CONTROL_H.sm, pl: 1, pr: tx.unstoppable ? 1.25 : 0.25, borderRadius: 999,
          bgcolor: alpha(p.data.warn, 0.14), color: 'text.primary',
        }}
      >
        <HazardGlyph kind="tx" />
        {/* What gives way when the toolbar is short, in order: the detail,
            then this word (to an ellipsis). The glyph and the key never do:
            with the word held whole the key was cut at the badge's edge
            ("Modem" with no "off"), and it is the one part that acts. The
            tooltip still says it all. */}
        <Typography noWrap sx={{ ...TEXT.label, fontWeight: 600, flexShrink: 1, minWidth: 0 }}>
          {tx.unsure ? 'Maybe on air' : 'On air'}
        </Typography>
        {/* Below the shell's narrow width the toolbar has no room for it and
            the page title paid; the tooltip still carries it. */}
        <Typography
          noWrap
          sx={{
            ...TEXT.label, color: 'text.secondary', minWidth: 0, flexShrink: 1000,
            [`@media (max-width:${SHELL_NARROW_W - 1}px)`]: { display: 'none' },
          }}
        >
          {tx.what} · {tx.detail}
        </Typography>
        {!tx.unstoppable && (
          <Button
            size="small"
            onClick={() => stop.mutate()}
            disabled={stop.isPending}
            sx={{ height: CONTROL_H.sm - 6, minWidth: 0, px: 1, borderRadius: 999, flexShrink: 0 }}
          >
            {tx.lte ? 'Modem off' : 'Stop'}
          </Button>
        )}
      </Box>
    </Tooltip>
  )
}
