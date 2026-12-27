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
 * The grid (UniverGrid.tsx) has column letters, row numbers, the formula bar
 * and the sheet tabs along the bottom, because the operator asked for a page
 * that works like Excel. What is edited in it is kept with the report and
 * exported as it is (sheetEdits.ts, and atpEdits.ts for the ATP view). Runs are removed from the report's menu.
 *
 * This replaced the Word document editor. A report's stored layout (its
 * blocks) is kept untouched in its file, so nothing an older report held is
 * lost; it is just no longer shown.
 *
 * Runs still arrive from each test's "Add to report" (components/reports).
 */
import { useMemo, useRef, useState, type MutableRefObject } from 'react'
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
import EditIcon from '@mui/icons-material/EditNoteRounded'
import UndoIcon from '@mui/icons-material/UndoRounded'
import GridIcon from '@mui/icons-material/GridOnRounded'
import SpectrumIcon from '@mui/icons-material/GraphicEqRounded'
import ExpandIcon from '@mui/icons-material/OpenInFullRounded'
import ShrinkIcon from '@mui/icons-material/CloseFullscreenRounded'
import CompareIcon from '@mui/icons-material/StackedLineChartRounded'
import { ExcelIcon } from '../../ui/ExcelIcon'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { PageHeader } from '../../components/PageHeader'
import { LabeledField } from '../../components/LabeledField'
import { entryResult, reportsApi, type AtpView, type ReportEntry, type ReportSheets, type SheetEditIn } from '../../api/reports'
import type { Sheet } from './sheetModel'
import { atpEdited } from './atpEdits'
import { editProjection, packSheet } from './sheetEdits'
import { saveBlob } from '../../lib/download'
import { useNotify } from '../../context/NotifyContext'
import { usePersistedState } from '../../store/persistent'
import { STORAGE_KEYS } from '../../store/keys'
import { ACTION_W, KEY_WORDS_CLASS, KeySpinner, MiniAction, ModalShell, PageBody, PRESS_SX, TEXT, actionSx, usePageExpand, useShellLayout } from '../../ui'
import type { TestPageProps } from '../types'
import { differing, measured, runsByTest } from './runLabel'
import { GRAPHS, toWorkbook } from './sheetView'
import { UniverGrid } from './UniverGrid'
import { CompareDialog } from './CompareDialog'
import { SpectrumDialog } from './SpectrumDialog'
import { AtpGrid, AtpKey, DetailsDialog, PlacementDialog, TemplateDialog } from './AtpPanel'
import TemplateIcon from '@mui/icons-material/ArticleRounded'
import { comparableTests } from './compareRuns'

type Dialog = null | 'new' | 'rename' | 'delete' | 'runs' | 'compare' | 'spectrum' | 'reset' | 'atp-template' | 'atp-placement'
  | 'atp-details' | { removeRun: ReportEntry }

/** The app's own sheets (sheets.py), or the report in the lab's ATP
 *  workbook (atp.py) when one is uploaded. */
type View = 'sheets' | 'atp'

export function ReportsPage({ protocol, group }: TestPageProps) {
  const qc = useQueryClient()
  const { success, error, info } = useNotify()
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
  const { expanded, setExpanded } = usePageExpand()
  const { narrow } = useShellLayout()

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
      await flushEdits.current?.()
      if (view === 'atp') return reportsApi.exportAtp(selectedId)
      return reportsApi.exportXlsx(selectedId)
    },
    onSuccess: async ({ blob, filename }) => {
      if ((await saveBlob(blob, filename)) === 'saved') success(`Saved ${filename}`)
    },
    onError: (e: Error) => error(`Excel export failed: ${e.message}`),
  })

  const resetEdits = useMutation({
    mutationFn: async () => {
      // One still waiting would be saved after the rest were dropped.
      await flushEdits.current?.()
      if (view === 'atp') await reportsApi.clearAtpEdits(selectedId)
      else qc.setQueryData(['report', selectedId, 'sheets'], await reportsApi.clearSheetEdits(selectedId))
    },
    onSuccess: () => {
      if (view === 'atp') void qc.resetQueries({ queryKey: ['report', selectedId, 'atp'] })
      // Same data, so the grid's key would not change: drawn afresh by hand.
      setResets((n) => n + 1)
      setDialog(null)
    },
    onError: (e: Error) => error(`Could not undo the edits: ${e.message}`),
  })
  const [resets, setResets] = useState(0)
  const edited = view === 'atp' ? atpEdited(atp.data) : rs ? Object.keys(rs.edits ?? {}).length > 0 : false

  const onAtpSaved = (pid: string, edits: AtpView['edits']) =>
    qc.setQueryData<AtpView>(['report', pid, 'atp'], (v) => v && { ...v, edits })
  /** The cached view was filled before edits made in its grid: shown again
   *  (another report looked at, and back) it would lack them. */
  const onAtpOutdated = (pid: string, stamp: string, late: boolean) => {
    const key = ['report', pid, 'atp']
    if (!late && qc.getQueryData<AtpView>(key)?.stamp !== stamp) return
    void qc.resetQueries({ queryKey: key })
    setResets((n) => n + 1)
  }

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
          // Up against the toolbar: the page's gutter over one line of keys
          // was a row of the sheet.
          <Stack spacing={1} sx={{ flexGrow: 1, minHeight: 0, '&&&': { mt: '-20px' } }}>
            {/* One line, so the sheet has the window. Short of room, the keys
                keep their icons and drop their words. */}
            <Stack direction="row" alignItems="center" spacing={0.5} sx={{
              flexShrink: 0, height: 32, '& .MuiButton-root': { flexShrink: 0, whiteSpace: 'nowrap' },
              [`@container (max-width: 640px)`]: {
                [`& .${KEY_WORDS_CLASS}`]: { display: 'none' },
                '& .MuiButton-startIcon': { mx: 0 },
              },
            }}>
              {/* The report's name is the switcher: the list of reports,
                  new, remove a run, rename and delete. */}
              <ButtonBase
                onClick={(e) => setMenu(e.currentTarget)}
                aria-label="Switch report"
                sx={(t) => ({
                  px: 1, height: 32, borderRadius: '8px', gap: 1, minWidth: 0,
                  transition: 'background-color 120ms ease, transform 100ms ease-out',
                  '&:hover': { bgcolor: t.palette.action.hover },
                  ...PRESS_SX,
                })}
              >
                <Typography noWrap sx={{ fontSize: 15, fontWeight: 650, letterSpacing: '-0.01em', minWidth: 48 }}>
                  {prod?.name ?? 'Loading…'}
                </Typography>
                <ChevronIcon sx={{ fontSize: 18, color: 'text.secondary', ml: -0.75 }} />
                <Typography noWrap sx={{ ...TEXT.hint, color: 'text.secondary', minWidth: 0 }}>
                  {entries.length} run{entries.length === 1 ? '' : 's'}
                  {' · '}{units} unit{units === 1 ? '' : 's'}
                  {' · '}{testTypes} test type{testTypes === 1 ? '' : 's'}
                  {/* Its room kept: the keys beside it moved as it came. */}
                  <Box component="span" sx={{ visibility: edited ? 'visible' : 'hidden' }}> · edited</Box>
                </Typography>
              </ButtonBase>
              <Box sx={{ flexGrow: 1 }} />
              {view === 'atp' && atp.data && (
                <AtpKey view={atp.data} onPlacement={() => setDialog('atp-placement')} />
              )}
              <Tooltip title={comparable ? 'Runs of one test from several units, point by point' : 'Needs two runs of the same test'}>
                <span>
                  <MiniAction startIcon={<CompareIcon />} aria-label="Compare runs" disabled={!prod || !comparable}
                    onClick={() => setDialog('compare')}>
                    Compare runs
                  </MiniAction>
                </span>
              </Tooltip>
              <Tooltip title="Spectra of points measured with the spectrum analyzer, averaged over the units">
                <span>
                  <MiniAction startIcon={<SpectrumIcon />} aria-label="Average spectrum" disabled={!prod || entries.length === 0}
                    onClick={() => setDialog('spectrum')}>
                    Average spectrum
                  </MiniAction>
                </span>
              </Tooltip>
              {/* On a narrow window the side panels float: nothing to gain. */}
              {!narrow && (
                <Tooltip title={expanded ? 'Show the side panels again' : 'Expand over the side panels'}>
                  <IconButton size="small" aria-label={expanded ? 'Shrink report' : 'Expand report'} aria-pressed={expanded}
                    onClick={() => setExpanded(!expanded)} sx={{ color: 'primary.main', flexShrink: 0 }}>
                    {expanded ? <ShrinkIcon sx={{ fontSize: 16 }} /> : <ExpandIcon sx={{ fontSize: 16 }} />}
                  </IconButton>
                </Tooltip>
              )}
            </Stack>

            {view === 'atp' ? (
              atp.isError ? (
                <Typography sx={{ ...TEXT.label, color: 'error.main' }}>
                  Could not fill the ATP template: {(atp.error as Error).message}
                </Typography>
              ) : !atp.data || !prod ? (
                <Typography sx={{ ...TEXT.label, color: 'text.secondary' }}>Filling the ATP template…</Typography>
              ) : (
                // A new grid for new data: a run added or removed, new details,
                // another template. Not for an edit, made in the grid itself.
                <AtpGrid key={`${prod.id}:${atp.data.stamp}:${resets}`} pid={prod.id} view={atp.data}
                  tab={openTab} onTab={setOpenTab} stale={atpStale} flushRef={flushEdits}
                  onSaved={(edits) => onAtpSaved(prod.id, edits)}
                  onOutdatedView={(stamp, late) => onAtpOutdated(prod.id, stamp, late)} />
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
                onRefused={info}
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
        {view === 'atp' && !!atp.data?.detail_labels.length && (
          <MenuItem onClick={() => { setMenu(null); setDialog('atp-details') }}>
            <ListItemIcon><EditIcon fontSize="small" /></ListItemIcon>Report details…
          </MenuItem>
        )}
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
        {view === 'atp'
          ? 'Every cell goes back to the template and the report\'s readings: what was typed or coloured is dropped.'
          : 'Every sheet goes back to the report\'s own tables: what was typed, coloured or inserted on them is dropped.'}
        {' '}The runs themselves are not affected.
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

/** The report's sheets as a spreadsheet. The grid takes its data once, when it
 *  mounts, so a new version of the report's data (a run added or removed,
 *  another report opened) mounts a fresh one (the caller's key). A sheet
 *  edited is kept whole, a moment after typing pauses. */
function SheetGrid({ pid, rs, tab, onTab, flushRef, onSaved, onSaveError, onRefused }: {
  pid: string
  rs: ReportSheets
  tab: string
  onTab: (name: string) => void
  flushRef: MutableRefObject<(() => Promise<void>) | null>
  onSaved: (next: ReportSheets) => void
  onSaveError: (message: string) => void
  onRefused: (why: string) => void
}) {
  // Once per mount: a save updates the cached sheets, not the open grid.
  const [data] = useState(() => toWorkbook(rs))
  const [bases] = useState(() => rs.bases ?? {})
  // What each sheet was last saved (or opened) as, so only a real change is
  // sent: opening a report and clicking around saves nothing.
  const saved = useRef(new Map<string, string>())

  const save = async (sheets: Sheet[]) => {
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
      onSaved(next)
    } catch (e) {
      onSaveError(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <UniverGrid
      sheets={data}
      readOnly={[GRAPHS]}
      tab={tab}
      onTab={onTab}
      onOpen={(sheets) => { saved.current = new Map(sheets.map((s) => [s.name, editProjection(s)])) }}
      save={save}
      flushRef={flushRef}
      onRefused={onRefused}
    />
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
            startIcon={pending ? <KeySpinner /> : title.startsWith('Undo') ? <UndoIcon /> : <DeleteIcon />} onClick={onConfirm}>
            {title.split(' ')[0]}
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
