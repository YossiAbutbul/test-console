import { createElement } from 'react'
import DescriptionIcon from '@mui/icons-material/DescriptionRounded'
import type { TestModule } from '../types'
import { lazyNamed } from '../../lib/lazyNamed'

// Lazy: Univer, the spreadsheet, which only this page uses, is most of the app's JS.
const ReportsPage = lazyNamed(() => import('./ReportsPage'), 'ReportsPage')

/** Rig-level, like the instrument pages: a report spans protocols and tests.
 *  `protocol` is required by the type and means nothing here. */
export const reportsModule: TestModule = {
  id: 'reports',
  label: 'Product Reports',
  protocol: 'LoRa',
  group: 'Runs & Reports',
  root: true,
  icon: createElement(DescriptionIcon, { fontSize: 'small' }),
  Page: ReportsPage,
  requiresConnection: false,
}
