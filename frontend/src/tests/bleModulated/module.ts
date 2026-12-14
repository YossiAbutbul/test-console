import { createElement } from 'react'
import GraphicEqIcon from '@mui/icons-material/GraphicEqRounded'
import type { TestModule } from '../types'
import { BleModulatedPage } from './BleModulatedPage'

export const bleModulatedModule: TestModule = {
  id: 'ble-modulated',
  label: 'Modulated',
  protocol: 'BLE',
  group: 'TX',
  icon: createElement(GraphicEqIcon, { fontSize: 'small' }),
  Page: BleModulatedPage,
  requiresConnection: true,
}
