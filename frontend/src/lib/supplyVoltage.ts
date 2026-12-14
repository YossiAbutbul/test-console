/**
 * The DUT's supply voltage on a CW page: optional, set on the DC analyzer
 * just before Send keys the radio. Off, the page leaves the analyzer's
 * setpoint as it finds it, which is how every CW page behaved before.
 */
import { dcAnalyzerApi } from '../api/dcAnalyzer'
import { roundVolts, sameVolts } from './dcSupplySync'

/** As typed: a string, so a half-typed value ("3.") survives. */
export interface SupplyVoltageState {
  enabled: boolean
  volts: string
}

/** The DUT's low, nominal and high supply. */
export const SUPPLY_PRESETS_V = ['3.24', '3.6', '3.96'] as const

/** A typo guard for these pages, far tighter than the analyzer's own 60 V
 *  (MAX_VOLTAGE_V): a slipped "36" would land on the DUT. */
export const SUPPLY_MAX_V = 5

export const SUPPLY_VOLTAGE_DEFAULT: SupplyVoltageState = { enabled: false, volts: '3.6' }

export function supplyVoltageOf(saved?: Partial<SupplyVoltageState> | null): SupplyVoltageState {
  return { ...SUPPLY_VOLTAGE_DEFAULT, ...(saved ?? {}) }
}

/** The volts to set, or null when the field is not a usable voltage. */
export function supplyVolts(s: SupplyVoltageState): number | null {
  const n = Number(s.volts)
  return s.volts.trim() !== '' && Number.isFinite(n) && n > 0 && n <= SUPPLY_MAX_V ? n : null
}

/** Whether Send can go: always when off; when on, only on a usable value. */
export function supplyVoltageValid(s: SupplyVoltageState): boolean {
  return !s.enabled || supplyVolts(s) != null
}

/**
 * Set the analyzer to the page's voltage, when it asks for one. The output
 * is left as it is: switching it is the sidebar's, and a Send that powered
 * the DUT up or down would be a surprise. Throws when the analyzer reports
 * the setpoint refused, so the radio is not keyed at the wrong voltage.
 */
export async function applySupplyVoltage(
  s: SupplyVoltageState, log: (msg: string) => void,
): Promise<void> {
  const v = s.enabled ? supplyVolts(s) : null
  if (v == null) return
  const st = await dcAnalyzerApi.apply({ voltage_v: v })
  if (st.error) throw new Error(`Supply voltage not set: ${st.error}`)
  // Read back, not taken on trust: the backend answers with what the
  // analyzer reports after the write, so a setpoint it quietly refused shows
  // here rather than as a tone at the old voltage.
  if (st.voltage_set_v == null) throw new Error(`Supply voltage: could not read the setpoint back after setting ${v} V`)
  if (!sameVolts(st.voltage_set_v, v)) {
    throw new Error(`Supply voltage not set: the analyzer reads ${roundVolts(st.voltage_set_v)} V, not ${v} V`)
  }
  log(`Supply set to ${v} V (read back ${roundVolts(st.voltage_set_v)} V)`)
}

/** The instruments a Send needs: the DC analyzer too when it sets the
 *  voltage, whether or not it reads current. */
export function withSupplyInstrument<T extends string>(ids: T[], s: SupplyVoltageState): (T | 'dc-analyzer')[] {
  return s.enabled && !ids.includes('dc-analyzer' as T) ? [...ids, 'dc-analyzer'] : ids
}

/** What an automation step sends: `supply_v` only when the box is ticked
 *  (StepIn.supply_v in backend/sequence/models.py; the runner sets and reads
 *  it back before the step's first point). */
export function wiredSupplyOf(s?: SupplyVoltageState): { supply_v?: number } {
  const v = s?.enabled ? supplyVolts(s) : null
  return v == null ? {} : { supply_v: v }
}

/** The report's settings line, when the run set the supply. */
export function supplyReportRows(s?: SupplyVoltageState): [string, string][] {
  const v = s?.enabled ? supplyVolts(s) : null
  return v == null ? [] : [['Supply', `${v} V`]]
}

export const SUPPLY_PROBLEM = `the supply voltage must be above 0, up to ${SUPPLY_MAX_V} V`
