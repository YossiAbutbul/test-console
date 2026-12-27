import { http, httpBlob } from './client'
import type { CompareWorkbookSheet } from '../tests/reports/compareRuns'
import type { Sheet } from '../tests/reports/sheetModel'

/** backend/reports/models.py */
export type ReportCell = string | number | boolean | null

export interface ReportDut {
  mac?: string | null
  name?: string | null
  nickname?: string | null
}

/** The analyzer's trace of one point (backend/reports/models.py Spectrum). */
export interface ReportSpectrum {
  /** The signal in words, the same for every unit measured at this point. */
  point: string
  freq_mhz: number
  /** How it was captured: only traces captured alike are averaged. */
  capture: string
  start_hz: number
  stop_hz: number
  /** As the analyzer read it; `loss_db` is added for the level at the unit. */
  dbm: number[]
  loss_db: number
  /** Occupied bandwidth only. */
  percent?: number
  obw_hz: number | null
  /** The power measured, path loss added, where it is not the trace's peak. */
  power_dbm?: number | null
  verdict: string | null
}

/** What a test page hands over: its results table as it exports it (the
 *  page's CSV_HEADER / toCsvBody), with the run's settings. */
export interface ReportEntryDraft {
  /** The test, as a slug ("tx-cw-automation"). */
  test: string
  /** Heading in the report ("LoRa CW automation"). */
  title: string
  settings?: Array<[string, string]>
  columns: string[]
  rows: ReportCell[][]
  /** The points' spectra, from a run measured with the analyzer.
   *  Written only: a report is read without them (`spectra` below). */
  spectra?: ReportSpectrum[]
  /** The unit this table was measured on, when its page knows (a Test
   *  Sequence step: the backend records it). Absent, it is worked out as the
   *  dialog does (components/reports/AddToReport.tsx). */
  dut?: ReportDut
}

export interface ReportEntryIn extends ReportEntryDraft {
  note?: string
  operator?: string
  /** °C the run was measured at, as a number in text ("-20"); "" unknown. */
  temperature?: string
  dut: ReportDut
}

export interface ReportEntrySummary {
  points: number
  passed: number
  failed: number
}

export interface ReportEntry extends ReportEntryIn {
  id: string
  added_at: string
  summary: ReportEntrySummary
  settings: Array<[string, string]>
  note: string
  operator: string
}

export type ReportBlockType =
  | 'cover' | 'heading' | 'text' | 'summary' | 'entry' | 'all_entries' | 'page_break' | 'image'
  | 'params' | 'units' | 'chart'

/** One component of a report's layout, in document order. */
export interface ReportBlock {
  id: string
  type: ReportBlockType
  text: string
  /** Heading level: 1 section, 2 sub-section. */
  level: number
  entry_id?: string | null
  show_settings: boolean
  show_note: boolean
  /** image: the picture, its share of the text width (%), `text` its caption. */
  image_id?: string | null
  width: number
  /** The block's own words for its fixed labels ("subtitle", "title",
   *  "settings", ...); a key not given prints the default. */
  labels: Record<string, string>
  /** params: the table's rows, [parameter, value]. */
  rows: string[][]
  /** chart: the run's column across (`x`), those plotted (`ys`), and how;
   *  `text` is its title, `image_id` the picture Word prints. */
  x: number
  ys: number[]
  kind: 'line' | 'bar' | 'scatter'
}

/** How every report looks beyond its layout: the logo. */
export interface ReportStyle {
  logo_image_id: string | null
}

export interface ReportProduct {
  id: string
  name: string
  notes: string
  /** The ATP template's report details the operator typed, by label. */
  atp_fields?: Record<string, string>
  created_at: string
  updated_at: string
  entries: ReportEntry[]
  blocks: ReportBlock[]
}

export interface ReportTemplate {
  id: string
  name: string
  created_at: string
  blocks: ReportBlock[]
}

export interface ReportListItem {
  id: string
  name: string
  notes: string
  created_at: string
  updated_at: string
  entry_count: number
  units: number
}

/** backend/reports/sheets.py: the report as one sheet per test type, the
 *  same tables the page shows and the Excel export writes. */
export interface ReportSheet {
  /** The test slug this sheet holds. */
  test: string
  /** The tab's name, as in the workbook. */
  name: string
  /** The runs' own title ("LoRa CW automation"). */
  title: string
  entry_ids: string[]
  columns: string[]
  rows: ReportCell[][]
}

export interface ReportSheets {
  product: string
  notes: string
  facts: Array<[string, string]>
  summary_columns: string[]
  summary_rows: ReportCell[][]
  sheets: ReportSheet[]
  /** Each sheet's data fingerprint, by name: what an edit is saved against. */
  bases: Record<string, string>
  /** Sheets edited on the page whose data is unchanged since, by name:
   *  drawn and exported in place of the built one. */
  edits: Record<string, Partial<Sheet>>
  /** The average-spectrum graphs' sheet, after the others; null without any. */
  graphs?: ReportGraphs | null
}

/** backend/reports/sheets.py GraphsSheet: the lines of text and the pictures,
 *  by row and by which of its two columns, from 0. */
export interface ReportGraphs {
  name: string
  lines: Array<{ row: number; kind: 'title' | 'note' | 'head'; text: string }>
  pictures: Array<{ url: string; row: number; col: number }>
}

/** One edited sheet, sent to be kept (backend/reports/models.py SheetEditIn). */
export interface SheetEditIn {
  name: string
  base: string
  sheet: Partial<Sheet>
}

/** "Fail" if any point failed, "Pass" if any was judged and none failed. */
export function entryResult(s: ReportEntrySummary): 'Pass' | 'Fail' | null {
  return s.failed ? 'Fail' : s.passed ? 'Pass' : null
}

const json = (body: unknown, method = 'POST'): RequestInit => ({
  method, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' },
})

/** backend/reports/atp.py TemplateInfo: the uploaded ATP workbook. */
export interface AtpTemplateInfo {
  name: string
  uploaded_at: string
  /** Test sheets whose grids were recognised, with how many cells each takes. */
  sheets: Array<[string, number]>
}

/** What became of one run's readings in the ATP template. */
export interface AtpPlacement {
  entry_id: string
  run: number
  title: string
  mac: string
  sheet: string
  placed: number
  /** [reason, how many readings]. */
  skipped: Array<[string, number]>
  assumed: string[]
}

/** One cell edited in the ATP view (backend/reports/models.py AtpEdit):
 *  what the app has there, what was typed over it, and what changed of its
 *  look, null taking a setting off. */
export interface AtpCellEdit {
  was: ReportCell
  value: ReportCell
  look: Record<string, unknown>
}

/** backend/reports/atp_view.py AtpView: the filled template's sheets
 *  (tests/reports/sheetModel.ts), and how the runs were placed in it. */
export interface AtpView {
  template: string
  sheets: Sheet[]
  placements: AtpPlacement[]
  units: string[]
  overflow: string[]
  /** The Overview's report details as written, by label. */
  details: Record<string, string>
  /** The labels the template has a cell for, in its order. */
  detail_labels: string[]
  /** Every edit kept with the report, by sheet and cell. */
  edits: Record<string, Record<string, AtpCellEdit>>
  /** Changes with the template and the runs, not when an edit is saved. */
  stamp: string
}

/** backend/reports/spectra.py: one point's traces, one per unit, and their
 *  average, in dBm. */
export interface PointSpectra {
  test: string
  title: string
  point: string
  freq_mhz: number
  temperature: string
  capture: string
  start_hz: number
  stop_hz: number
  loss_added: boolean
  mean_dbm: number[]
  /** The tested frequency and the units' average power, in words in `text`;
   *  null when it is outside the sweep. */
  marker: { freq_mhz: number; dbm: number; power_dbm: number; text: string } | null
  units: Array<{
    label: string
    name: string
    run: number
    dbm: number[]
    peak_dbm: number
    percent: number
    obw_hz: number | null
    verdict: string | null
  }>
}

export interface ReportSpectra {
  product: string
  unit_count: number
  points: PointSpectra[]
  /** Tests with too many points for a graph each in the sheets, by title. */
  not_in_sheets?: string[]
}

/** A run read from a results file (ImportedRun in backend/reports/compare.py). */
export interface ImportedRun {
  test: string
  title: string
  columns: string[]
  rows: ReportCell[][]
  mac: string | null
  unit: string | null
  added: string | null
  settings: Array<[string, string]>
}

/** backend/api/reports.py */
export const reportsApi = {
  list: () => http<ReportListItem[]>('/reports'),
  create: (name: string, templateId?: string | null) =>
    http<ReportProduct>('/reports', json({ name, notes: '', template_id: templateId ?? null })),
  get: (id: string) => http<ReportProduct>(`/reports/${id}`),
  update: (id: string, patch: { name?: string; notes?: string; atp_fields?: Record<string, string> }) =>
    http<ReportProduct>(`/reports/${id}`, json(patch, 'PATCH')),
  remove: (id: string) => http<{ ok: boolean }>(`/reports/${id}`, { method: 'DELETE' }),
  addEntry: (id: string, entry: ReportEntryIn) => http<ReportEntry>(`/reports/${id}/entries`, json(entry)),
  removeEntry: (id: string, eid: string) =>
    http<ReportProduct>(`/reports/${id}/entries/${eid}`, { method: 'DELETE' }),
  reorder: (id: string, ids: string[]) => http<ReportProduct>(`/reports/${id}/entries/order`, json({ ids }, 'PUT')),
  sheets: (id: string) => http<ReportSheets>(`/reports/${id}/sheets`),
  exportXlsx: (id: string) => httpBlob(`/reports/${id}/export.xlsx`),
  spectra: (id: string) => http<ReportSpectra>(`/reports/${id}/spectra`),
  /** Keep sheets as edited on the page; they are drawn and exported so. */
  saveSheetEdits: (id: string, sheets: SheetEditIn[]) =>
    http<ReportSheets>(`/reports/${id}/sheet-edits`, json({ sheets }, 'PUT')),
  /** Back to the report's own tables. */
  clearSheetEdits: (id: string) => http<ReportSheets>(`/reports/${id}/sheet-edits`, { method: 'DELETE' }),
  /** The Compare page's tables and graphs as a workbook
   *  (backend/reports/compare.py): built here, laid out there. */
  compareXlsx: (body: { title: string; sheets: CompareWorkbookSheet[] }) =>
    httpBlob('/reports/compare.xlsx', json(body)),
  /** A results workbook's runs, for the Compare page: a product report's
   *  export run by run, any other results sheet as one run. Raw body. */
  compareImport: (file: File) =>
    http<ImportedRun[]>(`/reports/compare/import?name=${encodeURIComponent(file.name)}`, {
      method: 'POST', body: file, headers: { 'Content-Type': 'application/octet-stream' },
    }),
  setBlocks: (id: string, blocks: ReportBlock[]) =>
    http<ReportProduct>(`/reports/${id}/blocks`, json({ blocks }, 'PUT')),
  applyTemplate: (id: string, templateId: string) =>
    http<ReportProduct>(`/reports/${id}/apply-template`, json({ template_id: templateId })),
  templates: () => http<ReportTemplate[]>('/reports/templates'),
  saveTemplate: (name: string, blocks: ReportBlock[]) =>
    http<ReportTemplate>('/reports/templates', json({ name, blocks })),
  removeTemplate: (id: string) => http<{ ok: boolean }>(`/reports/templates/${id}`, { method: 'DELETE' }),
  /** Raw body, as the workbook import: no multipart dependency. */
  uploadImage: (img: Blob) =>
    http<{ id: string }>('/reports/images', { method: 'POST', body: img, headers: { 'Content-Type': img.type } }),
  imageUrl: (id: string) => `/reports/images/${id}`,
  /** The ATP template, if one is uploaded (backend/reports/atp.py). */
  atpTemplate: () => http<AtpTemplateInfo | null>('/reports/atp-template'),
  /** Raw body, as the workbook import. */
  uploadAtpTemplate: (file: File) =>
    http<AtpTemplateInfo>(`/reports/atp-template?name=${encodeURIComponent(file.name)}`, {
      method: 'PUT', body: file, headers: { 'Content-Type': 'application/octet-stream' },
    }),
  removeAtpTemplate: () => http<{ ok: boolean }>('/reports/atp-template', { method: 'DELETE' }),
  atp: (id: string) => http<AtpView>(`/reports/${id}/atp`),
  /** Keep cells edited in the ATP view. `outdated`: those not kept, the
   *  cell having another reading by now. */
  saveAtpEdits: (id: string, cells: AtpView['edits']) =>
    http<{ edits: AtpView['edits']; outdated: string[] }>(`/reports/${id}/atp-edits`, json({ cells }, 'PUT')),
  clearAtpEdits: (id: string) => http<{ ok: boolean }>(`/reports/${id}/atp-edits`, { method: 'DELETE' }),
  exportAtp: (id: string) => httpBlob(`/reports/${id}/atp.xlsx`),
  style: () => http<ReportStyle>('/reports/style'),
  setStyle: (style: ReportStyle) => http<ReportStyle>('/reports/style', json(style, 'PUT')),
}
