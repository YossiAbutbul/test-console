/**
 * The report written into the lab's ATP workbook (backend/reports/atp.py):
 * the grid that shows it, the keys saying what was placed, and the
 * dialogs to upload the template and fill in its report details.
 *
 * The cells are worked out from the report's runs and the template -- the
 * readings placed, the template's formulas evaluated on the backend -- and
 * what the operator types goes on top, kept with the report and exported.
 * The template's rows and columns stay: they are changed in Excel and
 * uploaded again.
 */
import { useRef, useState, type MutableRefObject } from 'react'
import { Box, Button, Divider, Stack, Tooltip, Typography } from '@mui/material'
import UploadIcon from '@mui/icons-material/UploadFileRounded'
import DeleteIcon from '@mui/icons-material/DeleteRounded'
import InfoIcon from '@mui/icons-material/InfoOutlined'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { reportsApi, type AtpPlacement, type AtpTemplateInfo, type AtpView } from '../../api/reports'
import { LabeledField } from '../../components/LabeledField'
import { useNotify } from '../../context/NotifyContext'
import { KeySpinner, MiniAction, ModalShell, TEXT } from '../../ui'
import { atpChanges, snapshot, type Snapshot } from './atpEdits'
import type { Sheet } from './sheetModel'
import { GRAPHS } from './sheetView'
import { UniverGrid } from './UniverGrid'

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

/** How many readings the template took; opens where they went. */
export function AtpKey({ view, onPlacement }: { view: AtpView; onPlacement: () => void }) {
  const t = placementTally(view.placements)
  const missed = t.skipped > 0 || view.overflow.length > 0
  const words = `${t.placed} placed${t.skipped > 0 ? `, ${t.skipped} not` : ''}`
  return (
    <Tooltip title={`Readings placed in ${view.template}${missed ? '. Some were not: see why' : ''}`}>
      <MiniAction startIcon={<InfoIcon />} aria-label={`Placement: ${words}`} onClick={onPlacement}
        sx={{ fontVariantNumeric: 'tabular-nums', ...(missed && { color: 'warning.main' }) }}>
        {/* Not a bare string: the count stays where the keys drop their words. */}
        <span>{words}</span>
      </MiniAction>
    </Tooltip>
  )
}

/**
 * The filled template as a spreadsheet. What is typed in it is kept cell by
 * cell, over the readings and formulas the app filled in (atpEdits.ts).
 *
 * Keyed by the caller on the view's stamp: the grid takes its data once, when
 * it mounts. `stale`: a run was added or removed and the template is being
 * filled again, which takes seconds. Covered until then: a removed run's
 * readings and graphs stayed on screen, as if it had not been removed.
 */
export function AtpGrid({ pid, view, tab, onTab, stale, flushRef, onSaved, onOutdatedView }: {
  pid: string
  view: AtpView
  tab: string
  onTab: (name: string) => void
  stale: boolean
  flushRef: MutableRefObject<(() => Promise<void>) | null>
  onSaved: (edits: AtpView['edits']) => void
  /** The view this grid was given lacks edits made in it: fetch it again.
   *  `late`: one was saved only as the grid closed. */
  onOutdatedView: (stamp: string, late: boolean) => void
}) {
  const { error, info } = useNotify()
  const [sent] = useState(() => snapshot(view.sheets))
  // As the grid first had them, and as last saved.
  const first = useRef<Snapshot | null>(null)
  const saved = useRef<Snapshot | null>(null)
  const savedAny = useRef(false)

  const save = async (sheets: Sheet[]) => {
    if (!first.current || !saved.current) return
    const now = snapshot(sheets)
    const cells = atpChanges({ sent, first: first.current }, saved.current, now)
    // The graphs' sheet is the app's, not the template's.
    delete cells[GRAPHS]
    if (!Object.keys(cells).length) return
    try {
      const { edits, outdated } = await reportsApi.saveAtpEdits(pid, cells)
      saved.current = now
      savedAny.current = true
      onSaved(edits)
      if (outdated.length) {
        info(`${outdated.join(', ')}: a newer run has filled this in, so what was typed was not kept.`)
      }
    } catch (e) {
      error(`Your edits could not be saved: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  return (
    <Box sx={{ flexGrow: 1, minHeight: 420, position: 'relative', display: 'flex', flexDirection: 'column' }}>
      {stale && (
        <Box role="status" sx={{
          position: 'absolute', inset: 0, zIndex: 1100, borderRadius: '8px', bgcolor: '#FFFFFF', color: '#5E6672',
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 1,
        }}>
          <KeySpinner />
          <Typography sx={TEXT.label}>Filling the ATP template…</Typography>
        </Box>
      )}
      <UniverGrid
        sheets={view.sheets}
        readOnly={[GRAPHS]}
        fixedLayout
        tab={tab}
        onTab={onTab}
        onOpen={(sheets) => { first.current = saved.current = snapshot(sheets) }}
        save={save}
        onClosed={(late) => { if (savedAny.current) onOutdatedView(view.stamp, late) }}
        flushRef={flushRef}
        onRefused={info}
      />
    </Box>
  )
}

/** Each run, where its readings went and why some did not. */
export function PlacementDialog({ open, view, onClose }: { open: boolean; view: AtpView; onClose: () => void }) {
  const t = placementTally(view.placements)
  return (
    <ModalShell open={open} onClose={onClose} title="Placement in the ATP template" maxWidth="sm"
      subtitle={`${view.template} · ${t.placed} placed · ${t.skipped} not placed`}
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
