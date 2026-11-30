/**
 * Which of a test's export columns a results table shows, and how: where it
 * measured, what it asked for, what it got, the current, and the verdict.
 * Shared by a Test Sequence step's results (StepResults.tsx) and the LTE and
 * BLE Voltage Sweep pages, which show whichever radio's columns they run.
 */
import type { ReactNode } from 'react'
import { VerdictMark } from '../../ui'
import type { JudgedRow } from '../engine/sweepTest'

export type Cell = string | number | boolean | null | undefined

export interface Col {
  key: string
  name: string
  unit?: string
  numeric: boolean
  render: (cells: Cell[], row: JudgedRow) => ReactNode
  /** The cell as text, for sizing its column. */
  text: (cells: Cell[], row: JudgedRow) => string
}

/** CSV headers kept for import, named on screen as the pages name them. */
const SHOWN_AS: Record<string, string> = { Datarate: 'SF / bps', 'CC [mA]': 'Current [mA]' }

const dash = (v: Cell) => (v == null || v === '' ? '' : String(v))

/** "Freq [MHz]" → name and unit. */
function splitHead(h: string): { name: string; unit?: string } {
  const m = /^(.*?)\s*\[(.+)\]$/.exec(h)
  return m ? { name: m[1], unit: m[2] } : { name: h }
}

/**
 * The columns worth reading here, from a test's export columns: where it
 * measured, what it asked for, what it got, the current, and the verdict. A
 * setting that is the same for every point (PA mode, BW, MCS...) adds nothing
 * and is left out; one that varies is kept, since it is what tells two rows
 * apart. Raw power, path loss, voltage and the limits stay in the report.
 */
export function columnsOf(header: readonly string[], body: Cell[][]): Col[] {
  const at = (h: string) => header.indexOf(h)
  const cols: Col[] = []
  const plain = (h: string, key = h, numeric = true) => {
    const i = at(h)
    if (i < 0) return
    // Shown under the on-screen name; the CSV header stays what import reads.
    cols.push({ key, ...splitHead(SHOWN_AS[h] ?? h), numeric, render: (c) => dash(c[i]), text: (c) => dash(c[i]) })
  }
  const varies = (h: string) => {
    const i = at(h)
    return i >= 0 && new Set(body.map((r) => String(r[i] ?? ''))).size > 1
  }
  // Voltage Sweep: the voltage a point ran at, first, as on its page.
  plain('Supply [V]')
  plain('Channel'); plain('EARFCN')
  plain('Freq [MHz]'); plain('Frequency [MHz]', 'freq')
  plain('Set [dBm]', 'set'); plain('Power param', 'set'); plain('Power [dBm]', 'set')
  // Mode Sweep's axes are what its rows are; LoRa OBW's BW and SF likewise
  // when a step mixes them.
  for (const h of ['Band', 'PA mode', 'Modem', 'BW', 'BW [kHz]', 'Datarate', 'SF', 'MCS', 'RBs', 'PA duty cycle', 'HP max']) {
    if (varies(h)) plain(h, h, h !== 'PA mode' && h !== 'Modem' && h !== 'BW')
  }
  plain('Measured [dBm]', 'measured')
  // Occupied bandwidth: the widths it is judged on.
  plain('OBW [kHz]', 'measured-obw'); plain('x dB BW [kHz]')
  // Frequency accuracy: what the zoom found, and how far off.
  plain('Error [Hz]'); plain('Error [ppm]')
  plain('CC [mA]')
  const st = at('Status') >= 0 ? at('Status') : at('Note')
  if (st >= 0) {
    const text = (c: Cell[], r: JudgedRow) => r.error ?? dash(c[st])
    cols.push({ key: 'status', name: 'Status', numeric: false, render: text, text })
  }
  // The verdict last, at the right edge: its mark is where the eye ends
  // each row, and the column of marks reads down the table at a glance.
  if (at('Verdict') >= 0) {
    cols.push({
      key: 'verdict', name: 'Verdict', numeric: false,
      render: (_c, r) => <VerdictMark verdict={r.verdict} />, text: () => 'FAIL',
    })
  }
  return cols
}

