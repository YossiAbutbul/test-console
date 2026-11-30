import { useContext } from 'react'
import { Button, Stack, Tooltip, Typography } from '@mui/material'
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded'
import { CONTROL_H, MiniAction, SegmentedChoice } from '../../ui'
import { MENU_LABEL_W, SweepMenuContext } from '../engine/automationLayout'
import { useChannelHold, type ChannelUnit } from './channel'

interface Props {
  unit: ChannelUnit
  onUnitChange: (u: ChannelUnit) => void
  onEditBands: () => void
  /** Held for a reason of the caller's own as well (its own run). */
  disabled?: boolean
  /** The ticked bands, named on the Bands key in the Sweep settings menu. */
  bands?: number[]
}

/**
 * The MHz / EARFCN toggle and the Bands key, as every LTE page shows them.
 * Disabled, with the reason in their tooltips, while a run holds the rig (see
 * `useChannelHold`); the same two controls either way, so nothing moves when
 * a run starts. A fragment, so each caller lays the two out as it did.
 */
/** The ticked bands for the Bands key: a few by name, then a count, so a
 *  long list reads at a glance rather than ellipsizing mid-band. */
const BANDS_SHOWN = 3
function bandsSummary(bands: number[] | undefined): string {
  if (!bands?.length) return 'Choose'
  const shown = bands.slice(0, BANDS_SHOWN).map((b) => `B${b}`).join(', ')
  const rest = bands.length - BANDS_SHOWN
  return rest > 0 ? `${shown} +${rest} more` : shown
}

export function ChannelUnitControls({ unit, onUnitChange, onEditBands, disabled, bands }: Props) {
  const hold = useChannelHold()
  const off = disabled || hold != null
  const inMenu = useContext(SweepMenuContext)
  if (inMenu) {
    // In the Sweep settings menu: two named rows, and Bands a key that says
    // which are ticked, rather than a bare glyph nobody read as Bands.
    const label = (text: string) => (
      <Typography sx={{ fontSize: 13, color: 'text.secondary', width: MENU_LABEL_W, flexShrink: 0 }}>{text}</Typography>
    )
    return (
      <>
        <Stack direction="row" alignItems="center" spacing={0.75}>
          {label('Channel')}
          <Tooltip title={hold ?? ''} disableHoverListener={!hold}>
            <span style={{ display: 'inline-flex' }}>
              <SegmentedChoice
                value={unit} aria-label="Channel unit"
                options={[{ value: 'mhz', label: 'MHz' }, { value: 'earfcn', label: 'EARFCN' }]}
                onChange={onUnitChange} disabled={off}
              />
            </span>
          </Tooltip>
        </Stack>
        <Stack direction="row" alignItems="center" spacing={0.75}>
          {label('Bands')}
          <Tooltip title={hold ?? ''} disableHoverListener={!hold}>
            <span style={{ display: 'inline-flex', minWidth: 0, flexGrow: 1 }}>
              <Button
                size="small" variant="outlined" color="inherit" onClick={onEditBands} disabled={off}
                aria-label="Bands in use" endIcon={<ChevronRightRoundedIcon />}
                sx={{
                  height: CONTROL_H.sm, minWidth: 0, flexGrow: 1, justifyContent: 'space-between',
                  textTransform: 'none', fontWeight: 500, borderColor: 'divider',
                  '& .MuiButton-endIcon': { ml: 0.5, color: 'text.secondary' },
                }}
              >
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {bandsSummary(bands)}
                </span>
              </Button>
            </span>
          </Tooltip>
        </Stack>
      </>
    )
  }
  return (
    <>
      <Tooltip title={hold ?? ''} disableHoverListener={!hold}>
        <span style={{ display: 'inline-flex' }}>
          <SegmentedChoice
            value={unit}
            aria-label="Channel unit"
            options={[
              { value: 'mhz', label: 'MHz' },
              { value: 'earfcn', label: 'EARFCN' },
            ]}
            onChange={onUnitChange}
            disabled={off}
          />
        </span>
      </Tooltip>
      {/* Named, not a filter glyph: the glyph read as anything but Bands. */}
      <Tooltip title={hold ?? ''} disableHoverListener={!hold}>
        <span>
          <MiniAction aria-label="Bands in use" onClick={onEditBands} disabled={off}>
            Bands
          </MiniAction>
        </span>
      </Tooltip>
    </>
  )
}
