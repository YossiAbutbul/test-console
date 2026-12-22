/**
 * The report written into the lab's ATP workbook (backend/reports/atp.py):
 * the grid that shows it, the strip above it saying what was placed, and the
 * dialogs to upload the template and fill in its report details.
 *
 * Read-only. Every cell is worked out from the report's runs and the
 * template -- the readings placed, the template's formulas evaluated on the
 * backend -- so an edit here would be lost on the next run added. The
 * template's own wording, limits and layout are changed in Excel and
 * uploaded again.
 */
import { useEffect, useRef } from 'react'
import { Box, Button, Divider, Stack, Typography } from '@mui/material'
import UploadIcon from '@mui/icons-material/UploadFileRounded'
import DeleteIcon from '@mui/icons-material/DeleteRounded'
import InfoIcon from '@mui/icons-material/InfoOutlined'
import EditIcon from '@mui/icons-material/EditNoteRounded'
import { Workbook } from '@fortune-sheet/react'
import type { Sheet } from '@fortune-sheet/core'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { reportsApi, type AtpPlacement, type AtpTemplateInfo, type AtpView } from '../../api/reports'
import { LabeledField } from '../../components/LabeledField'
import { useNotify } from '../../context/NotifyContext'
import { KeySpinner, MiniAction, ModalShell, TEXT } from '../../ui'
import { EXCEL_SX } from './sheetChrome'
import { SHEET_FONT_PT } from './sheetView'
import { useSheetTab } from './sheetTab'
import { useSheetWheel } from './sheetWheel'

/** Readings placed and not, across the report's runs. */
function placementTally(p: AtpPlacement[]) {
  let placed = 0
  let skipped = 0
  for (const x of p) {
    placed += x.placed
    for (const [, n] of x.skipped) skipped += n
  }
  return { placed, skipped, assumed: p.some((x) => x.assumed.length > 0) }
}

/** The strip above the grid: what was placed, and the template's details. */
export function AtpStrip({ view, onPlacement, onDetails }: {
  view: AtpView
  onPlacement: () => void
  onDetails: () => void
}) {
  const t = placementTally(view.placements)
  return (
    <Stack direction="row" alignItems="center" spacing={1.5} sx={{ flexShrink: 0, minHeight: 28 }}>
      <Typography noWrap sx={{ ...TEXT.hint, color: 'text.secondary', fontVariantNumeric: 'tabular-nums', minWidth: 0 }}>
        <b>{t.placed}</b> reading{t.placed === 1 ? '' : 's'} placed
        {t.skipped > 0 && <> · <Box component="b" sx={{ color: 'warning.main' }}>{t.skipped}</Box> not placed</>}
        {' · '}{view.units.length} unit{view.units.length === 1 ? '' : 's'}
        {view.overflow.length > 0 && ` (+${view.overflow.length} without a column)`}
        {' · '}{view.template}
      </Typography>
      <MiniAction startIcon={<InfoIcon />} onClick={onPlacement}>Placement</MiniAction>
      {view.detail_labels.length > 0 && (
        <MiniAction startIcon={<EditIcon />} onClick={onDetails}>Report details</MiniAction>
      )}
    </Stack>
  )
}

/** The filled template as a spreadsheet, read-only. Keyed by the caller on
 *  the data: FortuneSheet takes its data once, when it mounts. `stale`: a
 *  run was added or removed and the template is being filled again, which
 *  takes seconds. Covered until then: a removed run's readings and graphs
 *  stayed on screen, as if it had not been removed. */
export function AtpGrid({ view, tab, onTab, stale }: {
  view: AtpView
  tab: string
  onTab: (name: string) => void
  stale: boolean
}) {
  const { data, hooks } = useSheetTab(() => view.sheets as unknown as Sheet[], tab, onTab)
  const box = useRef<HTMLDivElement>(null)
  useSheetWheel(box)
  // As SheetGrid: FortuneSheet sizes itself on the window's resize only.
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
      flexGrow: 1, minHeight: 420, position: 'relative', borderRadius: '8px', overflow: 'visible',
      border: 1, borderColor: 'divider', bgcolor: '#FFFFFF', colorScheme: 'light',
      ...EXCEL_SX,
    }}>
      {stale && (
        <Box role="status" sx={{
          position: 'absolute', inset: 0, zIndex: 1100, borderRadius: '8px', bgcolor: '#FFFFFF', color: '#5E6672',
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 1,
        }}>
          <KeySpinner />
          <Typography sx={TEXT.label}>Filling the ATP template…</Typography>
        </Box>
      )}
      <Workbook
        data={data}
        hooks={hooks}
        allowEdit={false}
        showToolbar={false}
        showFormulaBar
        showSheetTabs
        lang="en"
        defaultFontSize={SHEET_FONT_PT}
        cellContextMenu={['copy']}
        headerContextMenu={['copy']}
        sheetTabContextMenu={[]}
      />
    </Box>
  )
}

/** Each run, where its readings went and why some did not. */
export function PlacementDialog({ open, view, onClose }: { open: boolean; view: AtpView; onClose: () => void }) {
  const t = placementTally(view.placements)
  return (
    <ModalShell open={open} onClose={onClose} title="Placement in the ATP template" maxWidth="sm"
      subtitle={`${t.placed} placed · ${t.skipped} not placed`}
      footer={{ primary: <Button variant="outlined" color="inherit" onClick={onClose}>Done</Button> }}>
      <Stack spacing={1.5}>
        <Typography sx={{ ...TEXT.hint, color: 'text.secondary' }}>
          A reading goes to the row of its temperature, battery voltage, channel and power setting, in the
          column of its unit (the Overview's Unit 1–{Math.max(view.units.length, 5)}, in the order units were
          first added). A later run on the same cell replaces an earlier one.
        </Typography>
        {view.overflow.length > 0 && (
          <Typography sx={{ ...TEXT.hint, color: 'warning.main' }}>
            No column left for {view.overflow.join(', ')}: the template has room for {view.units.length} units.
          </Typography>
        )}
        <Stack divider={<Divider />} sx={{ border: 1, borderColor: 'divider', borderRadius: '8px', px: 1.5 }}>
          {view.placements.map((p) => (
            <Box key={p.entry_id} sx={{ py: 0.75 }}>
              <Stack direction="row" spacing={1.5} alignItems="baseline">
                <Typography sx={{ ...TEXT.label, width: 24, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
                  {p.run}
                </Typography>
                <Typography noWrap sx={{ ...TEXT.label, flex: 1, minWidth: 0 }}>
                  {p.title}
                  <Box component="span" sx={{ fontFamily: 'monospace', color: 'text.secondary', ml: 1 }}>{p.mac || 'no MAC'}</Box>
                </Typography>
                <Typography sx={{ ...TEXT.hint, color: p.placed ? 'success.main' : 'text.secondary', whiteSpace: 'nowrap' }}>
                  {p.placed} placed{p.sheet ? ` · ${p.sheet}` : ''}
                </Typography>
              </Stack>
              {[...p.skipped.map(([why, n]) => `${n} not placed: ${why}`), ...p.assumed].map((line) => (
                <Typography key={line} sx={{ ...TEXT.hint, color: line.includes('not placed') ? 'warning.main' : 'text.secondary', pl: 4.5 }}>
                  {line}
                </Typography>
              ))}
            </Box>
          ))}
        </Stack>
      </Stack>
    </ModalShell>
  )
}

/** The Overview's report details: what the report knows is filled in for the
 *  operator (name, dates, who added runs); versions are typed here. */
export function DetailsDialog({ open, pid, view, own, onClose }: {
  open: boolean
  pid: string
  view: AtpView
  /** The values typed before (Product.atp_fields). */
  own: Record<string, string>
  onClose: () => void
}) {
  const qc = useQueryClient()
  const { error } = useNotify()
  const save = useMutation({
    mutationFn: (fields: Record<string, string>) => reportsApi.update(pid, { atp_fields: fields }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['report', pid] }); onClose() },
    onError: (e: Error) => error(`Could not save the details: ${e.message}`),
  })
  return (
    <ModalShell open={open} onClose={onClose} title="Report details" subtitle="The ATP Overview's header" maxWidth="xs"
      footer={{
        secondary: <Button variant="outlined" color="inherit" onClick={onClose}>Cancel</Button>,
        primary: (
          <Button variant="contained" type="submit" form="atp-details" disabled={save.isPending}
            startIcon={save.isPending ? <KeySpinner /> : undefined}>
            Save
          </Button>
        ),
      }}>
      {open && (
        <Stack component="form" id="atp-details" spacing={1.5} onSubmit={(e) => {
          e.preventDefault()
          const form = new FormData(e.currentTarget)
          const out: Record<string, string> = {}
          for (const l of view.detail_labels) {
            const v = String(form.get(l) ?? '').trim()
            // Only what differs from the report's own: a blank field, or
            // one left as it was filled in, keeps following the report.
            if (v && (v !== (view.details[l] ?? '') || own[l])) out[l] = v
          }
          save.mutate(out)
        }}>
          {view.detail_labels.map((l) => (
            <LabeledField key={l} name={l} label={l} defaultValue={view.details[l] ?? ''}
              hint={own[l] ? undefined : AUTO_HINT[l]} />
          ))}
        </Stack>
      )}
    </ModalShell>
  )
}

const AUTO_HINT: Record<string, string> = {
  'Project Name': 'the report’s name',
  'Test date': 'when runs were added',
  'Tested by': 'the runs’ operators',
}

/** Upload, replace or remove the ATP template. One for every report. */
export function TemplateDialog({ open, info, onClose }: {
  open: boolean
  info: AtpTemplateInfo | null | undefined
  onClose: () => void
}) {
  const qc = useQueryClient()
  const { success, error } = useNotify()
  const input = useRef<HTMLInputElement>(null)
  const changed = () => {
    void qc.invalidateQueries({ queryKey: ['atp-template'] })
    // Every report's ATP view is built from it.
    void qc.invalidateQueries({ queryKey: ['report'] })
  }
  const upload = useMutation({
    mutationFn: (f: File) => reportsApi.uploadAtpTemplate(f),
    onSuccess: (i) => { changed(); success(`ATP template "${i.name}" in use`) },
    onError: (e: Error) => error(`Could not use that workbook: ${e.message}`),
  })
  const remove = useMutation({
    mutationFn: () => reportsApi.removeAtpTemplate(),
    onSuccess: () => { changed(); onClose() },
    onError: (e: Error) => error(`Could not remove the template: ${e.message}`),
  })
  return (
    <ModalShell open={open} onClose={onClose} title="ATP template" maxWidth="sm"
      subtitle="Optional: reports can also be viewed and exported in the lab's ATP workbook"
      footer={{
        secondary: info ? (
          <Button variant="text" color="error" disabled={remove.isPending}
            startIcon={remove.isPending ? <KeySpinner /> : <DeleteIcon />} onClick={() => remove.mutate()}>
            Remove template
          </Button>
        ) : undefined,
        primary: (
          <Stack direction="row" spacing={1}>
            <Button variant="outlined" color="inherit" onClick={onClose}>Done</Button>
            <Button variant="contained" disabled={upload.isPending}
              startIcon={upload.isPending ? <KeySpinner /> : <UploadIcon />}
              onClick={() => input.current?.click()}>
              {info ? 'Replace…' : 'Upload…'}
            </Button>
          </Stack>
        ),
      }}>
      <input ref={input} type="file" hidden
        accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) upload.mutate(f)
        }} />
      <Stack spacing={1.5}>
        {info ? (
          <>
            <Typography sx={TEXT.label}>
              {info.name}
              <Box component="span" sx={{ ...TEXT.hint, color: 'text.secondary', ml: 1 }}>
                uploaded {info.uploaded_at.replace('T', ' ')}
              </Box>
            </Typography>
            <Typography sx={{ ...TEXT.hint, color: 'text.secondary' }}>Test sheets the app fills:</Typography>
            <Stack divider={<Divider />} sx={{ border: 1, borderColor: 'divider', borderRadius: '8px', px: 1.5 }}>
              {info.sheets.map(([name, n]) => (
                <Stack key={name} direction="row" justifyContent="space-between" sx={{ py: 0.5 }}>
                  <Typography sx={TEXT.label}>{name}</Typography>
                  <Typography sx={{ ...TEXT.hint, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
                    {n} cells
                  </Typography>
                </Stack>
              ))}
            </Stack>
          </>
        ) : (
          <Typography sx={{ ...TEXT.label, fontWeight: 400 }}>
            No template yet. Upload the ATP workbook (.xlsx): each run added to a report is written into its
            test sheets by temperature, battery voltage, channel and power setting, and the workbook’s own
            formulas give the results.
          </Typography>
        )}
        <Typography sx={{ ...TEXT.hint, color: 'text.secondary' }}>
          The template is used as it is: its limits, wording and layout are changed in Excel and uploaded again.
          The app’s own sheets stay as they are.
        </Typography>
      </Stack>
    </ModalShell>
  )
}
