/**
 * Module-level snapshot for the BLE Modulated page.
 *
 * Sibling of `bleCwPageStore`, and like it holds no radio state -- not the
 * power the DUT is on, not packets on air -- for the reason given there.
 * The automation is BLE CW's with the packets' fields added, so its rows and
 * results are BLE CW's types.
 */

import type { PowerSourceState } from '../lib/powerSource'
import type { BleChannelUnit, BleCwPageSnapshot, BleCwPageTab } from './bleCwPageStore'
import { makePageStore } from './makePageStore'
import { STORAGE_KEYS } from './keys'

/** The packets every point sends, as typed. Run-wide: the channel and
 *  power are the rows'. Raw firmware values, as on the manual tab. */
export interface BlePacketFields {
  dataLength?: string
  payloadPattern?: string
  phyType?: string
}

export interface BleModulatedPageSnapshot {
  tab?: BleCwPageTab
  /** Its own, not the CW page's: the two are mounted together. */
  unit?: BleChannelUnit
  manualPowerSource?: Partial<PowerSourceState>
  manualMeasure?: { power: boolean; current: boolean }
  manual?: {
    channel?: string
    power?: string
    seconds?: string
    dataLength?: string
    payloadPattern?: string
    phyType?: string
  }
  automation?: NonNullable<BleCwPageSnapshot['automation']> & BlePacketFields
}

const store = makePageStore<BleModulatedPageSnapshot>(
  STORAGE_KEYS.bleModulatedPage, {}, { bulk: ['automation.results'] },
)

export const bleModulatedPageSnapshot = store.snapshot
export const persistBleModulatedPage = store.persist
export const flushBleModulatedPage = store.flush
