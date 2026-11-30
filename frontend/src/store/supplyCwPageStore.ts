/**
 * Module-level snapshot for the LoRa Voltage Sweep page: the LoRa CW sweep's
 * rows, settle and power source, the supply's own settings, and the results.
 * Kept apart from the CW page's store so the two keep their own plans.
 */
import type { PowerSourceState } from '../lib/powerSource'
import { makePageStore } from './makePageStore'
import { STORAGE_KEYS } from './keys'
import type { AutomationResultRow, AutomationSweepRow } from './powerPageStore'

/** A LoRa CW result row, at the supply voltage it was measured at. */
export interface SupplyCwResultRow extends AutomationResultRow {
  /** What the supply was set to. The measured voltage is `voltage_v`. */
  supply_v: number
}

/** How the supply is stepped, as typed. */
export interface SupplyCwSupply {
  /** The DUT's normal supply, in V ("3.6"). */
  nominalV?: string
  /** How far either side of it, in % ("10" for 3.24 and 3.96 V). */
  percent?: string
  /** Wait after each supply move, ms. */
  supplySettleMs?: number
}

export interface SupplyCwPageSnapshot {
  automation?: {
    rows?: Array<Partial<AutomationSweepRow>>
    settleMs?: number
    powerSource?: Partial<PowerSourceState>
    supply?: SupplyCwSupply
    results?: SupplyCwResultRow[]
  }
}

const store = makePageStore<SupplyCwPageSnapshot>(STORAGE_KEYS.supplyCwPage, {}, { bulk: ['automation.results'] })

export const supplyCwPageSnapshot = store.snapshot
export const persistSupplyCwPage = store.persist
