import { createElement } from 'react'
// The DC symbol: what this page varies. The battery it had first read as
// the DC Analyzer component.
import PowerInputIcon from '@mui/icons-material/PowerInputRounded'
import type { TestModule } from '../types'
import { SupplyCwPage } from './SupplyCwPage'

export const supplyCwModule: TestModule = {
  id: 'supply-cw',
  label: 'Voltage Sweep',
  protocol: 'LoRa',
  group: 'TX',
  icon: createElement(PowerInputIcon, { fontSize: 'small' }),
  Page: SupplyCwPage,
  requiresConnection: true,
  requiresInstruments: true,
}
