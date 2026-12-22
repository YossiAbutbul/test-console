/**
 * What judges and captures an LTE or BLE Occupied BW point: the limits on its
 * 99 % and x dB widths, and the analyzer's span, filters and hold. The same
 * fields on the page (two to a row, beside the trace) and in a Test Sequence
 * step (`compact`: as many to a row as fit).
 */
import { Box } from '@mui/material'
import { LabeledField } from '../../components/LabeledField'
import { selectOnFocus } from '../../lib/selectOnFocus'
import type { RadioObwFields as Fields } from '../../store/radioObwStores'
import { fieldBad } from './makeObwTest'

const FIELDS: Array<[key: keyof Fields, label: string, hint: string]> = [
  ['obwMinKhz', 'OBW min', 'kHz'], ['obwMaxKhz', 'OBW max', 'kHz'],
  ['xdbMinKhz', 'x dB min', 'kHz'], ['xdbMaxKhz', 'x dB max', 'kHz'],
  ['percent', 'OBW', '%'], ['xdb', 'x', 'dB down'],
  ['spanKhz', 'Span', 'kHz'], ['holdS', 'Max hold', 's'],
  ['rbwKhz', 'RBW', 'kHz'], ['vbwKhz', 'VBW', 'kHz'],
]
const LIMITS = new Set<keyof Fields>(['obwMinKhz', 'obwMaxKhz', 'xdbMinKhz', 'xdbMaxKhz'])

export function RadioObwFields({ value, onChange, disabled, compact = false }: {
  value: Fields
  onChange: (v: Fields) => void
  disabled: boolean
  compact?: boolean
}) {
  return (
    <Box sx={{
      display: 'grid', gap: 1.5,
      gridTemplateColumns: compact ? 'repeat(auto-fill, minmax(120px, 1fr))' : 'minmax(0, 1fr) minmax(0, 1fr)',
    }}
    >
      {FIELDS.map(([key, label, hint]) => (
        <LabeledField
          key={key} label={label} hint={hint} value={value[key]} disabled={disabled}
          placeholder={LIMITS.has(key) ? 'none' : undefined}
          error={fieldBad(key, value[key])}
          onChange={(e) => onChange({ ...value, [key]: e.target.value })}
          onFocus={selectOnFocus}
          slotProps={{ htmlInput: { 'aria-label': `${label}, ${hint}` } }}
        />
      ))}
    </Box>
  )
}
