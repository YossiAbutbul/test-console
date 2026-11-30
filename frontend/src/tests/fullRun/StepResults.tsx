/**
 * One step's measured points, read-only: what its last run found, and while
 * it runs, what it has found so far.
 *
 * Open during a run without touching it -- a look, not an action -- so a
 * failure can be understood while the rest of the sequence carries on. It
 * opens on the points that failed when there are any, since that is what the
 * operator came to see; the tally's keys show the rest.
 *
 * Composed from the kit, as every results table is (`ResultsCard` in
 * engine/AutomationKit.tsx): `HeadCell` headings with their units in
 * brackets, numbers left-aligned in the mono face (`NUM_CELL_SX`), the FAIL
 * wash (`FAIL_ROW_SX`) and the PASS / FAIL tally as its filter
 * (`VerdictTally`). It was a third table style -- right-aligned proportional
 * numbers, bare units, zebra rows and its own Problems / All filter -- so a
 * LoRa CW result looked and filtered differently here and on its page.
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Box, Table, TableBody, TableCell, TableHead, TableRow } from '@mui/material'
import { tallyVerdicts } from '../../lib/verdict'
import { FAIL_ROW_SX, HeadCell, NUM_CELL_SX, VerdictMark, VerdictTally, type VerdictFilter } from '../../ui'
import type { JudgedRow } from '../engine/sweepTest'
import type { AnySweepTest } from '../engine/sweepTest'

interface Props {
  test: AnySweepTest
  rows: JudgedRow[]
  /** The step is the one in flight: its table is still filling. Its tally
   *  counts up as the rows land; nothing else here changes. */
  live: boolean
}

/** Rows in view before the table scrolls. */
const ROWS_IN_VIEW = 4
/** A row's height before one has been measured (a step with no points yet). */
const ROW_H_FALLBACK = 33
/** The heading's, likewise. */
const HEAD_H_FALLBACK = 37

type Cell = string | number | boolean | null | undefined

interface Col {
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
function columnsOf(header: readonly string[], body: Cell[][]): Col[] {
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

export function StepResults({ test, rows }: Props) {
  const t = tallyVerdicts(rows)
  const [filter, setFilter] = useState<VerdictFilter>(t.fail > 0 ? 'fail' : 'all')
  // A filter whose rows are gone -- a new run -- falls back to everything,
  // rather than an empty table with a key still lit (as ResultsCard).
  const shownFilter: VerdictFilter = filter !== 'all' && t[filter] === 0 ? 'all' : filter
  const { header, body } = test.csv(rows)
  const cols = columnsOf(header, body)
  const shown = body
    .map((cells, i) => ({ cells, row: rows[i], i }))
    .filter((x) => shownFilter === 'all' || x.row.verdict === shownFilter)

  // Always four rows tall under the heading, measured rather than assumed: a
  // row's height follows its font and padding, and the sideways scrollbar,
  // when there is one, takes room too. A fixed height, not a cap: as a cap
  // the box grew from 0 to 4 rows as a live step filled, and changed with
  // the filter, pushing every step below it down the list mid-run. Set on
  // the element, after layout, so nothing re-renders.
  const boxRef = useRef<HTMLDivElement | null>(null)
  const rowH = useRef(ROW_H_FALLBACK)
  const headH = useRef(HEAD_H_FALLBACK)
  useLayoutEffect(() => {
    const box = boxRef.current
    if (!box) return
    const head = box.querySelector('thead tr')?.getBoundingClientRect().height
    if (head) headH.current = head
    const row = box.querySelector('tbody tr')?.getBoundingClientRect().height
    if (row) rowH.current = row
    const chrome = box.offsetHeight - box.clientHeight // the sideways scrollbar, if any
    box.style.height = `${Math.ceil(headH.current + rowH.current * ROWS_IN_VIEW + chrome)}px`
  })

  // Each column as wide as its widest value across every point -- not just
  // the ones shown -- so changing the filter moves nothing. In `ch`: the
  // numbers are in the mono face, so a digit is one.
  const widths = cols.map((c) => {
    if (c.key === 'verdict') return '84px'
    const longest = Math.max(
      c.name.length + (c.unit ? c.unit.length + 3 : 0),
      ...body.map((cells, i) => String(c.text(cells, rows[i])).length),
    )
    const ch = c.key === 'status' ? Math.min(longest, 32) : longest
    return `calc(${ch}ch + 24px)`
  })
  const tableW = `calc(${['44px', ...widths].join(' + ')})`

  return (
    <Box>
      {/* Zeros before the first point too, so the first row lands in a
          table that is already where it will stay. */}
      <VerdictTally
        pass={t.pass}
        fail={t.fail}
        na={rows.length - t.total}
        measured={rows.length}
        filter={shownFilter}
        onFilter={setFilter}
      />
      <Box
        ref={boxRef}
        sx={{
          overflow: 'auto', scrollbarGutter: 'stable',
          border: 1, borderColor: 'divider', borderRadius: '10px', bgcolor: 'background.paper',
        }}
      >
        <Table size="small" stickyHeader sx={{ tableLayout: 'fixed', width: tableW, minWidth: '100%' }}>
          <colgroup>
            <col style={{ width: 44 }} />
            {widths.map((w, i) => <col key={i} style={{ width: w }} />)}
          </colgroup>
          <TableHead>
            <TableRow>
              <HeadCell label="#" numeric />
              {cols.map((c) => <HeadCell key={c.key} label={c.name} unit={c.unit} numeric={c.numeric} />)}
            </TableRow>
          </TableHead>
          <TableBody>
            {/* Each row keeps its own index, so "#7" is still the seventh
                point whatever the filter. */}
            {shown.map(({ cells, row, i }) => (
              <TableRow key={i} sx={row.verdict === 'fail' ? FAIL_ROW_SX : undefined}>
                <TableCell sx={NUM_CELL_SX}>{i + 1}</TableCell>
                {cols.map((c) => (
                  <TableCell
                    key={c.key}
                    sx={{
                      ...(c.numeric ? NUM_CELL_SX : { whiteSpace: 'nowrap' }),
                      overflow: 'hidden', textOverflow: 'ellipsis',
                      // 12 px: the table's floor, as the pages' Status column.
                      ...(c.key === 'status' ? { fontSize: 12 } : null),
                      ...(c.key === 'status' && row.error ? { color: 'error.main' } : null),
                    }}
                    title={c.key === 'status' && row.error ? row.error : undefined}
                  >
                    {c.render(cells, row)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Box>
    </Box>
  )
}
