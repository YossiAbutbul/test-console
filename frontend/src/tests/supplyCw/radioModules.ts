import { createElement } from 'react'
// The DC symbol, as the LoRa Voltage Sweep.
import PowerInputIcon from '@mui/icons-material/PowerInputRounded'
import type { TestModule } from '../types'
import { BleVoltageSweepPage, LteVoltageSweepPage } from './RadioVoltageSweepPages'

export const lteSupplyCwModule: TestModule = {
  id: 'lte-supply-cw',
  label: 'Voltage Sweep',
  protocol: 'LTE',
  group: 'TX',
  icon: createElement(PowerInputIcon, { fontSize: 'small' }),
  Page: LteVoltageSweepPage,
  requiresConnection: true,
  requiresInstruments: true,
}

export const bleSupplyCwModule: TestModule = {
  id: 'ble-supply-cw',
  label: 'Voltage Sweep',
  protocol: 'BLE',
  group: 'TX',
  icon: createElement(PowerInputIcon, { fontSize: 'small' }),
  Page: BleVoltageSweepPage,
  requiresConnection: true,
  requiresInstruments: true,
}
