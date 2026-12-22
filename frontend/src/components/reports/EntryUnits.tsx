/**
 * Add to report, several entries at once: each one's own unit and
 * temperature. One line per entry, so a step measured again on another unit
 * or in a chamber is filed as what it was.
 */
import { Box, TextField, Typography } from '@mui/material'
import { selectOnFocus } from '../../lib/selectOnFocus'
import { TEXT } from '../../ui'
import { parseTemperature } from './temperature'

export interface EntryUnit {
  /** As typed. */
  mac: string
  temperature: string
}

/** Rows in view before the list scrolls: the dialog's Note and keys stay in
 *  reach under a long sequence. */
const ROWS_IN_VIEW = 6
const ROW_H = 40

export function EntryUnits({ titles, units, onChange }: {
  titles: string[]
  units: EntryUnit[]
  onChange: (i: number, patch: Partial<EntryUnit>) => void
}) {
  const head = { ...TEXT.hint, color: 'text.secondary' }
  return (
    <Box
      role="group"
      aria-label="Each test's unit and temperature"
      sx={{
        display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 150px 84px', columnGap: 1.5, alignItems: 'center',
        maxHeight: ROW_H * ROWS_IN_VIEW + 24, overflowY: 'auto', scrollbarGutter: 'stable',
      }}
    >
      <Typography sx={head}>Test</Typography>
      <Typography sx={head}>DUT MAC</Typography>
      <Typography sx={head}>Temp [°C]</Typography>
      {titles.map((title, i) => {
        const u = units[i]
        return (
          <Box key={i} sx={{ display: 'contents' }}>
            <Typography noWrap title={title} sx={{ ...TEXT.label, height: ROW_H, lineHeight: `${ROW_H}px` }}>{title}</Typography>
            <TextField
              size="small" value={u.mac} placeholder="unknown" onFocus={selectOnFocus}
              onChange={(e) => onChange(i, { mac: e.target.value })}
              slotProps={{ htmlInput: { 'aria-label': `DUT MAC, test ${i + 1}`, spellCheck: false, style: { fontFamily: 'monospace' } } }}
            />
            <TextField
              size="small" value={u.temperature} placeholder="none" onFocus={selectOnFocus}
              error={u.temperature.trim() !== '' && parseTemperature(u.temperature) == null}
              onChange={(e) => onChange(i, { temperature: e.target.value })}
              slotProps={{ htmlInput: { 'aria-label': `Temperature, test ${i + 1}` } }}
            />
          </Box>
        )
      })}
    </Box>
  )
}
