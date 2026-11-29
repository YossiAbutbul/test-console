/**
 * Pure impedance / efficiency helpers for the Load Pull Smith chart.
 * No React, no DOM — unit-testable.
 */
import type { LoadPullResultRow } from '../../store/loadPullPageStore'

export const Z0 = 50
export const VCC = 3.6 // supply voltage used for the efficiency denominator

/** z = (R + jX)/Z0  →  Γ = (z - 1)/(z + 1). Chart coords: unit circle r = 1. */
export function reflection(rOhm: number, xOhm: number): { gr: number; gi: number } {
  const zr = rOhm / Z0
  const zi = xOhm / Z0
  const ar = zr - 1, ai = zi
  const br = zr + 1, bi = zi
  const den = br * br + bi * bi || 1e-12
  return { gr: (ar * br + ai * bi) / den, gi: (ai * br - ar * bi) / den }
}

/** dBm → Watts. */
export const dbmToW = (dbm: number): number => Math.pow(10, (dbm - 30) / 10)

/** Drain efficiency = P_out(W) / (Vcc · Icc). null if current/power missing. */
export function efficiency(row: LoadPullResultRow): number | null {
  if (row.power_dbm == null || row.current_a == null || row.current_a <= 0) return null
  const e = dbmToW(row.power_dbm) / (VCC * row.current_a)
  return Number.isFinite(e) ? e : null
}

/**
 * Efficiency ramp, low → high: a viridis-like run from deep violet through
 * teal to yellow.
 *
 * It was a blue → green → yellow → red rainbow. Rainbow steps are not ordered
 * by lightness, so "which point is better" had to be read off the hue -- which
 * a red/green colour-blind operator cannot do -- and its two ends were the
 * same red and green the results table uses for FAIL and PASS. This one gets
 * steadily lighter as efficiency rises, so the order survives in greyscale.
 */
export const RAMP = ['#46327e', '#365c8d', '#277f8e', '#1fa187', '#4ac16d', '#a0da39', '#fde725']

function hexLerp(a: string, b: string, t: number): string {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16))
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16))
  const c = pa.map((v, i) => Math.round(v + (pb[i] - v) * t))
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`
}

/** Map t∈[0,1] onto the RAMP. */
export function rampColor(t: number): string {
  const x = Math.max(0, Math.min(1, t)) * (RAMP.length - 1)
  const i = Math.floor(x)
  if (i >= RAMP.length - 1) return RAMP[RAMP.length - 1]
  return hexLerp(RAMP[i], RAMP[i + 1], x - i)
}

/**
 * Efficiency as bands rather than a continuous ramp, as a filled-contour
 * plot steps its colours: shared by the point chart and the working area,
 * so one efficiency is one colour on both.
 */
export const EFF_BANDS = 24

/** The band a value falls in, 0..EFF_BANDS-1. A span too small to grade
 *  puts everything in the middle band. */
export function bandOf(v: number, range: { min: number; max: number }, minSpan = 0): number {
  const span = range.max - range.min
  if (span <= minSpan) return Math.floor(EFF_BANDS / 2)
  return Math.min(EFF_BANDS - 1, Math.max(0, Math.floor(((v - range.min) / span) * EFF_BANDS)))
}
export const bandColor = (b: number): string => rampColor((b + 0.5) / EFF_BANDS)

/**
 * |Γ| for a row, from whichever measurement it carries.
 *
 * The VNA marker reports |S11| in dB and the impedance behind it, both derived
 * from the same complex Γ, so either yields the same magnitude. The dB figure
 * is preferred because it is what the instrument reports directly; R and X are
 * a conversion further away from it.
 */
export function gammaMag(row: LoadPullResultRow): number | null {
  if (row.s11_db != null && Number.isFinite(row.s11_db)) {
    return Math.pow(10, row.s11_db / 20)
  }
  if (row.r_ohm == null || row.x_ohm == null) return null
  const { gr, gi } = reflection(row.r_ohm, row.x_ohm)
  const m = Math.hypot(gr, gi)
  return Number.isFinite(m) ? m : null
}

/**
 * VSWR = (1 + |Γ|) / (1 - |Γ|).
 *
 * Computed from the row rather than stored on it, which is what lets a file
 * exported before this column existed still show one — everything the ratio
 * needs was already being recorded per point.
 *
 * |Γ| ≥ 1 is a total reflection, or in practice a stale calibration reporting
 * marginally more coming back than went out. The ratio is unbounded there, so
 * it comes back as `Infinity`; the arithmetic left alone would turn the sign
 * over and hand back a small, entirely plausible-looking number.
 */
export function vswr(row: LoadPullResultRow): number | null {
  const g = gammaMag(row)
  if (g == null) return null
  return g >= 1 ? Infinity : (1 + g) / (1 - g)
}

/** VSWR as text: `—` when unmeasured, `∞` at or past total reflection. */
export function vswrLabel(row: LoadPullResultRow): string {
  const v = vswr(row)
  if (v == null) return 'n/a'
  return Number.isFinite(v) ? v.toFixed(2) : '∞'
}

/**
 * The rows one chart shows, each carrying its index in the whole run.
 *
 * The chart filters to one frequency and power, but the results table numbers
 * every row of the run. Numbering within the filtered list made chart
 * "Step 3" a different point from table "#3"; carrying `idx` through keeps
 * `idx + 1` equal to the table's number.
 *
 * Rows that predate the sweep carry no frequency or power; they are the whole
 * run, so no filter applies to them. Attenuation is on one chart by default:
 * sweeping it is what moves the load, so every setting belongs together.
 * Frequency and power are the axes that make one chart mean one thing.
 * `hiddenAtt` takes settings off to compare a few (rows with no attenuation
 * are never hidden by it).
 */
export function chartRows(
  results: LoadPullResultRow[],
  freq: number | null,
  power: number | null,
  hiddenAtt: ReadonlySet<number> = new Set(),
): Array<{ row: LoadPullResultRow; idx: number }> {
  const out: Array<{ row: LoadPullResultRow; idx: number }> = []
  results.forEach((row, idx) => {
    if (row.freq_mhz != null && freq != null && row.freq_mhz !== freq) return
    if (row.power_dbm_setting != null && power != null && row.power_dbm_setting !== power) return
    if (row.att_db != null && hiddenAtt.has(row.att_db)) return
    out.push({ row, idx })
  })
  return out
}

/** Γ → Z = Z0 (1 + Γ) / (1 − Γ). */
export function impedance(gr: number, gi: number): { r: number; x: number } {
  const den = (1 - gr) ** 2 + gi * gi || 1e-12
  return { r: (Z0 * (1 - gr * gr - gi * gi)) / den, x: (Z0 * 2 * gi) / den }
}

/**
 * The load at the PA, from the load the VNA reads at the tuner end of a
 * lossless cable of delay τ:
 *
 *   θ = 2π f τ,  Z_PA = Z0 (Z_VNA + j Z0 tan θ) / (Z0 + j Z_VNA tan θ)
 *
 * Worked as Γ_PA = Γ_VNA · e^(−j2θ), the same thing, because tan θ runs off
 * to infinity at a quarter wave and the rotation does not. A lossless line
 * turns the load about the chart's centre and leaves |Γ| alone.
 */
export function deembed(rOhm: number, xOhm: number, freqMhz: number, tauPs: number): { r: number; x: number } {
  const { gr, gi } = reflection(rOhm, xOhm)
  const a = -2 * (2 * Math.PI * freqMhz * tauPs * 1e-6)
  const c = Math.cos(a), s = Math.sin(a)
  return impedance(gr * c - gi * s, gr * s + gi * c)
}

/**
 * A run's rows with R and X moved to the PA's plane, for the chart.
 *
 * A row with no frequency (from before the sweep) has no angle to turn by and
 * is left as measured. Everything else on the row stands: |S11| included,
 * since the rotation keeps |Γ|.
 */
export function deembedRows(rows: LoadPullResultRow[], tauPs: number): LoadPullResultRow[] {
  if (!tauPs) return rows
  return rows.map((row) => {
    if (row.r_ohm == null || row.x_ohm == null || row.freq_mhz == null) return row
    const z = deembed(row.r_ohm, row.x_ohm, row.freq_mhz, tauPs)
    return { ...row, r_ohm: z.r, x_ohm: z.x }
  })
}
