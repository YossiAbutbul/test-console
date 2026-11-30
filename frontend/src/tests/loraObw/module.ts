import { createElement } from 'react'
// A span between two edges, for a bandwidth; it was a network-port glyph.
import WidthNormalIcon from '@mui/icons-material/WidthNormalRounded'
import type { TestModule } from '../types'
import { ObwPage } from './ObwPage'

export const loraObwModule: TestModule = {
  id: 'lora-obw',
  label: 'Occupied BW',
  protocol: 'LoRa',
  group: 'TX',
  icon: createElement(WidthNormalIcon, { fontSize: 'small' }),
  Page: ObwPage,
  requiresConnection: true,
  // Analyzer only: without one there is no spectrum to measure.
  requiresInstruments: true,
}
