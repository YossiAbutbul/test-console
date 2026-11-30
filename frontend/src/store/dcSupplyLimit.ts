/**
 * The highest voltage the sidebar DC Supply puts on the DUT. Set in Settings,
 * read by the footer: peers on one key, so a change in Settings reaches an
 * open footer at once. Apart from Sidebar.tsx so that file exports only
 * components (fast refresh).
 */
import { STORAGE_KEYS } from './keys'
import { usePersistedState } from './persistent'

/** The default ceiling. The LoRa, LTE and BLE units on this bench run from a
 *  3.6 V cell; 5 V leaves room for a USB-powered unit and still stops a
 *  mistyped 36. */
export const DUT_SUPPLY_DEFAULT_MAX_V = 5
/** The lowest limit Settings takes: below it the footer could set nothing. */
export const DUT_SUPPLY_MIN_LIMIT_V = 0.5

export function useDcSupplyLimit() {
  return usePersistedState<number>(STORAGE_KEYS.dcSupplyMaxV, DUT_SUPPLY_DEFAULT_MAX_V)
}
