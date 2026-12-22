/**
 * Product reports: the report as a workbook, drawn as a spreadsheet.
 *
 * One sheet per test type, one table each, the same sheets "Export Excel"
 * writes (backend/reports/sheets.py builds both, so the page and the file
 * cannot drift). Runs of one test type share a table: the unit's MAC, which
 * run it was, when, and the run's settings are columns in front of the
 * results, so rows from different units or settings sit side by side. The
 * first sheet is the Summary: the product's facts and one row per run.
 *
 * The grid is FortuneSheet: column letters, row numbers, the formula bar and
 * the sheet tabs along the bottom, because the operator asked for a page
 * that looks like Excel. What is edited in it is kept with the report and
 * exported as it is (sheetEdits.ts). Runs are removed from the report's menu.
 *
 * This replaced the Word document editor. A report's stored layout (its
 * blocks) is kept untouched in its file, so nothing an older report held is
 * lost; it is just no longer shown.
 *
 * Runs still arrive from each test's "Add to report" (components/reports).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react'
import {
  Box, Button, ButtonBase, Divider, IconButton, ListItemIcon, ListItemText, ListSubheader, Menu, MenuItem,
  Stack, Tooltip, Typography,
} from '@mui/material'
import AddIcon from '@mui/icons-material/AddRounded'
import TitleIcon from '@mui/icons-material/TitleRounded'
import ChevronIcon from '@mui/icons-material/ExpandMoreRounded'
import CheckIcon from '@mui/icons-material/CheckRounded'
import DeleteIcon from '@mui/icons-material/DeleteRounded'
import RemoveRunIcon from '@mui/icons-material/PlaylistRemoveRounded'
import UndoIcon from '@mui/icons-material/UndoRounded'
import GridIcon from '@mui/icons-material/GridOnRounded'
import SpectrumIcon from '@mui/icons-material/GraphicEqRounded'
import CompareIcon from '@mui/icons-material/StackedLineChartRounded'
import { ExcelIcon } from '../../ui/ExcelIcon'
import { Workbook } from '@fortune-sheet/react'
import '@fortune-sheet/react/dist/index.css'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { PageHeader } from '../../components/PageHeader'
import { LabeledField } from '../../components/LabeledField'
import { entryResult, reportsApi, type ReportEntry, type ReportSheets, type SheetEditIn } from '../../api/reports'
import type { Sheet } from '@fortune-sheet/core'
import { editProjection, packSheet } from './sheetEdits'
import { saveBlob } from '../../lib/download'
import { useNotify } from '../../context/NotifyContext'
import { usePersistedState } from '../../store/persistent'
import { STORAGE_KEYS } from '../../store/keys'
import { ACTION_W, KeySpinner, MiniAction, ModalShell, PageBody, PRESS_SX, TEXT, actionSx } from '../../ui'
import type { TestPageProps } from '../types'
import { differing, measured, runsByTest } from './runLabel'
import { useSheetTab } from './sheetTab'
import { SHEET_FONT_PT, toWorkbook } from './sheetView'
import { EXCEL_SX } from './sheetChrome'
import { CompareDialog } from './CompareDialog'
import { SpectrumDialog } from './SpectrumDialog'
import { AtpGrid, AtpStrip, DetailsDialog, PlacementDialog, TemplateDialog } from './AtpPanel'
import TemplateIcon from '@mui/icons-material/ArticleRounded'
import { comparableTests } from './compareRuns'
import { useSheetWheel } from './sheetWheel'

type Dialog = null | 'new' | 'rename' | 'delete' | 'runs' | 'compare' | 'spectrum' | 'reset' | 'atp-template' | 'atp-placement'
  | 'atp-details' | { removeRun: ReportEntry }

/** The app's own sheets (sheets.py), or the report in the lab's ATP
 *  workbook (atp.py) when one is uploaded. */
type View = 'sheets' | 'atp'

export function ReportsPage({ protocol, group }: TestPageProps) {
  const qc = useQueryClient()
  const { success, error } = useNotify()
  const [activeId, setActiveId] = usePersistedState<string>(STORAGE_KEYS.activeReport, '')

  const list = useQuery({ queryKey: ['reports'], queryFn: reportsApi.list })
  const products = list.data ?? []
  const selectedId = products.some((p) => p.id === activeId) ? activeId : products[0]?.id ?? ''
  const report = useQuery({
    queryKey: ['report', selectedId], queryFn: () => reportsApi.get(selectedId), enabled: !!selectedId,
  })
  // Under ['report', id]: "Add to report" invalidates that key, which takes
  // the sheets along with it.
  const atpInfo = useQuery({ queryKey: ['atp-template'], queryFn: reportsApi.atpTemplate })
  const hasAtp = !!atpInfo.data
  const sheets = useQuery({
    queryKey: ['report', selectedId, 'sheets'], queryFn: () => reportsApi.sheets(selectedId),
    enabled: !!selectedId && !atpInfo.isPending && !hasAtp,
  })
  // With a template uploaded, reports are the template: one view, not a
  // choice between two (the operator found the switch confusing). Removing
  // the template (menu > ATP template…) brings the app's own sheets back.
  const view: View = hasAtp ? 'atp' : 'sheets'
  const atp = useQuery({
    queryKey: ['report', selectedId, 'atp'], queryFn: () => reportsApi.atp(selectedId),
    enabled: !!selectedId && view === 'atp',
  })
  const prod = report.data && report.data.id === selectedId ? report.data : undefined
  const entries = prod?.entries ?? []
  const units = new Set(entries.map((e) => e.dut.mac).filter(Boolean)).size
  const comparable = useMemo(() => comparableTests(prod?.entries ?? []).length > 0, [prod])
  const rs = sheets.data
  const testTypes = new Set(entries.map((e) => e.test)).size
  // The template as last filled is of other runs than the report's now.
  const atpStale = !!atp.data
    && atp.data.placements.map((p) => p.entry_id).sort().join() !== entries.map((e) => e.id).sort().join()
  const [openTab, setOpenTab] = useState('')

  const [dialog, setDialog] = useState<Dialog>(null)
  const [menu, setMenu] = useState<HTMLElement | null>(null)

  const refresh = (pid: string) => {
    void qc.invalidateQueries({ queryKey: ['reports'] })
    void qc.invalidateQueries({ queryKey: ['report', pid] })
  }

  const createProduct = useMutation({
    mutationFn: (name: string) => reportsApi.create(name),
    onSuccess: (p) => {
      qc.setQueryData(['report', p.id], p)
      void qc.invalidateQueries({ queryKey: ['reports'] })
      setActiveId(p.id)
      setDialog(null)
    },
    onError: (e: Error) => error(`Could not create the report: ${e.message}`),
  })
  const renameProduct = useMutation({
    mutationFn: (name: string) => reportsApi.update(selectedId, { name }),
    onSuccess: (p) => { refresh(p.id); setDialog(null) },
  })
  const deleteProduct = useMutation({
    mutationFn: () => reportsApi.remove(selectedId),
    onSuccess: () => {
      qc.removeQueries({ queryKey: ['report', selectedId] })
      setActiveId('')
      setDialog(null)
      void qc.invalidateQueries({ queryKey: ['reports'] })
    },
  })
  const removeRun = useMutation({
    mutationFn: (e: ReportEntry) => reportsApi.removeEntry(selectedId, e.id),
    // Back to the list, for the next one.
    onSuccess: (p) => {
      // The report without it now, not when it has been fetched again.
      qc.setQueryData(['report', p.id], p)
      refresh(p.id)
      setDialog(p.entries.length ? 'runs' : null)
    },
    onError: (e: Error) => error(`Could not remove the run: ${e.message}`),
  })
  // The grid's pending save, run before an export so the file has the last
  // edit even when it was made a moment ago.
  const flushEdits = useRef<(() => Promise<void>) | null>(null)
  const exportXlsx = useMutation({
    mutationFn: async () => {
      if (view === 'atp') return reportsApi.exportAtp(selectedId)
      await flushEdits.current?.()
      return reportsApi.exportXlsx(selectedId)
    },
    onSuccess: async ({ blob, filename }) => {
      if ((await saveBlob(blob, filename)) === 'saved') success(`Saved ${filename}`)
    },
    onError: (e: Error) => error(`Excel export failed: ${e.message}`),
  })

  const resetEdits = useMutation({
    mutationFn: () => reportsApi.clearSheetEdits(selectedId),
    onSuccess: (next) => {
      qc.setQueryData(['report', selectedId, 'sheets'], next)
      // Same data, so the grid's key would not change: drawn afresh by hand.
      setResets((n) => n + 1)
      setDialog(null)
    },
    onError: (e: Error) => error(`Could not undo the edits: ${e.message}`),
  })
  const [resets, setResets] = useState(0)
  const edited = rs ? Object.keys(rs.edits ?? {}).length > 0 : false

  const removing = typeof dialog === 'object' && dialog !== null ? dialog.removeRun : null

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', flexGrow: 1, minHeight: 0 }}>
      <PageHeader
        protocol={protocol}
        group={group}
        label="Product Reports"
        actions={
          <Tooltip title={prod ? '' : 'Create a report first'}>
            <span>
              <Button variant="contained" disabled={!prod || exportXlsx.isPending}
                startIcon={exportXlsx.isPending ? <KeySpinner /> : <ExcelIcon />}
                onClick={() => exportXlsx.mutate()} sx={actionSx(ACTION_W.wide)}>
                {view === 'atp' ? 'Export ATP' : 'Export Excel'}
              </Button>
            </span>
          </Tooltip>
        }
      />

      <PageBody width="fluid" grow>
        {products.length === 0 && !list.isLoading ? (
          <EmptyState onNew={() => setDialog('new')} error={list.isError ? (list.error as Error).message : null} />
        ) : (
          <Stack spacing={1.5} sx={{ flexGrow: 1, minHeight: 0 }}>
            <Stack direction="row" alignItems="center" spacing={1.5} sx={{ flexShrink: 0 }}>
              {/* The report's name is the switcher: the list of reports,
                  new, remove a run, rename and delete. */}
              <ButtonBase
                onClick={(e) => setMenu(e.currentTarget)}
                aria-label="Switch report"
                sx={(t) => ({
                  px: 1, py: 0.5, borderRadius: '8px', gap: 0.5, maxWidth: 420, minWidth: 0,
                  transition: 'background-color 120ms ease, transform 100ms ease-out',
                  '&:hover': { bgcolor: t.palette.action.hover },
                  ...PRESS_SX,
                })}
              >
                <Box sx={{ minWidth: 0, textAlign: 'left' }}>
                  <Typography noWrap sx={{ fontSize: 15, fontWeight: 650, letterSpacing: '-0.01em', lineHeight: 1.2 }}>
                    {prod?.name ?? 'Loading…'}
                  </Typography>
                  <Typography noWrap sx={{ ...TEXT.hint, color: 'text.secondary', lineHeight: 1.3 }}>
                    {entries.length} run{entries.length === 1 ? '' : 's'}
                    {' · '}{units} unit{units === 1 ? '' : 's'}
                    {' · '}{testTypes} test type{testTypes === 1 ? '' : 's'}
                    {edited ? ' · edited' : ''}
                  </Typography>
                </Box>
                <ChevronIcon sx={{ fontSize: 20, color: 'text.secondary' }} />
              </ButtonBase>
              <Tooltip title={comparable ? 'Runs of one test from several units, point by point' : 'Needs two runs of the same test'}>
                <span>
                  <MiniAction startIcon={<CompareIcon />} disabled={!prod || !comparable}
                    onClick={() => setDialog('compare')}>
                    Compare runs
                  </MiniAction>
                </span>
              </Tooltip>
              <Tooltip title="Spectra of points measured with the spectrum analyzer, averaged over the units">
                <span>
                  <MiniAction startIcon={<SpectrumIcon />} disabled={!prod || entries.length === 0}
                    onClick={() => setDialog('spectrum')}>
                    Average spectrum
                  </MiniAction>
                </span>
              </Tooltip>
              <MiniAction startIcon={<RemoveRunIcon />} disabled={!prod || entries.length === 0}
                onClick={() => setDialog('runs')}>
                Remove results
              </MiniAction>
              <Box sx={{ flexGrow: 1 }} />
              {!hasAtp && (
                <Tooltip title="Optional: view and export reports in the lab's ATP workbook">
                  <span>
                    <MiniAction startIcon={<TemplateIcon />} disabled={atpInfo.isLoading}
                      onClick={() => setDialog('atp-template')}>
                      Use ATP template…
                    </MiniAction>
                  </span>
                </Tooltip>
              )}
            </Stack>

            {view === 'atp' && atp.data && (
              <AtpStrip view={atp.data} onPlacement={() => setDialog('atp-placement')}
                onDetails={() => setDialog('atp-details')} />
            )}

            {view === 'atp' ? (
              atp.isError ? (
                <Typography sx={{ ...TEXT.label, color: 'error.main' }}>
                  Could not fill the ATP template: {(atp.error as Error).message}
                </Typography>
              ) : !atp.data || !prod ? (
                <Typography sx={{ ...TEXT.label, color: 'text.secondary' }}>Filling the ATP template…</Typography>
              ) : (
                // A new grid for new data: a run added or removed, new details,
                // another template.
                <AtpGrid key={`${prod.id}:${atp.dataUpdatedAt}`} view={atp.data} tab={openTab} onTab={setOpenTab} stale={atpStale} />
              )
            ) : atpInfo.isPending ? (
              <Typography sx={{ ...TEXT.label, color: 'text.secondary' }}>Loading…</Typography>
            ) : sheets.isError ? (
              <Typography sx={{ ...TEXT.label, color: 'error.main' }}>
                Could not load the report's tables: {(sheets.error as Error).message}
              </Typography>
            ) : !rs || !prod ? (
              <Typography sx={{ ...TEXT.label, color: 'text.secondary' }}>Loading…</Typography>
            ) : (
              <SheetGrid
                // The data, not updated_at: saving an edit changes neither,
                // so the grid is not rebuilt under the cursor while typing.
                key={`${prod.id}:${Object.values(rs.bases ?? {}).join(',')}:${resets}`}
                pid={prod.id} rs={rs} tab={openTab} onTab={setOpenTab} flushRef={flushEdits}
                onSaved={(next) => qc.setQueryData(['report', prod.id, 'sheets'], next)}
                onSaveError={(m) => error(`Your edits could not be saved: ${m}`)}
              />
            )}
          </Stack>
        )}
      </PageBody>

      <Menu open={!!menu} anchorEl={menu} onClose={() => setMenu(null)}
        slotProps={{ paper: { sx: { minWidth: 280, maxHeight: 480 } } }}>
        <ListSubheader sx={{ lineHeight: '32px' }}>Reports</ListSubheader>
        {products.map((p) => (
          <MenuItem key={p.id} selected={p.id === selectedId} onClick={() => { setMenu(null); setActiveId(p.id) }}>
            <ListItemIcon>{p.id === selectedId ? <CheckIcon fontSize="small" /> : null}</ListItemIcon>
            <ListItemText primary={p.name}
              secondary={`${p.entry_count} run${p.entry_count === 1 ? '' : 's'} · ${p.units} unit${p.units === 1 ? '' : 's'}`}
              slotProps={{ primary: { sx: { ...TEXT.label, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } }, secondary: { sx: TEXT.hint } }} />
          </MenuItem>
        ))}
        <Divider />
        <MenuItem onClick={() => { setMenu(null); setDialog('new') }}>
          <ListItemIcon><AddIcon fontSize="small" /></ListItemIcon>New report…
        </MenuItem>
        <MenuItem disabled={!prod || entries.length === 0} onClick={() => { setMenu(null); setDialog('runs') }}>
          <ListItemIcon><RemoveRunIcon fontSize="small" /></ListItemIcon>Remove results…
        </MenuItem>
        <MenuItem disabled={!prod} onClick={() => { setMenu(null); setDialog('rename') }}>
          <ListItemIcon><TitleIcon fontSize="small" /></ListItemIcon>Rename…
        </MenuItem>
        <MenuItem disabled={!edited} onClick={() => { setMenu(null); setDialog('reset') }}>
          <ListItemIcon><UndoIcon fontSize="small" /></ListItemIcon>Undo all edits…
        </MenuItem>
        <MenuItem onClick={() => { setMenu(null); setDialog('atp-template') }}>
          <ListItemIcon><TemplateIcon fontSize="small" /></ListItemIcon>ATP template…
        </MenuItem>
        <Divider />
        <MenuItem disabled={!prod} onClick={() => { setMenu(null); setDialog('delete') }} sx={{ color: 'error.main' }}>
          <ListItemIcon sx={{ color: 'inherit' }}><DeleteIcon fontSize="small" /></ListItemIcon>Delete report…
        </MenuItem>
      </Menu>

      <NameDialog
        open={dialog === 'new'} title="New report" label="Product name" initial=""
        placeholder="e.g. Sonata 2 IL rev B" submit="Create" pending={createProduct.isPending}
        onClose={() => setDialog(null)} onSubmit={(n) => createProduct.mutate(n)}
      />
      <NameDialog
        open={dialog === 'rename'} title="Rename report" label="Product name" initial={prod?.name ?? ''}
        submit="Save" pending={renameProduct.isPending}
        onClose={() => setDialog(null)} onSubmit={(n) => renameProduct.mutate(n)}
      />
      <TemplateDialog open={dialog === 'atp-template'} info={atpInfo.data} onClose={() => setDialog(null)} />
      {atp.data && (
        <>
          <PlacementDialog open={dialog === 'atp-placement'} view={atp.data} onClose={() => setDialog(null)} />
          <DetailsDialog open={dialog === 'atp-details'} pid={selectedId} view={atp.data}
            own={prod?.atp_fields ?? {}} onClose={() => setDialog(null)} />
        </>
      )}
      <CompareDialog
        open={dialog === 'compare'} entries={entries} reportName={prod?.name ?? ''} onClose={() => setDialog(null)}
      />
      <SpectrumDialog
        open={dialog === 'spectrum'} pid={selectedId} reportName={prod?.name ?? ''} onClose={() => setDialog(null)}
      />
      <RunsDialog
        open={dialog === 'runs'} entries={entries} onClose={() => setDialog(null)}
        onRemove={(e) => setDialog({ removeRun: e })}
      />
      <Confirm
        open={dialog === 'delete'} title="Delete this report?" pending={deleteProduct.isPending}
        onClose={() => setDialog(null)} onConfirm={() => deleteProduct.mutate()}
      >
        "{prod?.name}" and its {entries.length} run{entries.length === 1 ? '' : 's'} will be deleted.
        This cannot be undone. Workbooks already exported are not affected.
      </Confirm>
      <Confirm
        open={dialog === 'reset'} title="Undo all edits?" pending={resetEdits.isPending}
        onClose={() => setDialog(null)} onConfirm={() => resetEdits.mutate()}
      >
        Every sheet goes back to the report's own tables: what was typed, coloured or inserted on
        them is dropped. The runs themselves are not affected.
      </Confirm>
      <Confirm
        open={!!removing} title="Remove this run?" pending={removeRun.isPending}
        onClose={() => setDialog('runs')} onConfirm={() => removing && removeRun.mutate(removing)}
      >
        {removing && (
          <>
            <b>{removing.title}</b>, run {entries.indexOf(removing) + 1}<br />
            {[removing.dut.mac || 'no MAC', removing.dut.nickname].filter(Boolean).join(' · ')}<br />
            {measured(removing) && <>{measured(removing)}<br /></>}
            Added {removing.added_at.replace('T', ' ')}<br /><br />
          </>
        )}
        Its readings and spectra leave this report, and graph averages are worked out without it.
        This cannot be undone; the test's own exports are not affected.
      </Confirm>
    </Box>
  )
}

// --- the spreadsheet ---------------------------------------------------------

/** FortuneSheet's toolbar, less what has no place in a test report (images,
 *  screenshots, links, data validation, the ¥ currency key). */
const TOOLBAR = [
  'undo', 'redo', 'format-painter', 'clear-format', '|',
  'percentage-format', 'number-decrease', 'number-increase', 'format', '|',
  'font', '|', 'font-size', '|', 'bold', 'italic', 'strike-through', 'underline', '|',
  'font-color', 'background', 'border', 'merge-cell', '|',
  'horizontal-align', 'vertical-align', 'text-wrap', '|',
  'freeze', 'conditionFormat', 'filter', 'quick-formula', 'search',
]
const CELL_MENU = [
  'copy', 'paste', '|', 'insert-row', 'insert-column', 'delete-row', 'delete-column', 'hide-row', 'hide-column',
  'set-row-height', 'set-column-width', '|', 'clear', 'sort', 'orderAZ', 'orderZA', 'filter', 'cell-format',
]
const HEADER_MENU = [
  'copy', 'paste', '|', 'insert-row', 'insert-column', 'delete-row', 'delete-column', 'hide-row', 'hide-column',
  'set-row-height', 'set-column-width', '|', 'clear', 'sort', 'orderAZ', 'orderZA',
]

/** How long typing pauses before the sheet is saved. */
const SAVE_AFTER_MS = 800

/** The report's sheets as a spreadsheet. FortuneSheet takes its data once,
 *  when it mounts, so a new version of the report's data (a run added or
 *  removed, another report opened) mounts a fresh one (the caller's key).
 *  Edits are saved as they are made, a moment after typing pauses. */
function SheetGrid({ pid, rs, tab, onTab, flushRef, onSaved, onSaveError }: {
  pid: string
  rs: ReportSheets
  tab: string
  onTab: (name: string) => void
  flushRef: MutableRefObject<(() => Promise<void>) | null>
  onSaved: (next: ReportSheets) => void
  onSaveError: (message: string) => void
}) {
  // Once per mount: a save updates the cached sheets, and handing the grid
  // new data then would reset it.
  const { data, hooks } = useSheetTab(() => toWorkbook(rs), tab, onTab)
  const [bases] = useState(() => rs.bases ?? {})
  // What each sheet was last saved (or opened) as, so only a real change is
  // sent: opening a report and clicking around saves nothing.
  const saved = useRef(new Map(data.map((s) => [s.name, editProjection(s)])))
  const pending = useRef<Sheet[] | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const cb = useRef({ onSaved, onSaveError })
  useEffect(() => { cb.current = { onSaved, onSaveError } })

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current)
    const sheets = pending.current
    pending.current = null
    if (!sheets) return
    const changed: SheetEditIn[] = []
    const marks: Array<[string, string]> = []
    for (const s of sheets) {
      const p = editProjection(s)
      if (bases[s.name] && saved.current.get(s.name) !== p) {
        changed.push({ name: s.name, base: bases[s.name], sheet: packSheet(s) })
        marks.push([s.name, p])
      }
    }
    if (!changed.length) return
    try {
      const next = await reportsApi.saveSheetEdits(pid, changed)
      for (const [n, p] of marks) saved.current.set(n, p)
      cb.current.onSaved(next)
    } catch (e) {
      cb.current.onSaveError(e instanceof Error ? e.message : String(e))
    }
  }, [pid, bases])

  useEffect(() => {
    flushRef.current = flush
    return () => {
      // Leaving the report (or the page) with a save still waiting: made now.
      if (flushRef.current === flush) flushRef.current = null
      void flush()
    }
  }, [flush, flushRef])

  const onChange = useCallback((sheets: Sheet[]) => {
    pending.current = sheets
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => { void flush() }, SAVE_AFTER_MS)
  }, [flush])
  // FortuneSheet sizes its canvas from the window, on the window's resize
  // event only: a pane opening beside the page, or the sidebar folding, left
  // the grid drawn at its old width. Its box changing size is told to it as
  // a window resize.
  const box = useRef<HTMLDivElement>(null)
  useSheetWheel(box)
  useEffect(() => {
    const el = box.current
    if (!el || typeof ResizeObserver === 'undefined') return
    let frame = 0
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => window.dispatchEvent(new Event('resize')))
    })
    ro.observe(el)
    return () => { cancelAnimationFrame(frame); ro.disconnect() }
  }, [])
  return (
    <Box ref={box} sx={{
      flexGrow: 1, minHeight: 420, position: 'relative', borderRadius: '8px',
      // Not clipped: the toolbar's tooltips, menus and colour pickers open
      // past the box's edges, and were cut off.
      overflow: 'visible',
      border: 1, borderColor: 'divider',
      // Excel's own face whatever the app's theme: FortuneSheet has no dark
      // mode, and a spreadsheet is read on white.
      bgcolor: '#FFFFFF', colorScheme: 'light',
      ...EXCEL_SX,
    }}>
      <Workbook
        data={data}
        hooks={hooks}
        onChange={onChange}
        // Works like Excel: select, copy, sort, filter, type a formula,
        // format, resize. Kept with the report and exported as edited; a
        // sheet whose runs change is built afresh (backend/reports/sheets.py).
        allowEdit
        showToolbar
        showFormulaBar
        showSheetTabs
        lang="en"
        currency="$"
        defaultFontSize={SHEET_FONT_PT}
        defaultRowHeight={20}
        toolbarItems={TOOLBAR}
        cellContextMenu={CELL_MENU}
        headerContextMenu={HEADER_MENU}
        // Sheets are the test types: renaming, deleting or adding one here
        // would only confuse what the export writes.
        sheetTabContextMenu={[]}
        filterContextMenu={['sort-by-asc', 'sort-by-desc', '|', 'filter-by-color', '|', 'filter-by-value']}
      />
    </Box>
  )
}

/** Every run in the report, by test, to remove one, with what tells it from
 *  the others (runLabel.ts). A run is what one "Add to report" put in: its
 *  rows leave its sheet, its line the Summary, its spectra the graphs. */
function RunsDialog({ open, entries, onClose, onRemove }: {
  open: boolean
  entries: ReportEntry[]
  onClose: () => void
  onRemove: (e: ReportEntry) => void
}) {
  const number = new Map(entries.map((e, i) => [e.id, i + 1]))
  const groups = runsByTest(entries)
  return (
    <ModalShell open={open} onClose={onClose} title="Remove test results" maxWidth="sm"
      footer={{ primary: <Button variant="outlined" color="inherit" onClick={onClose}>Done</Button> }}>
      <Stack spacing={2}>
        {groups.map((g) => (
          <Box key={g.test}>
            <Typography sx={{ ...TEXT.label, fontWeight: 600, mb: 0.5 }}>
              {g.title}
              <Box component="span" sx={{ ...TEXT.hint, color: 'text.secondary', ml: 1 }}>
                {g.runs.length} run{g.runs.length === 1 ? '' : 's'}
              </Box>
            </Typography>
            <Stack divider={<Divider />} sx={{ border: 1, borderColor: 'divider', borderRadius: '8px', px: 1.5 }}>
              {g.runs.map((e) => {
                const r = entryResult(e.summary)
                const n = number.get(e.id)
                const what = measured(e)
                const other = [differing(e, g.runs), e.note.trim()].filter(Boolean).join(' · ')
                return (
                  <Stack key={e.id} direction="row" alignItems="center" spacing={1.5} sx={{ py: 0.75 }}>
                    <Typography sx={{ ...TEXT.label, width: 28, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
                      {n}
                    </Typography>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography noWrap sx={{ ...TEXT.label, fontFamily: 'monospace' }}>
                        {e.dut.mac || 'no MAC'}
                        {e.dut.nickname && (
                          <Box component="span" sx={{ fontFamily: 'inherit', color: 'text.secondary', ml: 1 }}>
                            {e.dut.nickname}
                          </Box>
                        )}
                      </Typography>
                      {what && <Typography noWrap title={what} sx={TEXT.hint}>{what}</Typography>}
                      {other && (
                        <Typography noWrap title={other} sx={{ ...TEXT.hint, color: 'text.secondary' }}>{other}</Typography>
                      )}
                      <Typography noWrap sx={{ ...TEXT.hint, color: 'text.secondary' }}>
                        {[`Added ${e.added_at.replace('T', ' ')}`, `${e.summary.points} point${e.summary.points === 1 ? '' : 's'}`, r]
                          .filter(Boolean).join(' · ')}
                      </Typography>
                    </Box>
                    <Tooltip title="Remove this run's results from the report">
                      <IconButton size="small" aria-label={`Remove run ${n}, ${e.title}`} onClick={() => onRemove(e)}>
                        <DeleteIcon sx={{ fontSize: 18 }} />
                      </IconButton>
                    </Tooltip>
                  </Stack>
                )
              })}
            </Stack>
          </Box>
        ))}
      </Stack>
    </ModalShell>
  )
}

// --- pieces ----------------------------------------------------------------

function EmptyState({ onNew, error }: { onNew: () => void; error: string | null }) {
  return (
    <Stack alignItems="center" spacing={1.5} sx={{ py: 10, textAlign: 'center' }}>
      <GridIcon sx={{ color: 'text.secondary', fontSize: 40, mb: 1 }} />
      <Typography sx={{ fontSize: 20, fontWeight: 700, letterSpacing: '-0.01em' }}>
        {error ? 'Could not load reports' : 'Build your first report'}
      </Typography>
      <Typography sx={{ ...TEXT.label, fontWeight: 400, color: 'text.secondary', maxWidth: 440 }}>
        {error ?? 'A report gathers the test runs you add from each test\'s results, for one product: a sheet per test type, one table each, exported as an Excel workbook.'}
      </Typography>
      {!error && (
        <Button variant="contained" startIcon={<AddIcon />} onClick={onNew} sx={{ ...actionSx(ACTION_W.wide), mt: 1 }}>
          New report
        </Button>
      )}
    </Stack>
  )
}

function Confirm({ open, title, pending, onClose, onConfirm, children }: {
  open: boolean
  title: string
  pending: boolean
  onClose: () => void
  onConfirm: () => void
  children: React.ReactNode
}) {
  return (
    <ModalShell
      open={open} onClose={onClose} title={title} maxWidth="xs"
      footer={{
        secondary: <Button variant="outlined" color="inherit" onClick={onClose}>Cancel</Button>,
        primary: (
          <Button variant="contained" color="error" disabled={pending}
            startIcon={pending ? <KeySpinner /> : <DeleteIcon />} onClick={onConfirm}>
            {title.startsWith('Delete') ? 'Delete' : 'Remove'}
          </Button>
        ),
      }}
    >
      <Typography sx={{ ...TEXT.label, fontWeight: 400 }}>{children}</Typography>
    </ModalShell>
  )
}

function NameDialog({ open, title, label, initial, placeholder, submit, pending, onClose, onSubmit }: {
  open: boolean
  title: string
  label: string
  initial: string
  placeholder?: string
  submit: string
  pending: boolean
  onClose: () => void
  onSubmit: (name: string) => void
}) {
  return (
    <ModalShell open={open} onClose={onClose} title={title} maxWidth="xs"
      footer={{
        secondary: <Button variant="outlined" color="inherit" onClick={onClose}>Cancel</Button>,
        primary: (
          <Button variant="contained" type="submit" form="name-dialog" disabled={pending}
            startIcon={pending ? <KeySpinner /> : undefined}>
            {submit}
          </Button>
        ),
      }}
    >
      {/* Mounted per opening, so each starts from `initial`. */}
      {open && (
        <Box component="form" id="name-dialog" onSubmit={(e) => {
          e.preventDefault()
          const v = String(new FormData(e.currentTarget).get('name') ?? '').trim()
          if (v) onSubmit(v)
        }}>
          <LabeledField name="name" autoFocus label={label} defaultValue={initial} placeholder={placeholder} />
        </Box>
      )}
    </ModalShell>
  )
}
