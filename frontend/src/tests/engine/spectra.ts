import type { ReportSpectrum } from '../../api/reports'
import type { RowSpectrum } from '../../types/models'

/** What a row says of its point, for the spectrum it was measured from. */
export interface SpectrumPoint {
  freqMhz: number
  /** What was set ("14 dBm · PA Auto"), never what was measured: only points
   *  worded the same are averaged together. */
  signal: string
  /** The reading; null leaves the spectrum out, as it is not of the unit. */
  measured: number | null | undefined
  verdict?: string | null
}

/**
 * The rows' spectra as a report keeps them, to be averaged over its units
 * (backend/reports/spectra.py). Only the spectrum analyzer leaves one on a
 * row (backend/sequence/steps.py `_keep_trace`): rows read by the power
 * sensor, and imported ones, add nothing. Occupied bandwidth has its own
 * (loraObw/spectra.ts), its rows being made of the trace itself.
 */
export function rowSpectra<R extends { spectrum?: RowSpectrum | null }>(
  rows: R[], point: (r: R) => SpectrumPoint,
): ReportSpectrum[] {
  return rows.flatMap((r) => {
    const s = r.spectrum
    if (!s || s.dbm.length < 2) return []
    const p = point(r)
    if (p.measured == null) return []
    return [{
      point: `${p.freqMhz} MHz · ${p.signal}`, freq_mhz: p.freqMhz,
      ...s, obw_hz: null, verdict: p.verdict ?? null,
    }]
  })
}
