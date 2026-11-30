/**
 * Frequency accuracy results as a graph: each point's error in ppm against
 * its frequency, one line per set power, with the tolerance as a band.
 *
 * Not the CW pages' results graph (tests/power/ResultsGraphModal): that one
 * plots a level against set power, and its axes and legend are written in
 * dBm. What a frequency accuracy run asks is whether the error drifts across
 * the band, so frequency is always X here. Frame, PNG export and Y range come
 * from the same chart kit.
 */
import { useMemo } from 'react'
import { Box, Typography } from '@mui/material'
import {
  CartesianGrid, Legend, Line, LineChart, ReferenceLine, Tooltip, XAxis, YAxis,
} from 'recharts'
import { useConnection } from '../../context/ConnectionContext'
import { macSlug } from '../../lib/download'
import { ChartFrame, ChartToolbar, ModalShell, TEXT, fileTimestamp, useChart } from '../../ui'
import type { AutoResult } from './AutomationPanel'

interface Props {
  open: boolean
  onClose: () => void
  results: AutoResult[]
  /** File name stem, as Export's: "frequency-accuracy". */
  slug: string
}

export function FreqGraphModal({ open, onClose, results, slug }: Props) {
  const chart = useChart()
  const { opts, theme } = chart
  const { status: ble } = useConnection()

  const { data, powers, limit } = useMemo(() => {
    const powers = [...new Set(results.map((r) => r.power))].sort((a, b) => a - b)
    const byFreq = new Map<number, Record<string, number | null>>()
    for (const r of results) {
      const row = byFreq.get(r.freqMhz) ?? { x: r.freqMhz }
      // A repeated point is a re-measurement; the latest reading stands, as
      // it does in the table.
      row[`p${powers.indexOf(r.power)}`] = r.errorPpm
      byFreq.set(r.freqMhz, row)
    }
    const data = [...byFreq.values()].sort((a, b) => (a.x as number) - (b.x as number))
    // One band only when every judged row shares it; mixed tolerances have
    // no single line to draw, and the verdict column already says which.
    const lims = new Set(results.map((r) => r.limitPpm).filter((l): l is number => l != null))
    return { data, powers, limit: lims.size === 1 ? [...lims][0] : null }
  }, [results])

  const unit = 'ppm'
  const downloadPng = () => {
    const base = macSlug(ble?.address) || slug
    const legend = opts.showLegend
      ? powers.map((p, i) => ({ label: `${p} dBm`, color: theme.seriesColor(i) }))
      : []
    return chart.exportPng(`${base}-error-${fileTimestamp()}.png`, legend)
  }

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      maxWidth="lg"
      title="Results graph"
      subtitle={`${results.length} point${results.length === 1 ? '' : 's'} · error against frequency`}
      headerActions={<ChartToolbar chart={chart} onDownload={downloadPng} disabled={results.length === 0} />}
      paperSx={{ height: 620, maxHeight: '90vh' }}
      contentSx={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}
    >
      {results.length === 0 ? (
        <Typography sx={{ ...TEXT.label, color: 'text.secondary', m: 'auto' }}>
          No data yet. Run the sweep first.
        </Typography>
      ) : (
        <Box sx={{ display: 'flex', flexDirection: 'column', flexGrow: 1, minHeight: 0, mt: 1 }}>
          <ChartFrame chart={chart}>
            <LineChart data={data} margin={{ top: 8, right: 24, bottom: 36, left: 12 }}>
              {opts.showGrid && <CartesianGrid strokeDasharray="3 3" stroke={theme.grid} />}
              <XAxis
                dataKey="x" type="number" domain={['dataMin', 'dataMax']}
                tickFormatter={(v: number) => v.toFixed(1)}
                label={{ value: 'Freq [MHz]', position: 'bottom', offset: 4, ...theme.labelStyle }}
                tick={theme.tick} stroke={theme.axisStroke}
              />
              <YAxis
                domain={chart.yDomain(limit != null ? [-limit * 1.25, limit * 1.25] : undefined)}
                allowDataOverflow
                label={{ value: `Error [${unit}]`, angle: -90, position: 'insideLeft', offset: 4, ...theme.labelStyle }}
                tick={theme.tick} stroke={theme.axisStroke}
                tickFormatter={(v: number) => v.toFixed(2)}
              />
              {/* The tolerance, in neutral ink: a red line on every graph
                  made a passing run look alarmed. */}
              {limit != null && [limit, -limit].map((y) => (
                <ReferenceLine key={y} y={y} stroke={theme.axis} strokeDasharray="6 3" strokeOpacity={0.7} />
              ))}
              <ReferenceLine y={0} stroke={theme.axis} strokeOpacity={0.5} />
              <Tooltip
                formatter={(v: number | string) => (typeof v === 'number' ? `${v.toFixed(3)} ${unit}` : v)}
                labelFormatter={(x) => `Freq: ${Number(x).toFixed(4)} MHz`}
                contentStyle={theme.tooltipStyle}
              />
              {opts.showLegend && (
                <Legend verticalAlign="top" align="right" wrapperStyle={{ fontSize: 12, paddingBottom: 4 }} />
              )}
              {powers.map((p, i) => (
                <Line
                  key={p} name={`${p} dBm`} type="linear" dataKey={`p${i}`}
                  stroke={theme.seriesColor(i)} strokeWidth={2}
                  dot={{ r: 3 }} activeDot={{ r: 5 }} connectNulls isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ChartFrame>
        </Box>
      )}
    </ModalShell>
  )
}
