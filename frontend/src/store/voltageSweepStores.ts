/**
 * Module-level snapshots for the LTE and BLE Voltage Sweep pages: each radio's
 * CW sweep settings as its CW page stores them, the supply's settings, and
 * the results. Their own, apart from the CW pages', so each keeps its plan.
 * (LoRa's is supplyCwPageStore.ts.)
 */
import { makePageStore } from './makePageStore'
import { STORAGE_KEYS } from './keys'
import type { SupplyCwSupply } from './supplyCwPageStore'
import type { BleChannelUnit } from './bleCwPageStore'

export interface VoltageSweepSnapshot {
  /** The radio's CW sweep settings (rows, settle, power source...), the
   *  supply's, and the results. Typed loosely here: each page reads it
   *  through its radio's own test (tests/supplyCw/radioSupplyTests.ts). */
  automation?: Record<string, unknown> & { supply?: SupplyCwSupply; results?: unknown[] }
  /** BLE only: channels or MHz, as the BLE CW page keeps its own. */
  unit?: BleChannelUnit
}

const lte = makePageStore<VoltageSweepSnapshot>(STORAGE_KEYS.lteSupplyCwPage, {}, { bulk: ['automation.results'] })
const ble = makePageStore<VoltageSweepSnapshot>(STORAGE_KEYS.bleSupplyCwPage, {}, { bulk: ['automation.results'] })

export const lteSupplyCwPageSnapshot = lte.snapshot
export const persistLteSupplyCwPage = lte.persist
export const bleSupplyCwPageSnapshot = ble.snapshot
export const persistBleSupplyCwPage = ble.persist
