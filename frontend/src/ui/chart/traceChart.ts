/**
 * The analyzer-trace look, shared by every plot that draws a spectrum: the
 * Spectrum Analyzer's screen and the LoRa Occupied BW trace.
 *
 * The two were written apart and drifted: one had 600-weight ticks to a tenth
 * of a dB on a 52 px axis in a `logBg` well, the other normal-weight whole
 * numbers on 44 px in `background.default` -- which in Mid and Dark is within
 * a step of the card and made the well vanish. Neither said what its Y axis
 * was in, so a screenshot or an exported PNG could not tell dBm from dB.
 * One helper, so the next trace plot starts from the same place.
 *
 * Recharts props rather than a wrapper component: each plot keeps its own
 * axes, ticks and overlays, and only the look comes from here.
 */
import { useMemo } from 'react'
import { useTheme } from '@mui/material/styles'
import { useAppPalette, useThemeMode } from '../../context/ThemeModeContext'
import { MONO, RADIUS } from '../tokens'
import { useChartTheme, type ChartTheme } from './useChart'

/** Wide enough for "-100.0" in the tick face. */
export const TRACE_Y_AXIS_W = 52

/**
 * An analyzer's screen: 10 frequency divisions across the span, 8 level
 * divisions of 10 dB down from a reference level at the top.
 */
const X_DIVS = 10
const Y_DIVS = 8
const DB_PER_DIV = 10
/** Its shape, wider than an analyzer's 10:8, so it does not take the page's
 *  height. Fixed, so the box keeps its size whatever it shows. */
export const TRACE_ASPECT = '2 / 1'

/** The level axis for a trace peaking at `peak`. The reference level is the
 *  first whole 10 dB step at least 5 dB above it, as an analyzer is ranged. */
export function traceLevels(peak: number): { domain: [number, number]; ticks: number[] } {
  const ref = Math.ceil((peak + 5) / DB_PER_DIV) * DB_PER_DIV
  return {
    domain: [ref - Y_DIVS * DB_PER_DIV, ref],
    ticks: Array.from({ length: Y_DIVS + 1 }, (_, i) => ref - i * DB_PER_DIV),
  }
}

/** The frequency axis' ticks, one per division. */
export const traceFreqTicks = (x0: number, x1: number): number[] =>
  Array.from({ length: X_DIVS + 1 }, (_, i) => x0 + (i * (x1 - x0)) / X_DIVS)

/** Y ticks to a tenth: an analyzer's scale is set in tenths of a dB. */
export const traceYTick = (v: number): string => v.toFixed(1)

export interface TraceChart {
  chart: ChartTheme
  /** The well's fill -- also what an exported PNG of it should sit on. */
  wellBg: string
  /** The recessed box the plot sits in. */
  wellSx: {
    border: number; borderColor: string; borderRadius: string; bgcolor: string
  }
  /** Spread into `<XAxis>` and `<YAxis>`. */
  axis: {
    tick: { fontSize: number; fill: string; fontFamily: string; fontWeight: number }
    axisLine: false
    tickLine: false
    stroke: string
  }
  /** Spread into `<YAxis>`, after `axis`: width, tick format and the unit. */
  yAxis: (unit: string) => {
    width: number
    tickFormatter: (v: number) => string
    label: { value: string; position: 'top'; offset: number; fontSize: number; fill: string }
  }
}

export function useTraceChart(): TraceChart {
  const chart = useChartTheme()
  const theme = useTheme()
  const pal = useAppPalette()
  const { mode } = useThemeMode()
  return useMemo(() => {
    // A recessed well, like the log drawer, rather than a lighter patch than
    // the panel around it. In Light the log's fill is the card's own, so the
    // well vanished; the page ground recesses it there.
    const wellBg = mode === 'light' ? theme.palette.background.default : pal.logBg
    return {
      chart,
      wellBg,
      wellSx: { border: 1, borderColor: 'divider', borderRadius: RADIUS.control, bgcolor: wellBg },
      axis: {
        tick: { ...chart.tick, fontFamily: MONO, fontWeight: 600 },
        axisLine: false,
        tickLine: false,
        stroke: chart.axisStroke,
      },
      yAxis: (unit: string) => ({
        width: TRACE_Y_AXIS_W,
        tickFormatter: traceYTick,
        // Above the tick column rather than turned on its side down it: the
        // axis keeps its width, and the unit reads the way the ticks do.
        label: { value: unit, position: 'top' as const, offset: 10, ...chart.labelStyle },
      }),
    }
  }, [chart, theme, pal, mode])
}
