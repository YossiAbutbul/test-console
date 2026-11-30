import { createElement } from 'react'
// Two overlapping circles, read as the Smith chart's impedance circles: it
// shared Frequency Accuracy's target glyph, twice in each protocol's list.
import JoinInnerIcon from '@mui/icons-material/JoinInnerRounded'
import type { TestModule } from '../types'
import { LoadPullPage } from './LoadPullPage'

/**
 * Load Pull keyed with LTE CW instead of LoRa. The same page: only the TX
 * step differs, and the page branches on `protocol` for it.
 */
export const lteLoadPullModule: TestModule = {
  id: 'lte-load-pull',
  label: 'Load Pull Test',
  protocol: 'LTE',
  group: 'Other',
  icon: createElement(JoinInnerIcon, { fontSize: 'small' }),
  Page: LoadPullPage,
  requiresConnection: false,
  requiresInstruments: true,
}
