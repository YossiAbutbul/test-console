import { createElement } from 'react'
import SettingsEthernetIcon from '@mui/icons-material/SettingsEthernetRounded'
import type { TestModule } from '../types'
import { ObwPage } from './ObwPage'

export const loraObwModule: TestModule = {
  id: 'lora-obw',
  label: 'Occupied BW',
  protocol: 'LoRa',
  group: 'TX',
  icon: createElement(SettingsEthernetIcon, { fontSize: 'small' }),
  Page: ObwPage,
  requiresConnection: true,
  // Analyzer only: without one there is no spectrum to measure.
  requiresInstruments: true,
}
