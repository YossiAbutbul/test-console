/**
 * The Frequency Accuracy results, written out and read back.
 *
 * Both directions live here so they cannot disagree, as for the CW pages
 * (`bleCw/csv.ts`, `lteCw/csv.ts`). The table Add to report writes is the
 * export's own, without the stage columns: those are for reading a file back.
 */
import { columnReader, csvDataLines, numOrNull, splitCsvRow } from '../../lib/csv'
import type { AutoResult } from './AutomationPanel'
import { PA_MODE_LABEL, mhzToHz } from './stages'

const TAIL = ['Tolerance [± ppm]', 'Measured [MHz]', 'Error [Hz]', 'Error [ppm]', 'Level [dBm]', 'Verdict', 'Note']

/** The report's table, and the start of the export's. */
export function reportHeader(lte: boolean): string[] {
  return lte
    ? ['EARFCN', 'Frequency [MHz]', 'Power [dBm]', ...TAIL]
    : ['Frequency [MHz]', 'Power [dBm]', 'PA mode', ...TAIL]
}

export function reportRow(r: AutoResult, verdict: string | null, lte: boolean): Array<string | number> {
  return [
    ...(lte ? [r.earfcn ?? '', r.freqMhz, r.power] : [r.freqMhz, r.power, PA_MODE_LABEL[r.paMode] ?? r.paMode]),
    r.limitPpm ?? '',
    r.measuredHz != null ? mhzToHz(r.measuredHz) : '',
    r.errorHz != null ? Math.round(r.errorHz) : '',
    r.errorPpm != null ? r.errorPpm.toFixed(4) : '',
    r.levelDbm != null ? r.levelDbm.toFixed(2) : '',
    verdict ?? '', r.note,
  ]
}

/**
 * Each stage's peak and the tolerance it was judged by. Without them an
 * imported row would be judged on its final error alone, and a point that
 * failed a stage gate would come back as PASS.
 */
const STAGES = 'Stages [ppm]'
const STAGE_TOLS = 'Stage tolerances [± ppm]'
const LIST_SEP = '; '

export function csvHeader(lte: boolean): string[] {
  return [...reportHeader(lte), STAGES, STAGE_TOLS]
}

export function csvRow(r: AutoResult, verdict: string | null, lte: boolean): Array<string | number> {
  return [
    ...reportRow(r, verdict, lte),
    (r.stagePpm ?? []).map((p) => p.toFixed(4)).join(LIST_SEP),
    (r.stageLimits ?? []).map((l) => (l == null ? '' : String(l))).join(LIST_SEP),
  ]
}

const PA_MODE_OF: Record<string, number> = Object.fromEntries(
  Object.entries(PA_MODE_LABEL).map(([k, v]) => [v.toLowerCase(), Number(k)]),
)

function list(cell: string | undefined): string[] {
  const t = (cell ?? '').trim()
  return t === '' ? [] : t.split(';').map((x) => x.trim())
}

/**
 * Read back a results CSV this page exported.
 *
 * Tolerant about column order and extra columns, strict about the few it
 * cannot do without, and about which radio wrote it: a LoRa file has a PA
 * mode and no EARFCN, an LTE file the other way round. Throws with something
 * an operator can act on rather than returning a half-filled table.
 */
export function parseFreqCsv(text: string, lte: boolean): AutoResult[] {
  const lines = csvDataLines(text)
  if (lines.length === 0) throw new Error('The file is empty')
  const header = splitCsvRow(lines[0]).map((h) => h.trim())
  const col = columnReader(header)
  const required = ['Frequency [MHz]', 'Power [dBm]', 'Error [ppm]', ...(lte ? ['EARFCN'] : ['PA mode'])]
  const missing = required.filter((c) => !col.has(c))
  if (missing.length) {
    throw new Error(
      `Not ${lte ? 'an LTE' : 'a LoRa'} frequency accuracy export: missing ${missing.join(', ')}. `
      + `Found: ${header.join(', ')}`,
    )
  }

  const rows: AutoResult[] = []
  for (const line of lines.slice(1)) {
    const cols = splitCsvRow(line)
    const freqMhz = numOrNull(col.get(cols, 'Frequency [MHz]'))
    const power = numOrNull(col.get(cols, 'Power [dBm]'))
    // A row with no frequency is not a point -- a stray line, a totals row.
    if (freqMhz == null || power == null) continue
    const measuredMhz = numOrNull(col.get(cols, 'Measured [MHz]'))
    const stagePpm = list(col.get(cols, STAGES)).map(Number).filter(Number.isFinite)
    const stageLimits = list(col.get(cols, STAGE_TOLS)).map((t) => numOrNull(t))
    const paText = (col.get(cols, 'PA mode') ?? '').trim()
    rows.push({
      freqMhz,
      earfcn: lte ? numOrNull(col.get(cols, 'EARFCN')) : null,
      power,
      paMode: lte ? 0 : (PA_MODE_OF[paText.toLowerCase()] ?? numOrNull(paText) ?? 2),
      limitPpm: numOrNull(col.get(cols, 'Tolerance [± ppm]')),
      stagePpm,
      // Padded to the stages read, so a blank tolerance stays "no verdict".
      stageLimits: stagePpm.map((_, i) => stageLimits[i] ?? null),
      measuredHz: measuredMhz == null ? null : Math.round(measuredMhz * 1e6),
      errorHz: numOrNull(col.get(cols, 'Error [Hz]')),
      errorPpm: numOrNull(col.get(cols, 'Error [ppm]')),
      levelDbm: numOrNull(col.get(cols, 'Level [dBm]')),
      note: (col.get(cols, 'Note') ?? '').trim(),
    })
  }
  if (rows.length === 0) throw new Error('No points in the file')
  return rows
}
