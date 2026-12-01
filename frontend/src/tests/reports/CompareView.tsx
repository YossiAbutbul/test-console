/**
 * The comparison's parts, shared by the Compare page and the Reports page's
 * Compare runs dialog: its state, the controls, the run chips, the graph,
 * the point table and the overview. Each place lays them out its own way;
 * what they show and how it is worked out is one copy (compareRuns.ts).
 */
import type { ReactNode } from 'react'
import {
  Box, ButtonBase, MenuItem, Select, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography,
} from '@mui/material'
import { alpha } from '@mui/material/styles'
import { CartesianGrid, Line, LineChart, ReferenceLine, Tooltip, XAxis, YAxis } from 'recharts'
import { ChartFrame, NUM_CELL_SX, TEXT, type ChartHandle } from '../../ui'
import type { OverviewLine } from './compareRuns'
import { fmt, type CompareState } from './useCompare'

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography sx={{ ...TEXT.hint, color: 'text.secondary', mb: 0.5 }}>{label}</Typography>
      {children}
    </Box>
  )
}

const selectSx = { minWidth: 0, width: '100%', fontSize: 13 }

/** Test, value compared, reference, and which settings' points. */
export function CompareControls({ c }: { c: CompareState }) {
  const { ref, shown, labels, cmp, setting } = c
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 1.5, flexShrink: 0 }}>
      <Field label="Test">
        <Select size="small" sx={selectSx} value={String(c.testIdx)} onChange={(e) => c.setTestIdx(Number(e.target.value))}>
          {c.tests.map((t, i) => (
            <MenuItem key={`${t.test}-${i}`} value={String(i)}>{t.title} ({t.runs.length} runs)</MenuItem>
          ))}
        </Select>
      </Field>
      <Field label="Compare">
        <Select size="small" sx={selectSx} value={String(c.y)} onChange={(e) => c.set({ y: Number(e.target.value) })}>
          {c.numeric.filter((i) => i !== c.x).map((i) => <MenuItem key={i} value={String(i)}>{c.columns[i]}</MenuItem>)}
        </Select>
      </Field>
      <Field label="Against">
        <Select
          size="small" sx={selectSx}
          value={typeof ref === 'number' ? `run:${shown[ref].i}` : ref}
          onChange={(e) => {
            const v = e.target.value
            c.set({ ref: v.startsWith('run:') ? Number(v.slice(4)) : (v as 'mean' | 'median') })
          }}
        >
          <MenuItem value="mean">Average of the runs</MenuItem>
          <MenuItem value="median">Median of the runs</MenuItem>
          {shown.map((s) => <MenuItem key={s.r.id} value={`run:${s.i}`}>{labels[s.i]}</MenuItem>)}
        </Select>
      </Field>
      <Field label="Points at">
        <Select
          size="small" sx={selectSx} value={setting?.key ?? ''} disabled={cmp.settings.length < 2}
          onChange={(e) => c.set({ setting: e.target.value })}
          renderValue={(v) => cmp.settings.find((s) => s.key === v)?.label || 'Every point'}
          displayEmpty
        >
          {cmp.settings.map((s) => <MenuItem key={s.key} value={s.key}>{s.label || 'Every point'}</MenuItem>)}
        </Select>
      </Field>
    </Box>
  )
}

/** The runs: each its colour, on or off. The reference unit is marked, as
 *  the rest are read against it. */
export function CompareRunChips({ c, chart }: { c: CompareState; chart: ChartHandle }) {
  const { theme } = chart
  return (
    <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75, flexShrink: 0 }}>
      {c.runs.map((r, i) => {
        const on = !c.off.has(r.id)
        const isRef = typeof c.ref === 'number' && c.shown[c.ref]?.i === i
        return (
          <ButtonBase
            key={r.id}
            onClick={() => c.toggle(r.id)}
            aria-pressed={on}
            title={`${r.title} · added ${new Date(r.added_at).toLocaleString()}`}
            sx={(t) => ({
              display: 'inline-flex', alignItems: 'center', gap: 0.75, px: 1.25, height: 28, borderRadius: '14px',
              fontSize: 12.5, fontWeight: 500, border: `1px solid ${on ? alpha(theme.seriesColor(i), 0.5) : t.palette.divider}`,
              color: on ? 'text.primary' : 'text.disabled',
              bgcolor: on ? alpha(theme.seriesColor(i), t.palette.mode === 'light' ? 0.08 : 0.16) : 'transparent',
              transition: 'background-color .15s, border-color .15s, color .15s',
              '&.Mui-focusVisible': { outline: `2px solid ${t.palette.primary.main}`, outlineOffset: 2 },
            })}
          >
            <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: on ? theme.seriesColor(i) : 'action.disabled' }} />
            {c.labels[i]}
            {isRef && <Box component="span" sx={{ ...TEXT.micro, color: 'text.secondary' }}>reference</Box>}
          </ButtonBase>
        )
      })}
    </Stack>
  )
}

/** The graph: each run's values, or its difference from the reference. */
export function CompareChart({ c, chart, height }: { c: CompareState; chart: ChartHandle; height?: number }) {
  const { opts, theme } = chart
  const delta = c.mode === 'delta'
  const data = c.points.map((p) => {
    const row: Record<string, number | null> = { x: p.x, ref: delta ? 0 : p.ref }
    c.shown.forEach((s, k) => { row[`r${s.i}`] = delta ? p.deltas[k] : p.values[k] })
    return row
  })
  return (
    <ChartFrame chart={chart} height={height}>
      <LineChart data={data} margin={{ top: 8, right: 24, bottom: 28, left: 12 }}>
        {opts.showGrid && <CartesianGrid strokeDasharray="3 3" stroke={theme.grid} />}
        <XAxis
          dataKey="x" type="number" domain={['dataMin', 'dataMax']}
          // At the measured values, as the pages' graphs: Recharts' own ticks
          // fell between them (909.3 for 906 and 910).
          ticks={[...new Set(c.points.map((p) => p.x))]} interval="preserveStartEnd"
          label={{ value: c.xName, position: 'bottom', offset: 4, ...theme.labelStyle }}
          tick={theme.tick} stroke={theme.axisStroke}
        />
        <YAxis
          domain={chart.yDomain()} allowDataOverflow
          label={{
            value: delta ? `Δ vs ${c.refName}${c.unit ? ` [${c.unit}]` : ''}` : c.yName,
            angle: -90, position: 'insideLeft', offset: 4, ...theme.labelStyle,
          }}
          tick={theme.tick} stroke={theme.axisStroke} tickFormatter={(v: number) => fmt(v)}
        />
        <Tooltip
          formatter={(v: number | string) => (typeof v === 'number' ? fmt(v, delta) : v)}
          labelFormatter={(v) => `${c.xName.split(' ')[0]}: ${v}`}
          contentStyle={theme.tooltipStyle}
        />
        {delta && <ReferenceLine y={0} stroke={theme.axisStroke} />}
        {!delta && typeof c.ref !== 'number' && (
          <Line name={c.refName} dataKey="ref" stroke={theme.axisStroke} strokeDasharray="5 4"
            strokeWidth={1.5} dot={false} connectNulls isAnimationActive={false} />
        )}
        {c.shown.map((s) => (
          <Line key={s.r.id} name={c.labels[s.i]} dataKey={`r${s.i}`} type="linear"
            stroke={theme.seriesColor(s.i)} strokeWidth={2} dot={{ r: 3 }} activeDot={{ r: 5 }}
            connectNulls isAnimationActive={false} />
        ))}
      </LineChart>
    </ChartFrame>
  )
}

const tableSx = { '& td, & th': { fontSize: 12.5, whiteSpace: 'nowrap' } }
const boxSx = { flexGrow: 1, minHeight: 0, overflow: 'auto', border: 1, borderColor: 'divider', borderRadius: '10px' }

/** Each point one row, each run one column with its difference beside it,
 *  then the reference and the spread; each run's worst difference last. */
export function ComparePointTable({ c, chart }: { c: CompareState; chart: ChartHandle }) {
  const { theme } = chart
  const refIdx = typeof c.ref === 'number' ? c.ref : -1
  return (
    <Box sx={boxSx}>
      <Table size="small" stickyHeader sx={tableSx}>
        <TableHead>
          <TableRow>
            <TableCell>{c.xName}</TableCell>
            {c.shown.map((s) => (
              <TableCell key={s.r.id}>
                <Box component="span" sx={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', bgcolor: theme.seriesColor(s.i), mr: 0.75 }} />
                {c.labels[s.i]}
              </TableCell>
            ))}
            <TableCell>{c.refName}</TableCell>
            <TableCell>Spread</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {c.points.map((p) => {
            // The run furthest from the reference at this point.
            const far = p.deltas.reduce<number | null>(
              (w, d, k) => (d != null && (w == null || Math.abs(d) > Math.abs(p.deltas[w] ?? 0)) ? k : w), null,
            )
            return (
              <TableRow key={`${p.setting}|${p.x}`} hover>
                <TableCell sx={NUM_CELL_SX}>{p.x}</TableCell>
                {p.values.map((v, k) => (
                  <TableCell key={k} sx={NUM_CELL_SX}>
                    {v == null ? <Box component="span" sx={{ color: 'text.disabled' }}>no reading</Box> : (
                      <>
                        {fmt(v)}
                        {refIdx !== k && p.deltas[k] != null && (
                          <Box component="span" sx={{
                            ml: 0.75, color: far === k && Math.abs(p.deltas[k]!) > 0 ? 'warning.main' : 'text.secondary',
                            fontWeight: far === k ? 600 : 400,
                          }}>
                            {fmt(p.deltas[k], true)}
                          </Box>
                        )}
                      </>
                    )}
                  </TableCell>
                ))}
                <TableCell sx={{ ...NUM_CELL_SX, color: 'text.secondary' }}>{fmt(p.ref)}</TableCell>
                <TableCell sx={NUM_CELL_SX}>{fmt(p.spread)}</TableCell>
              </TableRow>
            )
          })}
          {/* Each run in one figure: its worst distance from the reference,
              which is how a batch is judged at a glance. */}
          <TableRow sx={(t) => ({ '& td': { fontWeight: 600, borderTop: `1px solid ${t.palette.divider}`, position: 'sticky', bottom: 0, bgcolor: 'background.paper' } })}>
            <TableCell>Worst Δ</TableCell>
            {c.stats.map((s, k) => (
              <TableCell key={k} sx={NUM_CELL_SX}>{refIdx === k ? '' : fmt(s.worst, true)}</TableCell>
            ))}
            <TableCell />
            <TableCell sx={NUM_CELL_SX}>
              {fmt(c.points.reduce<number | null>((m, p) => (p.spread != null && (m == null || p.spread > m) ? p.spread : m), null))}
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </Box>
  )
}

/**
 * Every test type in the report, a few lines each: each unit's average, min
 * and max over all its points, and the same over all units, in bold. The
 * line of the test compared below is marked, and a click on a test's lines
 * compares that test.
 */
export function OverviewTable({ lines, selected, onSelect }: {
  lines: OverviewLine[]
  /** The test compared below, by its group. */
  selected?: number | null
  onSelect?: (group: number) => void
}) {
  return (
    <Box sx={boxSx}>
      <Table size="small" stickyHeader sx={tableSx}>
        <TableHead>
          <TableRow>
            <TableCell>Test</TableCell>
            <TableCell>Value</TableCell>
            <TableCell>Unit</TableCell>
            <TableCell>Points</TableCell>
            <TableCell>Average</TableCell>
            <TableCell>Min</TableCell>
            <TableCell>Max</TableCell>
            <TableCell>Spread</TableCell>
            <TableCell>Worst Δ vs average</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {lines.map((l, i) => {
            const first = i === 0 || lines[i - 1].group !== l.group
            const all = l.unit == null
            return (
              <TableRow
                key={`${l.group}-${l.unit ?? '*'}`}
                hover={!!onSelect}
                onClick={onSelect ? () => onSelect(l.group) : undefined}
                selected={selected === l.group && first}
                sx={(t) => ({
                  cursor: onSelect ? 'pointer' : 'default',
                  ...(all ? { '& td': { fontWeight: 600, borderBottom: `1px solid ${t.palette.divider}` } } : {}),
                  ...(selected === l.group ? { bgcolor: alpha(t.palette.primary.main, t.palette.mode === 'light' ? 0.04 : 0.1) } : {}),
                })}
              >
                <TableCell sx={{ fontWeight: 600 }}>{first ? l.title : ''}</TableCell>
                <TableCell sx={{ color: 'text.secondary' }}>{first ? l.value : ''}</TableCell>
                <TableCell>{all ? 'All units' : l.unit}</TableCell>
                <TableCell sx={NUM_CELL_SX}>{l.points}</TableCell>
                <TableCell sx={NUM_CELL_SX}>{fmt(l.mean)}</TableCell>
                <TableCell sx={NUM_CELL_SX}>{fmt(l.min)}</TableCell>
                <TableCell sx={NUM_CELL_SX}>{fmt(l.max)}</TableCell>
                <TableCell sx={NUM_CELL_SX}>{fmt(l.spread)}</TableCell>
                <TableCell sx={NUM_CELL_SX}>{fmt(l.worst, true)}</TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </Box>
  )
}
