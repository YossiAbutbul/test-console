/**
 * Runs read from a file for the Compare page, in the comparison's shape.
 *
 * Workbooks are read on the backend, where openpyxl is (POST
 * /reports/compare/import); a test page's CSV export here, as the Load Pull
 * page reads its old CSVs (loadPull/importCsv.ts).
 */
import type { ImportedRun, ReportCell, ReportEntry } from '../../api/reports'
import type { ComparisonRun } from '../../store/comparisonStore'

/** One CSV line's fields: commas, with "quoted, fields" and "" inside them. */
function fields(line: string): string[] {
  const out: string[] = []
  let cur = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++ } else if (ch === '"') quoted = false
      else cur += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') { out.push(cur); cur = '' } else cur += ch
  }
  out.push(cur)
  return out.map((f) => f.trim())
}

const cell = (f: string): ReportCell => {
  if (f === '') return null
  const n = Number(f)
  return Number.isFinite(n) ? n : f
}

/**
 * A results CSV as one run: its header is the first line of two or more
 * fields that are all text (a preamble above it, as some exports write, is
 * passed over), and every line after it with anything in it is a row.
 */
export function parseCsvRun(text: string, filename: string): ImportedRun {
  const lines = (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text).split(/\r?\n/)
  const at = lines.findIndex((l) => {
    const f = fields(l).filter((x) => x !== '')
    return f.length >= 2 && f.every((x) => !Number.isFinite(Number(x)))
  })
  if (at < 0) throw new Error('no header line found in this file')
  const header = fields(lines[at])
  const rows = lines.slice(at + 1)
    .filter((l) => l.trim() !== '')
    .map((l) => {
      const f = fields(l)
      return header.map((_, i) => cell(f[i] ?? ''))
    })
  if (rows.length === 0) throw new Error('this file has a header but no rows')
  const stem = filename.replace(/\.[^.]+$/, '')
  return { test: `file:${header.join('|')}`, title: stem, columns: header, rows, mac: null, unit: stem, added: null, settings: [] }
}

/** An imported run as the comparison keeps it. */
export function importedToRun(r: ImportedRun, source: string): Omit<ComparisonRun, 'id'> {
  const verdict = r.columns.findIndex((c) => c.trim().toLowerCase() === 'verdict')
  const said = (w: string) => (verdict < 0 ? 0 : r.rows.filter((row) => String(row[verdict] ?? '').toLowerCase().startsWith(w)).length)
  return {
    test: r.test, title: r.title, columns: r.columns, rows: r.rows, settings: r.settings,
    note: '', operator: '',
    dut: { mac: r.mac, name: null, nickname: r.unit },
    added_at: (r.added ?? new Date().toISOString().slice(0, 19)).replace(' ', 'T'),
    summary: { points: r.rows.length, passed: said('pass'), failed: said('fail') },
    source,
  }
}

/** A report's run as the comparison keeps it. */
export function entryToRun(e: ReportEntry, report: string): Omit<ComparisonRun, 'id'> {
  return { ...e, source: `Report: ${report}` }
}

/** A test as a file's columns can name it. */
export interface KnownTable {
  columns: string[]
  test: string
  title: string
}

/**
 * A run read from a file, named as the test its table is: a CSV has no test
 * name in it, and a sheet of another layout only its tab's, so either stood
 * apart as a test of its own and was never set beside the same test's runs.
 * The first table in `known` with the same columns, in the same order, gives
 * its test and title. Runs from a report's workbook already have theirs.
 */
export function identify(r: ImportedRun, known: KnownTable[]): ImportedRun {
  if (!r.test.startsWith('file:') && !r.test.startsWith('sheet:')) return r
  const same = (a: string[]) => a.length === r.columns.length && a.every((c, i) => c === r.columns[i])
  const k = known.find((t) => same(t.columns))
  return k ? { ...r, test: k.test, title: k.title } : r
}
