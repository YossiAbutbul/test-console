/**
 * The Supply card every Voltage Sweep page and step shares: the nominal
 * voltage, the swing either side of it, the settle after each move, and one
 * line saying which voltages the run will step through (or why none).
 */
import { FieldGrid, Section } from '../../ui'
import { LabeledField } from '../../components/LabeledField'
import {
  DEFAULT_NOMINAL_V, DEFAULT_PERCENT, DEFAULT_SUPPLY_SETTLE_MS, MAX_PERCENT, fmtVolts, voltagesOf,
  type SupplyValues,
} from './sweepTest'

export function SupplySection({ value, onChange, maxV, disabled, editor = false }: {
  value: SupplyValues
  onChange: (update: (s: SupplyValues) => SupplyValues) => void
  /** The DC supply limit (Settings). */
  maxV: number
  disabled: boolean
  /** Inside a Test Sequence step: no card of its own. */
  editor?: boolean
}) {
  const volts = voltagesOf(value.nominalV, value.percent)
  const nominalBad = !(Number(value.nominalV) > 0)
  const pct = Number(value.percent)
  const percentBad = value.percent.trim() === '' || !(pct >= 0 && pct <= MAX_PERCENT)
  const overLimit = volts.some((v) => v > maxV)
  // One line, always there, so the card never changes height: the steps
  // the run will take, or why it has none.
  const stepsLine = nominalBad || percentBad
    ? 'Enter a nominal voltage and a swing'
    : overLimit
      ? `${fmtVolts(volts)} V · above the ${maxV} V DC supply limit (Settings)`
      : `${fmtVolts(volts)} V · supply back to ${value.nominalV} V after`

  return (
    <Section title="Supply" panel={!editor} grow={!editor} hint={stepsLine}>
      <FieldGrid>
        <LabeledField
          label="Nominal" hint="V" type="number" value={value.nominalV}
          error={nominalBad} disabled={disabled}
          onChange={(e) => onChange((s) => ({ ...s, nominalV: e.target.value }))}
          placeholder={DEFAULT_NOMINAL_V}
          inputProps={{ step: 0.1, min: 0, 'aria-label': 'Nominal supply voltage' }}
        />
        <LabeledField
          label="Swing" hint="± %" type="number" value={value.percent}
          error={percentBad} disabled={disabled}
          onChange={(e) => onChange((s) => ({ ...s, percent: e.target.value }))}
          placeholder={DEFAULT_PERCENT}
          inputProps={{ step: 1, min: 0, max: MAX_PERCENT, 'aria-label': 'Supply swing in percent' }}
        />
        <LabeledField
          label="Supply settle" hint="ms" type="number" value={value.supplySettleMs}
          disabled={disabled}
          onChange={(e) => onChange((s) => ({
            ...s, supplySettleMs: Math.max(0, Math.min(60_000, Number(e.target.value) || 0)),
          }))}
          placeholder={String(DEFAULT_SUPPLY_SETTLE_MS)}
          inputProps={{ step: 100, min: 0, 'aria-label': 'Supply settle in milliseconds' }}
        />
      </FieldGrid>
    </Section>
  )
}
