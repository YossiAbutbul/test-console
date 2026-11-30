import { memo, useRef } from 'react'
import {
  Box, Table, TableBody, TableCell, TableHead, TableRow,
} from '@mui/material'
import type { ResultRow } from '../../types/models'
import { fmt } from '../../lib/format'
import { FollowLatest, useFollowBottom, HeadCell, NUM_CELL_SX } from '../../ui'

/**
 * Columns follow the sweep's configuration — Power, PA DC, HP Max — and mirror
 * the exported workbook, so a row reads the same in both. One exception: the
 * workbook also carries `Raw [dBm]`, the uncorrected sensor reading, which
 * exists so a wrong path loss can be undone after the fact. That is a job for
 * the file, not for a screen showing corrected numbers.
 */
const Row = memo(function Row({ r }: { r: ResultRow }) {
  return (
    <TableRow>
      <TableCell sx={NUM_CELL_SX}>{r.idx + 1}</TableCell>
      <TableCell sx={NUM_CELL_SX}>{r.power_dbm_setting}</TableCell>
      <TableCell sx={NUM_CELL_SX}>{r.pa_duty_cycle}</TableCell>
      <TableCell sx={NUM_CELL_SX}>{r.hp_max}</TableCell>
      <TableCell sx={NUM_CELL_SX}>{fmt(r.tx_power_dbm, 2)}</TableCell>
      <TableCell sx={NUM_CELL_SX}>
        {fmt(r.current_a == null ? null : r.current_a * 1000, 1)}
      </TableCell>
      {/* Voltage is supplementary — a point can record current without it — so
          this is the one numeric cell that is routinely blank. */}
      <TableCell sx={NUM_CELL_SX}>{fmt(r.voltage_v, 2)}</TableCell>
      <TableCell sx={{ fontSize: 12 }}>
        {r.error
          ? <Box component="span" sx={{ color: 'error.main' }}>{r.error}</Box>
          : r.ok
            ? <Box component="span" sx={{ color: 'text.secondary' }}>ok</Box>
            : ''}
      </TableCell>
    </TableRow>
  )
})

export function SweepResultsTable({ rows }: { rows: ResultRow[] }) {
  const scrollRef = useRef<HTMLDivElement | null>(null)

  // Follow the newest row, unless the operator has scrolled up to read one.
  const follow = useFollowBottom(scrollRef, rows.length)

  // No "no data yet" line: with no rows the table still shows, header and
  // an empty body, so the panel looks the same before the first row as after.

  return (
    // overflowX hidden, not auto. The vertical scrollbar takes ~15px out of
    // the content box, so a `width: 100%` fixed-layout table overflows by
    // exactly that much and earns a horizontal scrollbar it has no use for --
    // a strip of dead space along the bottom of the panel. The columns are
    // percentage widths on a fixed layout, so there is nothing to scroll to.
    // Fills the Results card, as every page's table does; the card's floor
    // (ResultsFloor) is what keeps it readable. Taking whatever the page had
    // left with no floor gave nothing at all once the cards above it grew
    // (the spectrum card).
    <Box ref={scrollRef} sx={{ flex: '1 1 0', minHeight: 0, overflowY: 'scroll', overflowX: 'hidden' }}>
      <Table size="small" stickyHeader sx={{ tableLayout: 'fixed', width: '100%' }}>
        <colgroup>
          <col style={{ width: 40 }} />
          <col style={{ width: '13%' }} />
          <col style={{ width: '11%' }} />
          <col style={{ width: '11%' }} />
          <col style={{ width: '18%' }} />
          <col style={{ width: '14%' }} />
          <col style={{ width: '10%' }} />
          <col style={{ width: '16%' }} />
        </colgroup>
        <TableHead>
          <TableRow>
            <HeadCell label="#" numeric />
            {/* Same two names the workbook uses. "Power (dBm)" next to
                "Measured (dBm)" read as though one of them was not commanded. */}
            <HeadCell label="Power Set" unit="dBm" numeric />
            <HeadCell label="PA duty cycle" numeric />
            <HeadCell label="HP max" numeric />
            <HeadCell label="Measured" unit="dBm" numeric />
            <HeadCell label="Current" unit="mA" numeric />
            <HeadCell label="V" unit="V" numeric />
            <HeadCell label="Status" />
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((r) => <Row key={r.idx} r={r} />)}
        </TableBody>
      </Table>
      <FollowLatest follow={follow} />
    </Box>
  )
}
