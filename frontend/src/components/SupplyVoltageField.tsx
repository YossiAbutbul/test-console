import { Autocomplete, Box, Checkbox, FormControlLabel, InputAdornment, Stack, TextField, Typography } from '@mui/material'
import { useRef } from 'react'
import {
  SUPPLY_MAX_V, SUPPLY_PRESETS_V, supplyVolts, type SupplyVoltageState,
} from '../lib/supplyVoltage'

/** The last entry in the list: picking it empties the field for typing. */
const CUSTOM = 'custom'
const OPTIONS: string[] = [...SUPPLY_PRESETS_V, CUSTOM]

/**
 * "Set supply voltage", one row in a CW page's Measure section: a checkbox,
 * then the voltage -- one of the DUT's three supplies, or any value typed in.
 *
 * The field is always laid out, dimmed while unchecked, as the analyzer
 * fields under "Power from" are: a field that came and went moved the
 * section's other rows with each click.
 */
export function SupplyVoltageField({ value, onChange, disabled }: {
  value: SupplyVoltageState
  onChange: (next: SupplyVoltageState) => void
  disabled?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const set = (patch: Partial<SupplyVoltageState>) => onChange({ ...value, ...patch })
  const off = disabled || !value.enabled
  const bad = value.enabled && supplyVolts(value) == null
  return (
    <Stack direction="row" alignItems="center" spacing={1.5}>
      <FormControlLabel
        control={
          <Checkbox
            size="small"
            checked={value.enabled}
            disabled={disabled}
            onChange={(e) => set({ enabled: e.target.checked })}
            sx={{ py: 0.25 }}
          />
        }
        label={<Typography sx={{ fontSize: 13 }}>Set supply voltage</Typography>}
        sx={{ mr: 0, ml: -0.75 }}
      />
      <Box sx={{ opacity: value.enabled ? 1 : 0.55, transition: 'opacity 160ms ease-out' }}>
        <Autocomplete
          size="small"
          freeSolo
          disableClearable
          disabled={off}
          options={OPTIONS}
          // Every choice shown whatever is typed: three values and Custom
          // are the whole list, and filtering them to "3.6" hid the others.
          filterOptions={(o) => o}
          inputValue={value.volts}
          onInputChange={(_, v, reason) => {
            // MUI writes the chosen option's label back as the input; the
            // Custom entry handles its own.
            if (reason === 'reset' && v === CUSTOM) return
            set({ volts: v })
          }}
          onChange={(_, v) => {
            if (v === CUSTOM) {
              set({ volts: '' })
              // After MUI's own blur-and-close, so the caret stays in the field.
              setTimeout(() => input.current?.focus(), 0)
            }
          }}
          getOptionLabel={(o) => o}
          renderOption={({ key, ...props }, o) => (
            <li key={key} {...props}>
              {o === CUSTOM
                ? <Typography sx={{ fontSize: 13, color: 'text.secondary' }}>Custom…</Typography>
                : <Typography sx={{ fontSize: 13, fontVariantNumeric: 'tabular-nums' }}>{o} V</Typography>}
            </li>
          )}
          sx={{ width: 128 }}
          renderInput={(params) => (
            <TextField
              {...params}
              inputRef={input}
              error={bad}
              placeholder="Volts"
              title={bad ? `A voltage above 0, up to ${SUPPLY_MAX_V} V` : undefined}
              InputProps={{
                ...params.InputProps,
                endAdornment: (
                  <>
                    <InputAdornment position="end" sx={{ mr: -0.5, '& p': { fontSize: 13 } }}>V</InputAdornment>
                    {params.InputProps.endAdornment}
                  </>
                ),
              }}
              inputProps={{ ...params.inputProps, 'aria-label': 'Supply voltage', inputMode: 'decimal', style: { fontVariantNumeric: 'tabular-nums' } }}
            />
          )}
        />
      </Box>
      <Typography sx={{ fontSize: 12, color: 'text.secondary', whiteSpace: 'nowrap' }}>
        {value.enabled ? 'on the DC analyzer, before Send' : 'Left as the DC analyzer has it'}
      </Typography>
    </Stack>
  )
}
