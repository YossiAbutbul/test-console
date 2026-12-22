import { alpha } from '@mui/material/styles'
/**
 * One point's max-held trace, with what was worked out from it on top: the
 * occupied band shaded between its two edges, the x dB edges and the level
 * they were taken at, and the limits the point was judged against.
 *
 * Frequencies are offsets from the point's own centre, in kHz: three points
 * 12 MHz apart then share an axis, and a centre that drifted shows as the
 * band sitting off zero.
 */
import { useMemo } from 'react'
import { Box, Stack, Typography } from '@mui/material'
import { useTheme } from '@mui/material/styles'
import {
  Area, CartesianGrid, ComposedChart, ReferenceArea, ReferenceLine, ResponsiveContainer, XAxis, YAxis,
} from 'recharts'
import { fmt } from '../../lib/format'
import { MONO, TEXT, VerdictMark, useTraceChart } from '../../ui'
import type { ObwMeasured, ObwResultRow } from '../../store/obwPageStore'
import { BW_KHZ } from './limits'

/**
 * Drawn as the analyzer's own screen: 10 frequency divisions across the span
 * and 8 level divisions of 10 dB from a reference level at the top, at the
 * screen's grid -- but wider than its 10:8 shape (2:1), so it does not take
 * the page's height. The shape is fixed, so the box never changes size with
 * what it shows -- a trace, an empty state, another row.
 */
const X_DIVS = 10
const Y_DIVS = 8
const DB_PER_DIV = 10
const SCREEN_ASPECT = '2 / 1'

const off = (hz: number | null, center: number) => (hz == null ? null : (hz - center) / 1000)

const loraSignal = (r: ObwResultRow) => `${BW_KHZ[r.bandwidth] ?? r.bandwidth} kHz · SF${r.datarate}`

function obwSummary(r: ObwMeasured, signal?: string): string {
  const parts = [
    `${r.freq_mhz.toFixed(3)} MHz`, signal ?? loraSignal(r as ObwResultRow),
    `${r.percent} % OBW ${fmt(r.obw_hz == null ? null : r.obw_hz / 1000, 1)} kHz`,
    `${r.x_db} dB BW ${fmt(r.xdb_hz == null ? null : r.xdb_hz / 1000, 1)} kHz`,
  ]
  return parts.join(' · ')
}

export function ObwTraceChart({ row, signal, live }: {
  row: ObwMeasured | null
  /** What the row keyed ("5 MHz · MCS 5 · 6 RB"); absent, a LoRa row's. */
  signal?: string
  /** Set while a point holds: the label in place of the verdict, which
   *  is not settled until the hold ends. */
  live?: string
}) {
  const trace = useTraceChart()
  const t = trace.chart
  const theme = useTheme()

  const view = useMemo(() => {
    if (!row?.trace_dbm || row.trace_start_hz == null || row.trace_stop_hz == null || row.trace_dbm.length < 2) {
      return null
    }
    const center = row.freq_mhz * 1e6
    const n = row.trace_dbm.length
    const df = (row.trace_stop_hz - row.trace_start_hz) / (n - 1)
    const data = row.trace_dbm.map((y, i) => ({ x: (row.trace_start_hz! + i * df - center) / 1000, y }))
    const peak = Math.max(...row.trace_dbm)
    // The reference level: the first whole 10 dB step at least 5 dB above
    // the peak, as an analyzer is ranged; the bottom 80 dB under it.
    const ref = Math.ceil((peak + 5) / DB_PER_DIV) * DB_PER_DIV
    const yDomain: [number, number] = [ref - Y_DIVS * DB_PER_DIV, ref]
    const yTicks = Array.from({ length: Y_DIVS + 1 }, (_, i) => ref - i * DB_PER_DIV)
    const lim: Array<{ x: number; label: string }> = []
    const add = (hz: number | null, label: string) => {
      const x = off(hz, center)
      if (x != null) lim.push({ x, label })
    }
    if (row.edge_lo_mhz != null) add(row.edge_lo_mhz * 1e6, 'limit')
    if (row.edge_hi_mhz != null) add(row.edge_hi_mhz * 1e6, 'limit')
    // A width limit is drawn about the band it limits, so its two lines are
    // where that band's edges may go at most (or must reach at least).
    const around = (mid: number | null, w: number | null, sign: string) => {
      if (mid == null || w == null) return
      add(mid - w / 2, `${sign} ${fmt(w / 1000, 0)} kHz`)
      add(mid + w / 2, '')
    }
    const obwMid = row.obw_low_hz != null && row.obw_high_hz != null ? (row.obw_low_hz + row.obw_high_hz) / 2 : null
    const xdbMid = row.xdb_low_hz != null && row.xdb_high_hz != null ? (row.xdb_low_hz + row.xdb_high_hz) / 2 : null
    around(obwMid, row.obw_max_hz, '≤')
    around(obwMid, row.obw_min_hz, '≥')
    around(xdbMid, row.xdb_max_hz, '≤')
    around(xdbMid, row.xdb_min_hz, '≥')
    return {
      data, yDomain, peak, lim,
      x0: data[0].x, x1: data[n - 1].x, yTicks,
      xTicks: Array.from({ length: X_DIVS + 1 }, (_, i) => data[0].x + (i * (data[n - 1].x - data[0].x)) / X_DIVS),
      lo: off(row.obw_low_hz, center), hi: off(row.obw_high_hz, center),
      xlo: off(row.xdb_low_hz, center), xhi: off(row.xdb_high_hz, center),
    }
  }, [row])

  const empty = row == null
    ? 'Run a point to see its trace here.'
    : row.error && !row.trace_dbm
      ? row.error
      : !row.trace_dbm
        ? 'No trace for this row (imported from a file).'
        : null

  const text = theme.palette.text.primary
  const bandColor = t.seriesColor(1)
  // Neutral ink, red only on a FAIL: red dashes on every trace made a passing
  // point look alarmed, the same reason red was taken out of chart series.
  const limitColor = row?.verdict === 'fail' ? theme.palette.error.main : alpha(theme.palette.text.primary, 0.6)

  return (
    <Box>
      {/* One line, always there: the summary or a dash, so the chart under
          it does not move when a row is picked. */}
      <Stack direction="row" spacing={1} alignItems="center" sx={{ height: 24, minWidth: 0 }}>
        <Typography noWrap sx={{ ...TEXT.micro, fontFamily: MONO, color: 'text.secondary', minWidth: 0, flexGrow: 1 }}
          title={row ? `${obwSummary(row, signal)}${row.limit_label ? ` · ${row.limit_label}` : ''}` : undefined}
        >
          {row ? obwSummary(row, signal) : ''}
        </Typography>
        {live
          ? <Typography noWrap sx={{ ...TEXT.micro, fontFamily: MONO, color: 'secondary.main', flexShrink: 0 }}>{live}</Typography>
          : row && <VerdictMark verdict={row.verdict} />}
      </Stack>
      {/* The kit's trace well and axes (ui/chart/traceChart), as the
          Spectrum Analyzer's screen has them: in Mid and Dark,
          background.default all but vanished into the card. */}
      <Box sx={{ aspectRatio: SCREEN_ASPECT, position: 'relative', ...trace.wellSx }}>
        {view ? (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={view.data} margin={{ top: 22, right: 20, bottom: 20, left: 4 }}>
              <CartesianGrid stroke={t.grid} />
              <XAxis
                dataKey="x" type="number" domain={[view.x0, view.x1]} allowDataOverflow
                ticks={view.xTicks} interval={0}
                // Every other division labelled: eleven numbers do not fit.
                tickFormatter={(v: number, i: number) => (i % 2 === 0 ? v.toFixed(0) : '')}
                {...trace.axis}
                label={{ value: 'kHz from centre', position: 'insideBottomRight', offset: -12, ...t.labelStyle }}
              />
              <YAxis
                domain={view.yDomain} ticks={view.yTicks} interval={0} allowDataOverflow
                {...trace.axis}
                // The analyzer's trace, as read: absolute level, not relative.
                {...trace.yAxis('dBm')}
              />
              {view.lo != null && view.hi != null && (
                <ReferenceArea
                  x1={view.lo} x2={view.hi} ifOverflow="hidden"
                  fill={bandColor} fillOpacity={0.14} stroke="none"
                  label={{
                    value: `${row!.percent} % · ${fmt(row!.obw_hz! / 1000, 1)} kHz`, position: 'insideTop',
                    fontSize: 12, fontFamily: MONO, fill: text,
                  }}
                />
              )}
              <Area
                dataKey="y" type="linear" baseValue={view.yDomain[0]} isAnimationActive={false}
                stroke={t.seriesColor(0)} strokeWidth={1.25} fill={t.seriesColor(0)} fillOpacity={0.07}
                dot={false} activeDot={false}
              />
              {[view.lo, view.hi].map((x, i) => x != null && (
                <ReferenceLine key={`e${i}`} x={x} stroke={bandColor} strokeWidth={1.5} />
              ))}
              {[view.xlo, view.xhi].map((x, i) => x != null && (
                <ReferenceLine key={`x${i}`} x={x} stroke={text} strokeOpacity={0.6} strokeDasharray="4 3" />
              ))}
              {row!.xdb_hz != null && (
                <ReferenceLine
                  y={view.peak - row!.x_db} stroke={text} strokeOpacity={0.6} strokeDasharray="4 3"
                  label={{
                    value: `−${row!.x_db} dB · ${fmt(row!.xdb_hz / 1000, 1)} kHz`, position: 'insideBottomLeft',
                    fontSize: 12, fontFamily: MONO, fill: text,
                  }}
                />
              )}
              {view.lim.map((l, i) => (
                <ReferenceLine
                  key={`l${i}`} x={l.x} stroke={limitColor} strokeDasharray="6 3" strokeOpacity={0.8}
                  // At the bottom: at the top it ran into the bandwidth's own label.
                  label={l.label ? { value: l.label, position: 'insideBottomLeft', fontSize: 12, fill: limitColor } : undefined}
                />
              ))}
            </ComposedChart>
          </ResponsiveContainer>
        ) : (
          <Stack alignItems="center" justifyContent="center" sx={{ height: '100%', px: 2 }}>
            <Typography sx={{ ...TEXT.micro, color: row?.error ? 'error.main' : 'text.secondary', textAlign: 'center' }}>
              {empty}
            </Typography>
          </Stack>
        )}
      </Box>
    </Box>
  )
}
