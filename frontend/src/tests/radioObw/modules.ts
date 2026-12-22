import { createElement } from 'react'
// As LoRa Occupied BW: a span between two edges.
import WidthNormalIcon from '@mui/icons-material/WidthNormalRounded'
import type { TestModule } from '../types'
import { BleObwPage, LteObwPage } from './RadioObwPages'

export const lteObwModule: TestModule = {
  id: 'lte-obw',
  label: 'Occupied BW',
  protocol: 'LTE',
  group: 'TX',
  icon: createElement(WidthNormalIcon, { fontSize: 'small' }),
  Page: LteObwPage,
  requiresConnection: true,
  // Analyzer only: without one there is no spectrum to measure.
  requiresInstruments: true,
}

export const bleObwModule: TestModule = {
  id: 'ble-obw',
  label: 'Occupied BW',
  protocol: 'BLE',
  group: 'TX',
  icon: createElement(WidthNormalIcon, { fontSize: 'small' }),
  Page: BleObwPage,
  requiresConnection: true,
  requiresInstruments: true,
}
