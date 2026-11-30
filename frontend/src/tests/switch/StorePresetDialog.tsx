import { Box, Button, Stack, Typography } from '@mui/material'
import type { ServoTarget } from '../../api/servo'
import { KeySpinner, MONO, ModalShell, TEXT } from '../../ui'

interface Props {
  open: boolean
  /** The preset about to be overwritten. Kept by the caller after closing,
   *  so the text does not change during the fade. */
  target: ServoTarget
  /** What this console last stored it at, if it ever did. */
  oldAngle: number | null
  /** Where the servo stands, which is what Store records; null when the host
   *  does not know (after a preset move, before one has been stored here). */
  newAngle: number | null
  /** The angle field, when it says something other than where the servo is:
   *  a typed angle that was never Moved to is not what gets stored. */
  fieldAngle: number | null
  pending: boolean
  onConfirm: () => void
  onCancel: () => void
}

/**
 * Asks before Store overwrites a preset on the servo.
 *
 * Store sits beside Move, and a mis-click replaced a calibrated path position
 * with nothing on screen to say so. The confirm names both angles so the
 * operator can see what is lost, and says when the angle field is not where
 * the servo actually is.
 */
export function StorePresetDialog({
  open, target, oldAngle, newAngle, fieldAngle, pending, onConfirm, onCancel,
}: Props) {
  const t = target
  const row = (label: string, value: string, sub?: string) => (
    <Stack direction="row" alignItems="baseline" spacing={1.5}>
      <Typography sx={{ ...TEXT.label, color: 'text.secondary', width: 88, flexShrink: 0 }}>{label}</Typography>
      <Typography sx={{ fontFamily: MONO, fontWeight: 600, fontSize: 15 }}>{value}</Typography>
      {sub && <Typography sx={{ ...TEXT.hint, color: 'text.secondary' }}>{sub}</Typography>}
    </Stack>
  )
  return (
    <ModalShell
      open={open}
      onClose={pending ? undefined : onCancel}
      maxWidth="xs"
      title={`Store as ${t}?`}
      footer={{
        secondary: (
          <Button variant="outlined" color="inherit" onClick={onCancel} disabled={pending}>
            Cancel
          </Button>
        ),
        primary: (
          <Button
            variant="contained"
            onClick={onConfirm}
            disabled={pending}
            startIcon={pending ? <KeySpinner /> : undefined}
          >
            Store as {t}
          </Button>
        ),
      }}
    >
      <Typography sx={{ ...TEXT.hint, color: 'text.secondary', mb: 2 }}>
        This overwrites the {t} position stored on the servo. Go {t} moves there from then on.
      </Typography>
      <Stack spacing={1}>
        {row('Stored now', oldAngle == null ? 'unknown' : `${oldAngle}°`,
          oldAngle == null ? 'not stored from this console' : 'last stored here')}
        {row('New', newAngle == null ? 'unknown' : `${newAngle}°`, 'where the servo stands')}
      </Stack>
      {fieldAngle != null && newAngle != null && fieldAngle !== newAngle && (
        <Box sx={{ mt: 2 }}>
          <Typography sx={{ ...TEXT.hint, color: 'warning.main' }}>
            The angle field reads {fieldAngle}°, but the servo has not been moved there.
            Press Move first to store {fieldAngle}°.
          </Typography>
        </Box>
      )}
    </ModalShell>
  )
}
