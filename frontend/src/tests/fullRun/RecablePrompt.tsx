/**
 * The pause before a step whose bench setup differs from the last one's.
 *
 * A modal task, so it dims the page: nothing else should be done on the bench
 * until the cable has moved. It stops below the toolbar (`keepToolbar`), so
 * the header's Stop and the app-wide E-Stop stay in reach while it is up.
 * Portalled, so it shows over whatever page is open, not only Test Sequence.
 */
import { Box, Button, Stack, Typography } from '@mui/material'
import ArrowIcon from '@mui/icons-material/ArrowForwardRounded'
import CableIcon from '@mui/icons-material/CableRounded'
import { ModalShell, MONO, TEXT } from '../../ui'
import type { PathLossTable } from '../../lib/pathLoss'
import type { SetupText } from '../../store/fullRunStore'
import { lossSummary } from './setups'

interface Props {
  open: boolean
  /** "Step 4 · BLE CW". */
  stepLabel: string
  from: SetupText | null
  to: SetupText
  /** The path loss the steps on `to` are corrected by, and where it comes
   *  from ("the BLE setup's own table", "the app's table"). The loss changes with the
   *  cabling, and the prompt is where the cabling changes. */
  pathLoss: PathLossTable | null
  pathLossSource: string
  onContinue: () => void
  onStop: () => void
}

/** The calibrated points shown before the rest are counted. */
const POINTS_SHOWN = 6

export function RecablePrompt({ open, stepLabel, from, to, pathLoss, pathLossSource, onContinue, onStop }: Props) {
  const pts = pathLoss?.points ?? []
  return (
    <ModalShell
      open={open}
      title="Re-cable the bench"
      subtitle={`Before ${stepLabel}`}
      maxWidth="xs"
      keepToolbar
      footer={{
        // Focus lands on Stop, not Continue: the prompt opens mid-run, and an
        // Enter or Space still on its way from the last key would otherwise
        // resume transmitting into a cable nobody has moved yet.
        secondary: <Button onClick={onStop} autoFocus>Stop run</Button>,
        primary: <Button variant="contained" onClick={onContinue}>Cabled, continue run</Button>,
      }}
    >
      <Stack spacing={2} sx={{ pt: 0.5 }}>
        <Stack direction="row" alignItems="center" spacing={1.5}>
          <CableIcon sx={{ color: 'warning.main' }} />
          <Typography sx={{ ...TEXT.section, color: from ? 'text.secondary' : 'text.disabled' }}>
            {from?.name ?? 'Unknown'}
          </Typography>
          <ArrowIcon sx={{ color: 'text.secondary', fontSize: 20 }} />
          <Typography sx={TEXT.section}>{to.name}</Typography>
        </Stack>
        <Box sx={{ p: 1.5, borderRadius: '10px', bgcolor: 'action.hover' }}>
          <Typography sx={{ fontSize: 14, lineHeight: 1.5, whiteSpace: 'pre-line' }}>
            {to.instructions}
          </Typography>
        </Box>
        <Box>
          <Typography sx={{ ...TEXT.label }}>
            Path loss: {pathLossSource}{pathLoss ? ` · ${lossSummary(pathLoss)}` : ''}
          </Typography>
          {pts.length > 0 && (
            <Typography sx={{ fontFamily: MONO, fontSize: 12.5, color: 'text.secondary', mt: 0.25 }}>
              {pts.slice(0, POINTS_SHOWN).map((p) => `${p.freqMhz} MHz ${p.db} dB`).join(' · ')}
              {pts.length > POINTS_SHOWN ? ` · +${pts.length - POINTS_SHOWN} more` : ''}
            </Typography>
          )}
          <Typography sx={{ ...TEXT.hint, color: 'text.secondary', mt: 0.25 }}>
            Check it is this cabling's. Stop the run to change it under Setups.
          </Typography>
        </Box>
        <Typography sx={{ ...TEXT.hint, color: 'text.secondary' }}>
          The run waits here. Nothing transmits until you continue.
        </Typography>
      </Stack>
    </ModalShell>
  )
}
