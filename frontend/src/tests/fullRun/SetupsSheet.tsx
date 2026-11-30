/**
 * The bench setups a sequence moves between, and each one's path loss.
 *
 * Each cabling has its own loss -- BLE comes off another output of the DUT,
 * Load Pull puts the RF switch and the tuner in the path -- so one table for
 * the whole sequence corrected the BLE and Load Pull steps by the Main
 * cable's loss, and their readings looked measured and were not.
 *
 * Main may use the app's table (the Connection tab's, which is the Main
 * cabling's on this bench) or one of its own; the others have their own or
 * none, and a step on a setup with none blocks Run.
 *
 * Edited as a draft and applied with Save, as the app's Path loss dialog;
 * Cancel throws the draft away. Every setup's body is the same height,
 * whatever it shows, so switching setup moves nothing.
 */
import { useRef, useState } from 'react'
import {
  Alert, Box, Button, IconButton, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField,
  Tooltip, Typography,
} from '@mui/material'
import AddIcon from '@mui/icons-material/AddRounded'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlineRounded'
import FileOpenIcon from '@mui/icons-material/FileOpenRounded'
import { useNotify } from '../../context/NotifyContext'
import { parsePathLossJson, type PathLossPoint, type PathLossTable } from '../../lib/pathLoss'
import { selectOnFocus } from '../../lib/selectOnFocus'
import type { SetupPathLoss } from '../../store/fullRunStore'
import { HeadCell, ModalShell, MONO, NUM_CELL_SX, SegmentedChoice, TEXT } from '../../ui'
import type { SetupId } from '../engine/sweepTest'
import { DEFAULT_SETUPS, SETUP_IDS } from './setups'

interface Props {
  open: boolean
  onClose: () => void
  /** Each setup's own table, as saved. */
  saved: Partial<Record<SetupId, SetupPathLoss>>
  /** The app's table, which Main may use. */
  app: PathLossTable
  /** The setups the sequence's steps that run are on. */
  inUse: ReadonlySet<SetupId>
  /** The setup shown first. */
  initial?: SetupId
  onSave: (next: Partial<Record<SetupId, SetupPathLoss>>) => void
}

/** A row mid-edit holds text: "90" on the way to "902.3" is not 90. */
interface DraftRow { freq: string; db: string }
interface Draft { own: boolean; defaultDb: string; rows: DraftRow[] }

const toRows = (p: PathLossPoint[]): DraftRow[] => p.map((r) => ({ freq: String(r.freqMhz), db: String(r.db) }))
const isBlank = (r: DraftRow) => r.freq.trim() === '' && r.db.trim() === ''

/** Rows in view before the table scrolls; the box is that tall when empty too. */
const ROWS_IN_VIEW = 5
const ROW_H = 40
const TABLE_H = ROW_H * (ROWS_IN_VIEW + 1)

function draftsOf(saved: Props['saved']): Record<SetupId, Draft> {
  const out = {} as Record<SetupId, Draft>
  for (const id of SETUP_IDS) {
    const t = saved[id]
    out[id] = t
      ? { own: true, defaultDb: String(t.defaultDb), rows: toRows(t.points) }
      : { own: false, defaultDb: '', rows: [] }
  }
  return out
}

/** A draft checked: what Save would keep, or why it cannot. */
function check(d: Draft): { table: PathLossTable | null; problem: string | null; bad: Set<number> } {
  const bad = new Set<number>()
  if (!d.own) return { table: null, problem: null, bad }
  const parsed = d.rows.map((r) => ({
    freq: Number(r.freq), db: Number(r.db),
    ok: r.freq.trim() !== '' && Number.isFinite(Number(r.freq)) && Number(r.freq) > 0
      && r.db.trim() !== '' && Number.isFinite(Number(r.db)),
  }))
  parsed.forEach((p, i) => { if (!isBlank(d.rows[i]) && !p.ok) bad.add(i) })
  const kept = parsed.filter((p, i) => p.ok && !isBlank(d.rows[i]))
  const dupes = kept.map((p) => p.freq).filter((f, i, all) => all.indexOf(f) !== i)
  parsed.forEach((p, i) => { if (p.ok && dupes.includes(p.freq)) bad.add(i) })
  const def = Number(d.defaultDb)
  const defOk = d.defaultDb.trim() !== '' && Number.isFinite(def)
  const problem = !defOk ? 'The default loss must be a number.'
    : dupes.length ? `${dupes[0]} MHz is listed twice. Only one loss can apply at a frequency.`
      : bad.size ? 'Every filled-in row needs a positive frequency and a numeric loss.'
        : null
  return {
    table: problem ? null : {
      defaultDb: def,
      // Sorted on save, not while typing: rows moving under the cursor make
      // the table impossible to fill in.
      points: kept.map((p) => ({ freqMhz: p.freq, db: p.db })).sort((a, b) => a.freqMhz - b.freqMhz),
    },
    problem,
    bad,
  }
}

export function SetupsSheet({ open, onClose, saved, app, inUse, initial = 'main', onSave }: Props) {
  const notify = useNotify()
  const [drafts, setDrafts] = useState(() => draftsOf(saved))
  const [tab, setTab] = useState<SetupId>(initial)
  const fileInput = useRef<HTMLInputElement | null>(null)
  // Reloaded each time it opens, so a cancelled edit is really gone. On the
  // rising edge, during render, as the app's Path loss dialog does.
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) { setDrafts(draftsOf(saved)); setTab(initial) }
  }

  const d = drafts[tab]
  const setDraft = (patch: Partial<Draft>) => setDrafts((all) => ({ ...all, [tab]: { ...all[tab], ...patch } }))
  const setRow = (i: number, patch: Partial<DraftRow>) =>
    setDraft({ rows: d.rows.map((r, n) => (n === i ? { ...r, ...patch } : r)) })
  const checks = Object.fromEntries(SETUP_IDS.map((id) => [id, check(drafts[id])])) as Record<SetupId, ReturnType<typeof check>>
  const c = checks[tab]
  const firstProblem = SETUP_IDS.find((id) => checks[id].problem)
  const isMain = tab === 'main'
  // What the fields show: the draft, or the app's table read-only on Main.
  const shownRows = d.own ? d.rows : isMain ? toRows(app.points) : []
  const shownDefault = d.own ? d.defaultDb : isMain ? String(app.defaultDb) : ''

  const choose = (own: boolean) => {
    if (own === d.own) return
    // Main's own table starts as a copy of the app's: usually only a few
    // figures differ. Another setup's starts empty: the Main cable's figures
    // are the ones it must not inherit.
    if (own && d.rows.length === 0 && d.defaultDb === '') {
      setDraft(isMain ? { own, defaultDb: String(app.defaultDb), rows: toRows(app.points) } : { own })
    } else setDraft({ own })
  }

  const save = () => {
    const next: Partial<Record<SetupId, SetupPathLoss>> = {}
    for (const id of SETUP_IDS) {
      const t = checks[id].table
      if (drafts[id].own && t) next[id] = t
    }
    onSave(next)
    onClose()
  }

  // Fills the draft, not the table: what came in is looked at here and kept
  // with Save, as the app's dialog does.
  const loadFile = async (f: File) => {
    try {
      const t = parsePathLossJson(await f.text())
      setDraft({ own: true, rows: toRows(t.points), defaultDb: t.defaultDb != null ? String(t.defaultDb) : d.defaultDb })
    } catch (e) {
      notify.error((e as Error).message, { title: `Load ${f.name}` })
    }
  }

  const sourceOptions = isMain
    ? [{ value: 'app', label: "App's table" }, { value: 'own', label: 'Own table' }]
    : [{ value: 'none', label: 'None' }, { value: 'own', label: 'Own table' }]
  const status = (id: SetupId): string => {
    const x = drafts[id]
    if (x.own) return 'own table'
    return id === 'main' ? "app's table" : 'not calibrated'
  }

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Bench setups"
      subtitle="Each cabling's own path loss"
      maxWidth="sm"
      dividers
      footer={{
        leading: (
          <>
            <Button
              variant="text" color="inherit" size="small"
              startIcon={<FileOpenIcon sx={{ fontSize: 17 }} />}
              onClick={() => fileInput.current?.click()}
            >
              Load…
            </Button>
            <input
              ref={fileInput}
              type="file"
              accept=".json,application/json"
              hidden
              aria-label="Path loss file"
              onChange={(e) => {
                const f = e.target.files?.[0]
                // Reset first: picking the same file again fires no change.
                e.target.value = ''
                if (f) void loadFile(f)
              }}
            />
          </>
        ),
        secondary: <Button onClick={onClose} variant="outlined" color="inherit">Cancel</Button>,
        primary: (
          <Tooltip title={firstProblem ? `${DEFAULT_SETUPS[firstProblem].name}: ${checks[firstProblem].problem}` : ''}>
            <span>
              <Button onClick={save} variant="contained" disabled={!!firstProblem}>Save</Button>
            </span>
          </Tooltip>
        ),
      }}
    >
      <Stack spacing={2}>
        <SegmentedChoice
          fullWidth
          text
          aria-label="Bench setup"
          value={tab}
          options={SETUP_IDS.map((id) => ({ value: id, label: DEFAULT_SETUPS[id].name }))}
          onChange={setTab}
        />
        <Stack direction="row" justifyContent="space-between" spacing={2} sx={{ minHeight: 20 }}>
          <Typography sx={{ ...TEXT.hint, color: 'text.secondary' }}>
            {inUse.has(tab) ? 'Steps in this sequence use this setup.' : 'No step in this sequence uses this setup.'}
          </Typography>
          <Typography
            sx={{
              ...TEXT.hint, fontWeight: 600, whiteSpace: 'nowrap',
              color: status(tab) === 'not calibrated' && inUse.has(tab) ? 'warning.main' : 'text.secondary',
            }}
          >
            {status(tab)}
          </Typography>
        </Stack>
        {/* Two lines kept for the words, so a shorter one moves nothing. */}
        <Box sx={{ p: 1.5, borderRadius: '10px', bgcolor: 'action.hover', minHeight: 64 }}>
          <Typography sx={{ fontSize: 13, lineHeight: 1.5 }}>{DEFAULT_SETUPS[tab].instructions}</Typography>
        </Box>

        <Stack direction="row" spacing={1.5} alignItems="flex-end">
          <Box>
            <Typography sx={{ ...TEXT.label, mb: 0.5 }}>Path loss</Typography>
            <SegmentedChoice
              text
              aria-label="Path loss source"
              value={d.own ? 'own' : isMain ? 'app' : 'none'}
              options={sourceOptions}
              onChange={(v) => choose(v === 'own')}
            />
          </Box>
          <Box>
            <Typography sx={{ ...TEXT.label, mb: 0.5 }}>Default [dB]</Typography>
            <TextField
              size="small" type="number" value={shownDefault} disabled={!d.own}
              onChange={(e) => setDraft({ defaultDb: e.target.value })}
              onFocus={selectOnFocus}
              error={d.own && !!c.problem && c.problem.startsWith('The default')}
              placeholder="20"
              inputProps={{ step: 0.1, 'aria-label': 'Default loss in dB', style: { fontFamily: MONO } }}
              sx={{ width: 110 }}
            />
          </Box>
          <Box sx={{ flexGrow: 1 }} />
          <Button
            size="small" disabled={!d.own}
            startIcon={<AddIcon sx={{ fontSize: 16 }} />}
            onClick={() => setDraft({ rows: [...d.rows, { freq: '', db: '' }] })}
          >
            Add row
          </Button>
        </Stack>

        <Box sx={{ height: TABLE_H, overflowY: 'auto', scrollbarGutter: 'stable', border: 1, borderColor: 'divider', borderRadius: '10px' }}>
          <Table size="small" stickyHeader sx={{ tableLayout: 'fixed', '& td, & th': { height: ROW_H, py: 0 } }}>
            <colgroup><col style={{ width: '45%' }} /><col style={{ width: '40%' }} /><col style={{ width: '15%' }} /></colgroup>
            <TableHead>
              <TableRow>
                <HeadCell label="Frequency" unit="MHz" />
                <HeadCell label="Loss" unit="dB" />
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {shownRows.map((r, i) => (
                <TableRow key={i}>
                  <TableCell>
                    <TextField
                      size="small" type="number" fullWidth value={r.freq} disabled={!d.own}
                      onChange={(e) => setRow(i, { freq: e.target.value })} onFocus={selectOnFocus}
                      error={d.own && c.bad.has(i)} placeholder="902.3"
                      inputProps={{ step: 0.1, 'aria-label': `Row ${i + 1} frequency`, style: NUM_CELL_SX }}
                    />
                  </TableCell>
                  <TableCell>
                    <TextField
                      size="small" type="number" fullWidth value={r.db} disabled={!d.own}
                      onChange={(e) => setRow(i, { db: e.target.value })} onFocus={selectOnFocus}
                      error={d.own && c.bad.has(i)} placeholder="20.5"
                      inputProps={{ step: 0.1, 'aria-label': `Row ${i + 1} loss`, style: NUM_CELL_SX }}
                    />
                  </TableCell>
                  <TableCell>
                    {d.own && (
                      <Tooltip title="Remove">
                        <IconButton
                          size="small" aria-label="Remove row"
                          onClick={() => setDraft({ rows: d.rows.filter((_, n) => n !== i) })}
                          sx={{ color: 'text.disabled', '&:hover': { color: 'error.main' } }}
                        >
                          <DeleteOutlineIcon sx={{ fontSize: 17 }} />
                        </IconButton>
                      </Tooltip>
                    )}
                  </TableCell>
                </TableRow>
              ))}
              {shownRows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={3} sx={{ border: 0, color: 'text.secondary', fontSize: 13 }}>
                    {!d.own && !isMain
                      ? 'Not calibrated. A step on this setup cannot run until it has a table.'
                      : 'No calibrated points. Every reading uses the default.'}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </Box>

        {/* One line kept for the problem, so it appearing moves nothing. */}
        <Box sx={{ minHeight: 34 }}>
          {d.own && c.problem && (
            <Alert severity="error" sx={{ py: 0, fontSize: 12.5 }}>{c.problem}</Alert>
          )}
          {!d.own && isMain && (
            <Typography sx={{ ...TEXT.hint, color: 'text.secondary' }}>
              The app's table, from the Connection tab. Edit it there, or give Main its own here.
            </Typography>
          )}
        </Box>
      </Stack>
    </ModalShell>
  )
}
