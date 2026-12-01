import { createElement } from 'react'
import CompareIcon from '@mui/icons-material/StackedLineChartRounded'
import type { TestModule } from '../types'
import { lazyNamed } from '../../lib/lazyNamed'

const ComparePage = lazyNamed(() => import('./ComparePage'), 'ComparePage')

/** Beside Product Reports, whose runs it reads: a report's units set against
 *  each other. `protocol` is required by the type and means nothing here. */
export const compareModule: TestModule = {
  id: 'compare',
  label: 'Compare Units',
  protocol: 'LoRa',
  group: 'Runs & Reports',
  root: true,
  icon: createElement(CompareIcon, { fontSize: 'small' }),
  Page: ComparePage,
  requiresConnection: false,
}
