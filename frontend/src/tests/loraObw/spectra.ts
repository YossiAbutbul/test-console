import type { ReportSpectrum } from '../../api/reports'
import type { ObwMeasured } from '../../store/obwPageStore'

/**
 * The OBW rows' traces as a report keeps them, to be averaged over its units
 * (backend/reports/spectra.py). `signal` and `capture` are what decides which
 * traces are averaged together, so both hold only what was set, never what
 * was measured. A row that failed to measure is left out: its trace, if it
 * has one, is not a reading of the unit.
 */
export function obwSpectra<R extends ObwMeasured>(
  rows: R[], signal: (r: R) => string, capture: string,
): ReportSpectrum[] {
  return rows.flatMap((r) => {
    if (r.error || !r.ok || !r.trace_dbm || r.trace_dbm.length < 2) return []
    if (r.trace_start_hz == null || r.trace_stop_hz == null) return []
    // The row's peak has path loss added and its trace does not
    // (backend/sequence/steps.py _analysed): the difference is the loss.
    const raw = r.trace_dbm.reduce((m, v) => Math.max(m, v), -Infinity)
    const loss = r.peak_dbm == null ? 0 : Math.round((r.peak_dbm - raw) * 100) / 100
    return [{
      point: `${r.freq_mhz} MHz · ${signal(r)}`,
      freq_mhz: r.freq_mhz,
      capture: `${capture}, span ${r.span_hz / 1000} kHz, RBW ${r.rbw_set_hz / 1000} kHz, VBW ${r.vbw_hz / 1000} kHz`,
      start_hz: r.trace_start_hz, stop_hz: r.trace_stop_hz, dbm: r.trace_dbm,
      // A hundredth is rounding, not a cable.
      loss_db: Math.abs(loss) < 0.02 ? 0 : loss,
      percent: r.percent, obw_hz: r.obw_hz, power_dbm: r.channel_power_dbm ?? null, verdict: r.verdict,
    }]
  })
}
