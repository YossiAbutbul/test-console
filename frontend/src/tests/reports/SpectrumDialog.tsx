/**
 * Average spectrum: each point in the report measured with the
 * spectrum analyzer, its traces
 * from every unit laid over each other with their average, drawn as the
 * analyzer's screen (levels in dBm). Worked out by the backend
 * (backend/reports/spectra.py). The report's own sheets and its export carry
 * the same graphs (backend/reports/spectrum_charts.py); here each is larger,
 * read point by point, with the units' figures beside it.
 *
 * The units stay on the graph by default: an average alone hides the one
 * unit that is not like the others.
 */
import { useMemo, useState } from 'react'
import {
  Box, Button, MenuItem, Table, TableBody, TableCell, TableHead, TableRow, Typography,
} from '@mui/material'
import { useTheme } from '@mui/material/styles'
import { useQuery } from '@tanstack/react-query'
import { CartesianGrid, Line, LineChart, ReferenceDot, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { reportsApi, type PointSpectra } from '../../api/reports'
import { LabeledField } from '../../components/LabeledField'
import { fmt } from '../../lib/format'
import {
  ModalShell, MONO, NUM_CELL_SX, SegmentedChoice, TEXT, TRACE_ASPECT, VerdictMark, traceFreqTicks,
  traceLevels, useTraceChart,
} from '../../ui'

type Lines = 'units' | 'average'

const tempText = (t: string) => (t ? `${t} °C` : 'no temperature')

export function SpectrumDialog({ open, pid, reportName, onClose }: {
  open: boolean
  pid: string
  reportName: string
  onClose: () => void
}) {
  return open ? <Body pid={pid} reportName={reportName} onClose={onClose} /> : null
}

function Body({ pid, reportName, onClose }: { pid: string; reportName: string; onClose: () => void }) {
  // Under ['report', id], so an added or removed run takes it along.
  const q = useQuery({ queryKey: ['report', pid, 'spectra'], queryFn: () => reportsApi.spectra(pid) })
  const [picked, setPicked] = useState(0)
  const [lines, setLines] = useState<Lines>('units')
  const points = q.data?.points ?? []
  const p = points[picked] ?? points[0]
  return (
    <ModalShell
      open
      onClose={onClose}
      maxWidth="lg"
      title="Average spectrum"
      subtitle={reportName}
      headerActions={p && (
        <SegmentedChoice<Lines>
          value={lines} text aria-label="Lines shown"
          options={[{ value: 'units', label: 'Average + units' }, { value: 'average', label: 'Average only' }]}
          onChange={setLines}
        />
      )}
      paperSx={{ height: 820, maxHeight: '92vh' }}
      contentSx={{ display: 'flex', flexDirection: 'column', minHeight: 0, gap: 1.5 }}
      footer={{
        primary: <Button variant="contained" disableElevation onClick={onClose}>Done</Button>,
      }}
    >
      {!p ? (
        <Typography sx={{ ...TEXT.label, color: q.isError ? 'error.main' : 'text.secondary', m: 'auto', textAlign: 'center', maxWidth: 400 }}>
          {q.isPending ? 'Loading…'
            : q.isError ? `Could not load the spectra: ${(q.error as Error).message}`
              : 'No spectrum in this report yet. Each point measured with the spectrum analyzer keeps its spectrum when its results are added; points read by the power sensor have none, nor have results from before this version.'}
        </Typography>
      ) : (
        <>
          <Box sx={{ width: '100%', flexShrink: 0 }}>
            <LabeledField select label="Point" value={String(points.indexOf(p))}
              onChange={(e) => setPicked(Number(e.target.value))}>
              {points.map((x, i) => (
                <MenuItem key={i} value={String(i)}>
                  {x.title} · {x.point} · {tempText(x.temperature)}
                  <Box component="span" sx={{ ...TEXT.hint, color: 'text.secondary', ml: 1 }}>
                    {x.units.length} unit{x.units.length === 1 ? '' : 's'}
                  </Box>
                </MenuItem>
              ))}
            </LabeledField>
          </Box>
          <Typography noWrap sx={{ ...TEXT.hint, color: 'text.secondary', flexShrink: 0 }}>
            Average of {p.units.length}{q.data!.unit_count > p.units.length ? ` of ${q.data!.unit_count}` : ''} unit{Math.max(p.units.length, q.data!.unit_count) === 1 ? '' : 's'}
            {' · '}{p.capture}{p.loss_added ? ' · path loss added' : ''}
            {q.data!.not_in_sheets?.includes(p.title) ? ' · too many points for graphs in the Excel, shown here only' : ''}
          </Typography>
          <Box sx={{ overflow: 'auto', minHeight: 0, flexGrow: 1 }}>
            <SpectrumChart p={p} showUnits={lines === 'units'} />
            <UnitsTable p={p} />
          </Box>
        </>
      )}
    </ModalShell>
  )
}

function SpectrumChart({ p, showUnits }: { p: PointSpectra; showUnits: boolean }) {
  const theme = useTheme()
  const trace = useTraceChart()
  const t = trace.chart
  const view = useMemo(() => {
    const n = p.mean_dbm.length
    const step = (p.stop_hz - p.start_hz) / (n - 1)
    const x = (i: number) => (p.start_hz + i * step) / 1e6
    return {
      data: p.mean_dbm.map((mean, i) => {
        const row: Record<string, number> = { x: x(i), mean }
        p.units.forEach((u, k) => { row[`u${k}`] = u.dbm[i] })
        return row
      }),
      x0: x(0), x1: x(n - 1),
      // Ranged to the highest unit, shown or not, so the switch above the
      // graph changes the lines and not the scale. A little higher for the
      // marker's text.
      levels: withMarker(traceLevels(Math.max(...p.units.map((u) => u.peak_dbm)) + (p.marker ? 5 : 0)), p.marker?.dbm),
    }
  }, [p])
  // Enough decimals to tell two divisions of the span apart.
  const digits = Math.max(1, Math.ceil(-Math.log10((view.x1 - view.x0) / 10)) + 1)
  return (
    <Box sx={{ aspectRatio: TRACE_ASPECT, maxHeight: 320, width: '100%', ...trace.wellSx }}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={view.data} margin={{ top: 22, right: 30, bottom: 20, left: 4 }}>
          <CartesianGrid stroke={t.grid} />
          <XAxis
            dataKey="x" type="number" domain={[view.x0, view.x1]} allowDataOverflow
            ticks={traceFreqTicks(view.x0, view.x1)} interval={0}
            // Every other division labelled, as on the OBW page.
            tickFormatter={(v: number, i: number) => (i % 2 === 0 ? v.toFixed(digits) : '')}
            {...trace.axis}
            label={{ value: 'MHz', position: 'insideBottomRight', offset: -12, ...t.labelStyle }}
          />
          <YAxis
            domain={view.levels.domain} ticks={view.levels.ticks} interval={0} allowDataOverflow
            {...trace.axis} {...trace.yAxis('dBm')}
          />
          <Tooltip
            formatter={(v: number | string) => (typeof v === 'number' ? `${v.toFixed(2)} dBm` : v)}
            labelFormatter={(v) => `${Number(v).toFixed(digits + 1)} MHz`}
            contentStyle={t.tooltipStyle}
          />
          {showUnits && p.units.map((u, k) => (
            <Line key={u.label} name={u.label} dataKey={`u${k}`} type="linear" stroke={t.seriesColor(k)}
              strokeWidth={1} strokeOpacity={0.8} dot={false} activeDot={false} isAnimationActive={false} />
          ))}
          {/* Last, so it is drawn over the units. */}
          <Line name="Average" dataKey="mean" type="linear" stroke={AVERAGE} strokeWidth={2.25}
            dot={false} activeDot={false} isAnimationActive={false} />
          {/* As on the workbook's graph (backend/reports/spectrum_charts.py). */}
          {p.marker && (
            <ReferenceDot x={p.marker.freq_mhz} y={p.marker.dbm} r={4.5} fill={MARKER} stroke={theme.palette.background.paper}
              label={{ value: p.marker.text, position: 'top', fontSize: 13, fontWeight: 700, fill: MARKER }} />
          )}
        </LineChart>
      </ResponsiveContainer>
    </Box>
  )
}

/** The scale carried down to a marker in the noise, which was not drawn. */
function withMarker(l: ReturnType<typeof traceLevels>, dbm: number | undefined): ReturnType<typeof traceLevels> {
  let low = l.domain[0]
  const more: number[] = []
  while (dbm != null && dbm < low) more.push(low -= 10)
  return { domain: [low, l.domain[1]], ticks: [...l.ticks, ...more] }
}

/** The page's ink rather than a series colour: it is not one of the units. */
const AVERAGE = 'currentColor'
/** backend/reports/spectrum_charts.py MARKER_COLOR, lighter for a dark page. */
const MARKER = '#F03E3E'

function Swatch({ color, thick }: { color: string; thick?: boolean }) {
  return (
    <Box component="span" sx={{
      display: 'inline-block', width: 16, height: thick ? 3 : 2, borderRadius: 1, bgcolor: color, mr: 1, verticalAlign: 'middle',
    }} />
  )
}

/** The graph's legend, with each unit's own figures: the verdicts are per
 *  unit, the average has none. */
function UnitsTable({ p }: { p: PointSpectra }) {
  const { chart } = useTraceChart()
  // Only an occupied bandwidth test has one.
  const obw = p.units.some((u) => u.obw_hz != null)
  const kHz = (hz: number | null) => fmt(hz == null ? null : hz / 1000, 1)
  return (
    <Table size="small" sx={{ mt: 1, '& td, & th': { fontSize: 12.5, whiteSpace: 'nowrap' } }}>
      <TableHead>
        <TableRow>
          <TableCell>Unit</TableCell>
          <TableCell>Run</TableCell>
          <TableCell>Peak [dBm]</TableCell>
          {obw && <TableCell>{p.units[0].percent} % OBW [kHz]</TableCell>}
          <TableCell>Verdict</TableCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {p.units.map((u, k) => (
          <TableRow key={u.label}>
            <TableCell>
              <Swatch color={chart.seriesColor(k)} />
              <Box component="span" sx={{ fontFamily: MONO }}>{u.label}</Box>
              {u.name && <Box component="span" sx={{ color: 'text.secondary', ml: 1 }}>{u.name}</Box>}
            </TableCell>
            <TableCell sx={NUM_CELL_SX}>{u.run}</TableCell>
            <TableCell sx={NUM_CELL_SX}>{fmt(u.peak_dbm, 2)}</TableCell>
            {obw && <TableCell sx={NUM_CELL_SX}>{kHz(u.obw_hz)}</TableCell>}
            <TableCell><VerdictMark verdict={u.verdict === 'pass' || u.verdict === 'fail' ? u.verdict : null} /></TableCell>
          </TableRow>
        ))}
        <TableRow sx={{ '& td': { fontWeight: 600 } }}>
          <TableCell><Swatch color="text.primary" thick />Average</TableCell>
          <TableCell />
          <TableCell sx={NUM_CELL_SX}>{fmt(Math.max(...p.mean_dbm), 2)}</TableCell>
          {obw && <TableCell />}
          <TableCell />
        </TableRow>
      </TableBody>
    </Table>
  )
}
