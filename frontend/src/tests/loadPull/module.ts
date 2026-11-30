import { createElement } from 'react'
// Two overlapping circles, read as the Smith chart's impedance circles: it
// shared Frequency Accuracy's target glyph, twice in each protocol's list.
import JoinInnerIcon from '@mui/icons-material/JoinInnerRounded'
import type { TestModule } from '../types'
import { LoadPullPage } from './LoadPullPage'

export const loadPullModule: TestModule = {
  id: 'load-pull',
  label: 'Load Pull Test',
  protocol: 'LoRa',
  group: 'Other',
  icon: createElement(JoinInnerIcon, { fontSize: 'small' }),
  Page: LoadPullPage,
  requiresConnection: false,
  requiresInstruments: true,
}
