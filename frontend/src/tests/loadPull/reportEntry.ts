/**
 * A Load Pull run as a product report entry (components/reports/AddToReport).
 *
 * The columns are the workbook's "All" sheet, the Load Pull export, so the
 * report and the file of the same run read alike, as the sweep pages' do
 * with their CSVs. Load Pull judges nothing, so there is no Verdict column
 * and the report's summary shows the run as measured, not passed ("-").
 */
import type { ReportCell, ReportEntryDraft } from '../../api/reports'
import type { LoadPullResultRow } from '../../store/loadPullPageStore'
import { rowSpectra } from '../engine/spectra'
import { vswr } from './smith'

/** backend/loadpull/export.py HEADERS -- keep the two in step. */
export const LOAD_PULL_REPORT_COLUMNS = [
  '#', 'Pos [mm]', 'Pos [pulses]', 'Freq [MHz]', 'Set [dBm]', 'Att [dB]',
  'Measured [dBm]', 'Raw [dBm]', 'CC [mA]', 'R [Ω]', 'X [Ω]', 'S11 [dB]',
  'VSWR', 'Status',
] as const

export interface LoadPullReportSettings {
  isLte: boolean
  freqSpec: string
  /** What the frequency spec is in: MHz, or EARFCN on an LTE page. */
  freqUnit: string
  powerSpec: string
  /** The attenuator spec when the run sweeps it, else null. */
  attSpec: string | null
  /** LoRa only. */
  paMode?: number
  powerSource: 'sensor' | 'spectrum'
  settleMs: number
}

export function loadPullReportEntry(rows: LoadPullResultRow[], s: LoadPullReportSettings): ReportEntryDraft {
  const settings: Array<[string, string]> = [
    ['Frequency', `${s.freqSpec || '?'} ${s.freqUnit}`],
    ['Power', `${s.powerSpec || '?'} dBm`],
  ]
  if (s.attSpec != null) settings.push(['Attenuation', `${s.attSpec} dB`])
  if (!s.isLte && s.paMode != null) settings.push(['PA mode', String(s.paMode)])
  settings.push(['Power source', s.powerSource === 'spectrum' ? 'Spectrum analyzer' : 'Power sensor'])
  settings.push(['Settle', `${s.settleMs} ms`])
  return {
    test: s.isLte ? 'lte-load-pull' : 'lora-load-pull',
    title: s.isLte ? 'LTE Load Pull' : 'LoRa Load Pull',
    settings,
    columns: [...LOAD_PULL_REPORT_COLUMNS],
    rows: rows.map((r, i): ReportCell[] => {
      const v = vswr(r)
      return [
        i + 1, r.pos_mm, r.pos_pulses, r.freq_mhz ?? null, r.power_dbm_setting ?? null, r.att_db ?? null,
        r.power_dbm, r.power_dbm_raw ?? null, r.current_a == null ? null : r.current_a * 1000,
        r.r_ohm, r.x_ohm, r.s11_db,
        // Empty at or past total reflection, as the workbook leaves it: the
        // ratio is unbounded there, and JSON has no Infinity.
        v != null && Number.isFinite(v) ? v : null,
        r.error ?? 'ok',
      ]
    }),
    spectra: rowSpectra(rows, (r) => ({
      freqMhz: r.freq_mhz ?? 0, measured: r.power_dbm,
      signal: [
        `${r.power_dbm_setting ?? '?'} dBm`,
        ...(!s.isLte && s.paMode != null ? [`PA mode ${s.paMode}`] : []),
        `${r.pos_mm} mm`,
        ...(r.att_db != null ? [`att ${r.att_db} dB`] : []),
      ].join(' · '),
    })),
  }
}
