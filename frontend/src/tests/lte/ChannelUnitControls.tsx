import { IconButton, Tooltip } from '@mui/material'
import TuneIcon from '@mui/icons-material/FilterListRounded'
import { SegmentedChoice } from '../../ui'
import { useChannelHold, type ChannelUnit } from './channel'

interface Props {
  unit: ChannelUnit
  onUnitChange: (u: ChannelUnit) => void
  onEditBands: () => void
  /** Held for a reason of the caller's own as well (its own run). */
  disabled?: boolean
}

/**
 * The MHz / EARFCN toggle and the Bands key, as every LTE page shows them.
 * Disabled, with the reason in their tooltips, while a run holds the rig (see
 * `useChannelHold`); the same two controls either way, so nothing moves when
 * a run starts. A fragment, so each caller lays the two out as it did.
 */
export function ChannelUnitControls({ unit, onUnitChange, onEditBands, disabled }: Props) {
  const hold = useChannelHold()
  const off = disabled || hold != null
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
      <Tooltip title={hold ?? 'Bands in use'}>
        <span>
          <IconButton size="small" aria-label="Bands in use" onClick={onEditBands} disabled={off}>
            <TuneIcon sx={{ fontSize: 18 }} />
          </IconButton>
        </span>
      </Tooltip>
    </>
  )
}
