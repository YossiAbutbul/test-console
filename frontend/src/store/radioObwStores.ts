/**
 * Module-level snapshots for the LTE and BLE Occupied BW pages: the radio's
 * signals as its Modulated page stores them, the limits and capture, and the
 * results. Their own, apart from the Modulated pages', so each keeps its
 * plan. (LoRa's is obwPageStore.ts.)
 */
import { makePageStore } from './makePageStore'
import { STORAGE_KEYS } from './keys'
import type { BleChannelUnit } from './bleCwPageStore'

/** What judges and captures every point, as typed; a blank limit is not
 *  judged. Widths in kHz. */
export interface RadioObwFields {
  /** The occupied bandwidth's share of the power, %. */
  percent: string
  obwMinKhz: string
  obwMaxKhz: string
  /** The x dB bandwidth's x. */
  xdb: string
  xdbMinKhz: string
  xdbMaxKhz: string
  spanKhz: string
  rbwKhz: string
  vbwKhz: string
  /** Max hold per point, seconds. */
  holdS: string
}

export interface RadioObwSnapshot {
  /** Typed loosely here: each page reads it through its radio's own test
   *  (tests/radioObw/radioObwTests.ts). */
  automation?: Record<string, unknown> & { obw?: Partial<RadioObwFields>; results?: unknown[] }
  /** BLE only: channels or MHz, as the BLE CW page keeps its own. */
  unit?: BleChannelUnit
}

const lte = makePageStore<RadioObwSnapshot>(STORAGE_KEYS.lteObwPage, {}, { bulk: ['automation.results'] })
const ble = makePageStore<RadioObwSnapshot>(STORAGE_KEYS.bleObwPage, {}, { bulk: ['automation.results'] })

export const lteObwPageSnapshot = lte.snapshot
export const persistLteObwPage = lte.persist
export const bleObwPageSnapshot = ble.snapshot
export const persistBleObwPage = ble.persist
