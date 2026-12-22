import { Autocomplete, Box, InputAdornment, Stack, TextField, Typography } from '@mui/material'
import { useRef } from 'react'
import { TEMPERATURE_PRESETS, parseTemperature } from './temperature'

/** The last entry in the list: picking it empties the field for typing. */
const CUSTOM = 'custom'
const OPTIONS: string[] = [...TEMPERATURE_PRESETS, CUSTOM]

/** Shown on the presets as the template writes them: "+25 °C", "-20 °C". */
const label = (o: string) => `${Number(o) > 0 ? '+' : ''}${o} °C`

/**
 * The temperature a run was measured at, for "Add to report": one of the
 * ATP's three presets, or any value typed in. Patterned on
 * SupplyVoltageField: a free-text Autocomplete whose last item, Custom…,
 * clears the field for typing.
 */
export function TemperatureField({ value, title = 'Temperature', placeholder = '°C', onChange }: {
  value: string
  /** Its label, when it stands for more than one run. */
  title?: string
  placeholder?: string
  onChange: (next: string) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const bad = value.trim() !== '' && parseTemperature(value) == null
  return (
    // LabeledField's label row (it wraps a plain TextField only).
    <Stack spacing={0.5} sx={{ width: '100%' }}>
      <Box sx={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
        <Typography component="span" sx={{ fontSize: 13, fontWeight: 500, color: 'text.primary' }}>{title}</Typography>
        <Typography component="span" sx={{ ml: 1, fontSize: 12, color: bad ? 'error.main' : 'text.secondary' }}>
          {bad ? 'a number of °C, -100 to 200' : 'optional'}
        </Typography>
      </Box>
        <Autocomplete
          size="small"
          freeSolo
          disableClearable
          options={OPTIONS}
          // Every choice shown whatever is typed: three values and Custom
          // are the whole list.
          filterOptions={(o) => o}
          inputValue={value}
          onInputChange={(_, v, reason) => {
            if (reason === 'reset' && v === CUSTOM) return
            onChange(v)
          }}
          onChange={(_, v) => {
            if (v === CUSTOM) {
              onChange('')
              setTimeout(() => input.current?.focus(), 0)
            }
          }}
          getOptionLabel={(o) => o}
          renderOption={({ key, ...props }, o) => (
            <li key={key} {...props}>
              {o === CUSTOM
                ? <Typography sx={{ fontSize: 13, color: 'text.secondary' }}>Custom…</Typography>
                : <Typography sx={{ fontSize: 13, fontVariantNumeric: 'tabular-nums' }}>{label(o)}</Typography>}
            </li>
          )}
          renderInput={(params) => (
            <TextField
              {...params}
              inputRef={input}
              error={bad}
              placeholder={placeholder}
              InputProps={{
                ...params.InputProps,
                endAdornment: (
                  <>
                    <InputAdornment position="end" sx={{ mr: -0.5, '& p': { fontSize: 13 } }}>°C</InputAdornment>
                    {params.InputProps.endAdornment}
                  </>
                ),
              }}
              inputProps={{ ...params.inputProps, 'aria-label': 'Temperature', inputMode: 'decimal', style: { fontVariantNumeric: 'tabular-nums' } }}
            />
          )}
        />
    </Stack>
  )
}
