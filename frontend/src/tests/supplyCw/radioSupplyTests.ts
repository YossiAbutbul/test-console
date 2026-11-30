/**
 * LTE and BLE Voltage Sweep: each radio's CW sweep at the nominal supply and
 * nominal ± a swing (makeSupplyTest.ts). The channel unit and LTE bands are
 * rig-wide, read as the CW pages read them.
 */
import { DEFAULT_BANDS } from '../../lib/earfcn'
import { STORAGE_KEYS } from '../../store/keys'
import { storage } from '../../store/persistent'
import {
  bleSupplyCwPageSnapshot, lteSupplyCwPageSnapshot,
} from '../../store/voltageSweepStores'
import { parseBleCwCsv } from '../bleCw/csv'
import { bleCwTest, type BleCwRaw } from '../bleCw/sweepTest'
import type { ChannelUnit } from '../lte/channel'
import { parseLteCwCsv } from '../lteCw/csv'
import { lteCwTest, type LteCwRaw } from '../lteCw/sweepTest'
import { makeSupplyTest, withSupplyColumn } from './makeSupplyTest'

/** The settings stored for a page, results left out. */
function settingsOf(a: Record<string, unknown> | undefined): Record<string, unknown> {
  const rest = structuredClone(a ?? {})
  delete rest.results
  return rest
}

export const lteSupplyTest = makeSupplyTest(lteCwTest, {
  id: 'lte-supply-cw',
  label: 'LTE Voltage Sweep',
  slug: 'lte-voltage-sweep',
  fromPage: () => ({
    ...(settingsOf(lteSupplyCwPageSnapshot.automation) as LteCwRaw),
    unit: storage.get<ChannelUnit>(STORAGE_KEYS.lteChannelUnit, 'mhz'),
    bands: storage.get<number[]>(STORAGE_KEYS.lteBands, DEFAULT_BANDS),
  }),
})

export const bleSupplyTest = makeSupplyTest(bleCwTest, {
  id: 'ble-supply-cw',
  label: 'BLE Voltage Sweep',
  slug: 'ble-voltage-sweep',
  fromPage: () => ({
    ...(settingsOf(bleSupplyCwPageSnapshot.automation) as BleCwRaw),
    unit: bleSupplyCwPageSnapshot.unit ?? 'channel',
  }),
})

export const parseLteSupplyCsv = withSupplyColumn(parseLteCwCsv)
export const parseBleSupplyCsv = withSupplyColumn(parseBleCwCsv, 'Channel')
