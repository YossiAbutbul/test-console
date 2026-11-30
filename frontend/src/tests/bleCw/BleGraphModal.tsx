/**
 * BLE CW results as a graph: measured power or current, against frequency
 * or the tone's power param, one line per value of the other.
 *
 * Its own, not the LoRa and LTE CW pages' graph (tests/power/
 * ResultsGraphModal): that one's axis and legend are written in dBm of set
 * power, and BLE sets a firmware param, 6 to 31, never dBm. Drawn on that
 * graph a param would have read as a power. Same chart kit, same frame and
 * PNG export, so the two look alike.
 */
import { useMemo, useState } from 'react'
import { Box, Typography } from '@mui/material'
import {
  CartesianGrid, Legend, Line, LineChart, Tooltip, XAxis, YAxis,
} from 'recharts'
import { useConnection } from '../../context/ConnectionContext'
import { macSlug } from '../../lib/download'
import {
  ChartFrame, ChartToolbar, ModalShell, SegmentedChoice, TEXT, fileTimestamp, useChart,
} from '../../ui'
import type { BleAutomationResultRow } from '../../store/bleCwPageStore'

type Metric = 'power' | 'current'

interface Props {
  open: boolean
  onClose: () => void
  results: BleAutomationResultRow[]
  /** What else tells points apart (the Voltage Sweep's supply voltage):
   *  each value is its own line, crossed with the usual grouping. */
  seriesOf?: (r: BleAutomationResultRow) => string
}

export function BleGraphModal({ open, onClose, results, seriesOf }: Props) {
  const chart = useChart()
  const { opts, theme } = chart
  const { status: ble } = useConnection()
  const [metric, setMetric] = useState<Metric>('power')

  // X is whichever the sweep varied more, as on the CW pages' graph; ties
  // put frequency on X, which is what a channel sweep asks about.
  const byFreq = useMemo(() => {
    const f = new Set(results.map((r) => r.freq_mhz)).size
    const p = new Set(results.map((r) => r.power_param)).size
    return f >= p
  }, [results])

  const { data, groups } = useMemo(() => {
    const xOf = (r: BleAutomationResultRow) => (byFreq ? r.freq_mhz : r.power_param)
    const gOf = (r: BleAutomationResultRow) => (byFreq ? r.power_param : r.freq_mhz)
    const yOf = (r: BleAutomationResultRow) => (metric === 'power'
      ? r.measured_dbm
      : r.current_a == null ? null : r.current_a * 1000)
    const groupName = (g: number) => (byFreq ? `param ${g}` : `${g} MHz`)
    const cOf = (r: BleAutomationResultRow) => seriesOf?.(r) ?? ''
    // Series order is first appearance, the order the run measured them in.
    const configs: string[] = []
    for (const r of results) if (!configs.includes(cOf(r))) configs.push(cOf(r))
    const values = [...new Set(results.map(gOf))]
    const idOf = (g: number, c: string) => `${g}|${c}`
    const seen = new Map<string, { g: number; c: string }>()
    for (const r of results) seen.set(idOf(gOf(r), cOf(r)), { g: gOf(r), c: cOf(r) })
    const groups = [...seen.values()]
      .sort((a, b) => a.g - b.g || configs.indexOf(a.c) - configs.indexOf(b.c))
      .map((grp) => ({
        ...grp,
        // Name only what varies: one tone power over three voltages reads
        // "3.24 V", not "param 31 · 3.24 V".
        name: [values.length > 1 || configs.length === 1 ? groupName(grp.g) : null, configs.length > 1 ? grp.c : null]
          .filter(Boolean).join(' · '),
      }))
    const index = new Map(groups.map((grp, i) => [idOf(grp.g, grp.c), i]))
    const rows = new Map<number, Record<string, number | null>>()
    for (const r of results) {
      const x = xOf(r)
      const row = rows.get(x) ?? { x }
      // A repeated point is a re-measurement; the latest reading stands, as
      // it does in the table.
      row[`g${index.get(idOf(gOf(r), cOf(r)))}`] = yOf(r)
      rows.set(x, row)
    }
    return { data: [...rows.values()].sort((a, b) => (a.x as number) - (b.x as number)), groups }
  }, [results, byFreq, metric, seriesOf])

  const xLabel = byFreq ? 'Freq [MHz]' : 'Power [param]'
  const yLabel = metric === 'power' ? 'Measured [dBm]' : 'Current [mA]'
  const yFmt = (v: number) => (metric === 'power' ? v.toFixed(2) : v.toFixed(1))

  const downloadPng = () => {
    const base = macSlug(ble?.address) || 'ble-cw-graph'
    const legend = opts.showLegend
      ? groups.map((g, i) => ({ label: g.name, color: theme.seriesColor(i) }))
      : []
    return chart.exportPng(`${base}-${metric}-${fileTimestamp()}.png`, legend)
  }

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      maxWidth="lg"
      title="Results graph"
      subtitle={`${results.length} point${results.length === 1 ? '' : 's'}`}
      headerActions={(
        <>
          <SegmentedChoice
            value={metric}
            options={[{ value: 'power', label: 'Measured' }, { value: 'current', label: 'Current' }]}
            onChange={setMetric}
          />
          <ChartToolbar chart={chart} onDownload={downloadPng} disabled={results.length === 0} />
        </>
      )}
      paperSx={{ height: 620, maxHeight: '90vh' }}
      contentSx={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}
    >
      {results.length === 0 ? (
        <Typography sx={{ ...TEXT.label, color: 'text.secondary', m: 'auto' }}>
          No data yet. Run automation first.
        </Typography>
      ) : (
        <Box sx={{ display: 'flex', flexDirection: 'column', flexGrow: 1, minHeight: 0, mt: 1 }}>
          <ChartFrame chart={chart}>
            <LineChart data={data} margin={{ top: 8, right: 24, bottom: 36, left: 12 }}>
              {opts.showGrid && <CartesianGrid strokeDasharray="3 3" stroke={theme.grid} />}
              <XAxis
                dataKey="x" type="number" domain={['dataMin', 'dataMax']}
                ticks={data.map((d) => d.x as number)} interval={0}
                tickFormatter={(v: number) => (byFreq ? v.toFixed(0) : String(v))}
                label={{ value: xLabel, position: 'bottom', offset: 4, ...theme.labelStyle }}
                tick={theme.tick} stroke={theme.axisStroke}
              />
              <YAxis
                domain={chart.yDomain()}
                // Without this Recharts widens a typed range to fit the
                // data, so Y min/max could only ever zoom out.
                allowDataOverflow
                label={{ value: yLabel, angle: -90, position: 'insideLeft', offset: 4, ...theme.labelStyle }}
                tick={theme.tick} stroke={theme.axisStroke}
                tickFormatter={yFmt}
              />
              <Tooltip
                formatter={(v: number | string) => (typeof v === 'number' ? yFmt(v) : v)}
                labelFormatter={(x) => `${xLabel.split(' ')[0]}: ${x}`}
                contentStyle={theme.tooltipStyle}
              />
              {opts.showLegend && (
                <Legend verticalAlign="top" align="right" wrapperStyle={{ fontSize: 12, paddingBottom: 4 }} />
              )}
              {groups.map((g, i) => (
                <Line
                  key={`g${i}`} name={g.name} type="linear" dataKey={`g${i}`}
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
