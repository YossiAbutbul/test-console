/**
 * The OBW results, written out and read back -- both directions here so
 * they cannot disagree (as modulated/csv.ts). The trace is not exported: a
 * spreadsheet of 600 levels per row reads as noise, and the chart is what
 * shows it. An imported row has its figures but no trace.
 */
import { columnReader, csvDataLines, numOrNull, readStatus, splitCsvRow, statusCell } from '../../lib/csv'
import { num } from '../../lib/format'
import type { ObwResultRow } from '../../store/obwPageStore'
import { BW_KHZ } from './limits'

export const CSV_HEADER = [
  'Freq [MHz]', 'Set [dBm]', 'BW [kHz]', 'SF',
  'OBW %', 'OBW [kHz]', 'Low edge [MHz]', 'High edge [MHz]', 'Centre offset [kHz]',
  'x [dB]', 'x dB BW [kHz]', 'x dB low [MHz]', 'x dB high [MHz]',
  'Peak [dBm]', 'Channel power [dBm]', 'Span [kHz]', 'RBW [kHz]', 'VBW [kHz]',
  'Limit', 'Verdict', 'Note', 'Status', 'DUT status',
] as const

const REQUIRED = ['Freq [MHz]', 'OBW [kHz]']

const kHz = (hz: number | null, d = 2) => (hz == null ? '' : num(hz / 1000, d))
const mhz = (hz: number | null) => (hz == null ? '' : num(hz / 1e6, 6))

export function toCsvBody(rows: ObwResultRow[]): Array<Array<string | number | boolean>> {
  return rows.map((r) => [
    num(r.freq_mhz, 4), r.set_power_dbm, BW_KHZ[r.bandwidth] ?? r.bandwidth, r.datarate,
    r.percent, kHz(r.obw_hz), mhz(r.obw_low_hz), mhz(r.obw_high_hz), kHz(r.center_offset_hz),
    r.x_db, kHz(r.xdb_hz), mhz(r.xdb_low_hz), mhz(r.xdb_high_hz),
    num(r.peak_dbm, 2), num(r.channel_power_dbm, 2), kHz(r.span_hz, 1), kHz(r.rbw_hz ?? r.rbw_set_hz, 3),
    kHz(r.vbw_hz, 3),
    r.limit_label, r.verdict ?? '', r.note, statusCell(r), r.status ?? '',
  ])
}

export function parseObwCsv(text: string): ObwResultRow[] {
  const lines = csvDataLines(text)
  if (lines.length === 0) throw new Error('The file is empty')
  const header = splitCsvRow(lines[0]).map((h) => h.trim())
  const col = columnReader(header)
  const missing = REQUIRED.filter((c) => !col.has(c))
  if (missing.length) {
    throw new Error(`Not an Occupied BW export: missing ${missing.join(', ')}. Found: ${header.join(', ')}`)
  }
  const hz = (cols: string[], name: string, scale: number) => {
    const v = numOrNull(col.get(cols, name))
    return v == null ? null : v * scale
  }
  const rows: ObwResultRow[] = []
  for (const line of lines.slice(1)) {
    const cols = splitCsvRow(line)
    const freq = numOrNull(col.get(cols, 'Freq [MHz]'))
    if (freq == null) continue
    const bwKhz = numOrNull(col.get(cols, 'BW [kHz]'))
    const recorded = (col.get(cols, 'Verdict') ?? '').trim().toLowerCase()
    rows.push({
      freq_mhz: freq,
      set_power_dbm: numOrNull(col.get(cols, 'Set [dBm]')) ?? 0,
      bandwidth: Math.max(0, BW_KHZ.indexOf(bwKhz ?? 125)),
      datarate: numOrNull(col.get(cols, 'SF')) ?? 0,
      span_hz: hz(cols, 'Span [kHz]', 1e3) ?? 0,
      rbw_set_hz: hz(cols, 'RBW [kHz]', 1e3) ?? 0,
      vbw_hz: hz(cols, 'VBW [kHz]', 1e3) ?? 0,
      percent: numOrNull(col.get(cols, 'OBW %')) ?? 99,
      x_db: numOrNull(col.get(cols, 'x [dB]')) ?? 20,
      // The limits survive as their label only; the verdict as recorded.
      obw_min_hz: null, obw_max_hz: null, xdb_min_hz: null, xdb_max_hz: null, edge_lo_mhz: null, edge_hi_mhz: null,
      limit_label: col.get(cols, 'Limit') ?? '',
      obw_hz: hz(cols, 'OBW [kHz]', 1e3),
      obw_low_hz: hz(cols, 'Low edge [MHz]', 1e6),
      obw_high_hz: hz(cols, 'High edge [MHz]', 1e6),
      center_offset_hz: hz(cols, 'Centre offset [kHz]', 1e3),
      xdb_hz: hz(cols, 'x dB BW [kHz]', 1e3),
      xdb_low_hz: hz(cols, 'x dB low [MHz]', 1e6),
      xdb_high_hz: hz(cols, 'x dB high [MHz]', 1e6),
      peak_dbm: numOrNull(col.get(cols, 'Peak [dBm]')),
      peak_hz: null,
      channel_power_dbm: numOrNull(col.get(cols, 'Channel power [dBm]')),
      noise_floor_dbm: null,
      rbw_hz: hz(cols, 'RBW [kHz]', 1e3),
      trace_dbm: null, trace_start_hz: null, trace_stop_hz: null,
      note: col.get(cols, 'Note') ?? '',
      verdict: recorded === 'pass' || recorded === 'fail' ? recorded : null,
      ...readStatus(col, cols),
    })
  }
  if (rows.length === 0) throw new Error('No data rows found')
  return rows
}
