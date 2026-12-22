/**
 * "Add to report": keep this run in a product's report.
 *
 * One key for every test page, beside its Export. The page hands over its
 * results table exactly as it exports it (its CSV_HEADER / toCsvBody), so a
 * report and a CSV of the same run read alike. The table is copied when the
 * dialog opens: a run that starts while it is up does not change what is
 * added.
 *
 * Reports are per product model (backend/api/reports.py). The last one used
 * is preselected, so a day of runs on one product is one click and Add each.
 *
 * The unit is the one the results were measured on, not whichever is
 * connected when Add is pressed: each test's results are fingerprinted, and
 * the DUT connected while they came in is remembered against them (in local
 * storage, so a reload keeps it). Disconnecting afterwards, or connecting
 * another unit, leaves the run's MAC as it was. The MAC can still be typed or
 * corrected in the dialog.
 *
 * Several entries at once -- a Test Sequence's steps -- each keep their own
 * unit and temperature: the backend says which DUT each step was measured on,
 * and one step may have been run again on another unit or at another
 * temperature since. The dialog lists them, and its fields above fill all.
 */
import { useEffect, useState } from 'react'
import { Box, Button, MenuItem, Stack, Typography } from '@mui/material'
import PostAddIcon from '@mui/icons-material/PostAddRounded'
import CompareIcon from '@mui/icons-material/StackedLineChartRounded'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { reportsApi, type ReportEntryDraft } from '../../api/reports'
import { LabeledField } from '../LabeledField'
import { useConnection } from '../../context/ConnectionContext'
import { useNicknames } from '../../context/NicknamesContext'
import { useNotify } from '../../context/NotifyContext'
import { usePageBadge } from '../../context/tabBadges'
import { useLog } from '../../context/LogContext'
import { usePersistedState } from '../../store/persistent'
import { STORAGE_KEYS } from '../../store/keys'
import { comparison } from '../../store/comparisonStore'
import { KeySpinner, MiniAction, ModalShell, TEXT } from '../../ui'
import { fingerprint, nextRunDut, normMac, type RunDut } from './runDut'
import { EntryUnits, type EntryUnit } from './EntryUnits'
import { TemperatureField } from './TemperatureField'
import { parseTemperature } from './temperature'

const NEW = '__new__'

/** Pass/fail counts from the table's Verdict column, as the backend counts. */
function tally(d: ReportEntryDraft) {
  const i = d.columns.findIndex((c) => c.trim().toLowerCase() === 'verdict')
  let pass = 0
  let fail = 0
  if (i >= 0) {
    for (const r of d.rows) {
      const v = String(r[i] ?? '').trim().toLowerCase()
      if (v.startsWith('pass')) pass++
      else if (v.startsWith('fail')) fail++
    }
  }
  return { points: d.rows.length, pass, fail }
}

export function AddToReport({ build, more, addBuild = true, disabled, onAdded, compare = true }: {
  /** Also offer "Add to comparison" (the Compare Units page's list). Off
   *  where the action row has no room for a second key. */
  compare?: boolean
  /** Called once the entries are in the report: the results are now saved. */
  onAdded?: () => void
  /** The run as it stands. Copied when the dialog opens; also read on each
   *  render to notice a new run coming in, so it must be free of effects. */
  build: () => ReportEntryDraft
  /**
   * Further entries added with it, in order, under the same note, operator
   * and DUT -- a Full Run's steps after its summary. Read when the dialog
   * opens.
   */
  more?: () => ReportEntryDraft[]
  /**
   * False when `build` only names the batch -- the dialog's subtitle and the
   * DUT it was measured on -- and the entries are `more` alone. A Test
   * Sequence adds each step on its own test's tab; its summary was a tab of
   * its own that nobody looked for.
   */
  addBuild?: boolean
  disabled?: boolean
}) {
  const [draft, setDraft] = useState<ReportEntryDraft | null>(null)
  const [extra, setExtra] = useState<ReportEntryDraft[]>([])
  const { status: ble } = useConnection()
  const [duts, setDuts] = usePersistedState<Record<string, RunDut>>(STORAGE_KEYS.reportRunDut, {})

  // The results as they stand, to notice a new run coming in.
  const now = build()
  const test = now.test
  const fp = fingerprint(now)
  const liveMac = ble?.connected ? ble.address ?? null : null
  const liveName = ble?.connected ? ble.name ?? null : null
  useEffect(() => {
    setDuts((all) => {
      const next = nextRunDut(all[test], fp, liveMac ? { mac: liveMac, name: liveName } : null)
      if (next === all[test]) return all
      const out = { ...all }
      if (next) out[test] = next
      else delete out[test]
      return out
    })
  }, [test, fp, liveMac, liveName, setDuts])

  const remembered = duts[test]?.fp === fp ? duts[test] : undefined
  const nick = useNicknames()
  const { success } = useNotify()
  const badge = usePageBadge()
  // Straight in, no dialog: the comparison is a working list, not a record,
  // and the unit is the one the run was measured on, as for a report.
  const addToComparison = () => {
    const d = build()
    const entries = addBuild ? [d, ...(more?.() ?? [])] : more?.() ?? []
    if (entries.length === 0) return
    const page = d.title.split(' · ')[0]
    comparison.add(entries.map((e) => {
      const t = tally(e)
      const mac = normMac(e.dut?.mac ?? remembered?.mac ?? liveMac) || null
      // The comparison is of figures; its list lives in the browser, where
      // the traces would be megabytes nothing there reads.
      const name = e.dut?.mac ? e.dut.name ?? null : remembered?.name ?? liveName
      return {
        ...e, spectra: undefined, settings: e.settings ?? [], note: '', operator: '',
        dut: { mac, name, nickname: mac ? nick.get(mac) ?? null : null },
        added_at: new Date().toISOString().slice(0, 19),
        summary: { points: t.points, passed: t.pass, failed: t.fail },
        source: `${page} page`,
      }
    }))
    const n = comparison.runs().length
    success(`Added to comparison · ${n} run${n === 1 ? '' : 's'} in it`)
    // Something new on Compare Units (its module id is 'compare').
    badge('info', 'compare')
  }
  return (
    <>
      <MiniAction startIcon={<PostAddIcon />} disabled={disabled} onClick={() => { setDraft(build()); setExtra(more?.() ?? []) }}>
        Add to report
      </MiniAction>
      {compare && (
        <MiniAction startIcon={<CompareIcon />} disabled={disabled} onClick={addToComparison}>
          Add to comparison
        </MiniAction>
      )}
      {draft && (
        <AddDialog draft={draft} more={extra} addDraft={addBuild} onClose={() => setDraft(null)} onAdded={onAdded}
          measuredOn={remembered && remembered.fp === fingerprint(draft) ? remembered : null} />
      )}
    </>
  )
}

function AddDialog({ draft, more, addDraft, onClose, measuredOn, onAdded }: {
  onAdded?: () => void
  draft: ReportEntryDraft
  more: ReportEntryDraft[]
  /** Whether `draft` is an entry too, or only names the batch. */
  addDraft: boolean
  onClose: () => void
  /** The DUT these results were measured on, when it is known. */
  measuredOn: RunDut | null
}) {
  const qc = useQueryClient()
  const { success } = useNotify()
  const { log } = useLog()
  const badge = usePageBadge()
  const { status: ble } = useConnection()
  const nick = useNicknames()
  const [activeId, setActiveId] = usePersistedState<string>(STORAGE_KEYS.activeReport, '')
  const [operator, setOperator] = usePersistedState<string>(STORAGE_KEYS.reportOperator, '')
  // Kept between runs: a day in the chamber is a day at one temperature.
  const [temperature, setTemperature] = usePersistedState<string>(STORAGE_KEYS.reportTemperature, '25')
  const [note, setNote] = useState('')
  const [newName, setNewName] = useState('')
  const [picked, setPicked] = useState<string | null>(null)

  const list = useQuery({ queryKey: ['reports'], queryFn: reportsApi.list })
  const products = list.data ?? []
  // The one picked here, else the last one used if it still exists, else a
  // new one (also the only choice before any report exists).
  const target = picked ?? (products.some((p) => p.id === activeId) ? activeId : products[0]?.id ?? NEW)
  const creating = target === NEW

  const liveMac = ble?.connected ? ble.address ?? null : null
  // The unit that measured the run, else the one connected now; editable.
  const [entries] = useState(() => (addDraft ? [draft, ...more] : more))
  const [units, setUnits] = useState<EntryUnit[]>(() => entries.map((e) => ({
    mac: normMac(e.dut?.mac ?? measuredOn?.mac ?? liveMac), temperature,
  })))
  // The fields above the list: what every entry has, or blank where they
  // differ. Typing there writes to all of them.
  const same = (k: keyof EntryUnit) => (units.every((u) => u[k] === units[0]?.[k]) ? units[0]?.[k] ?? '' : null)
  const macText = same('mac')
  const tempText = same('temperature')
  const setAll = (p: Partial<EntryUnit>) => setUnits((us) => us.map((u) => ({ ...u, ...p })))
  const setOne = (i: number, p: Partial<EntryUnit>) => setUnits((us) => us.map((u, j) => (j === i ? { ...u, ...p } : u)))
  const tempBad = units.some((u) => u.temperature.trim() !== '' && parseTemperature(u.temperature) == null)
  /** What is known of the unit an entry names: its device name and where the
   *  MAC came from. */
  const unitOf = (text: string, e: ReportEntryDraft | undefined) => {
    const mac = normMac(text) || null
    const own = normMac(e?.dut?.mac)
    return {
      mac,
      nickname: mac ? nick.get(mac) ?? null : null,
      name: !mac ? null : mac === own ? e?.dut?.name ?? null
        : mac === measuredOn?.mac ? measuredOn.name
          : mac === normMac(liveMac) ? ble?.name ?? null : null,
      source: !mac ? null
        : mac === own || mac === measuredOn?.mac ? 'measured on this unit'
          : mac === normMac(liveMac) ? 'the DUT connected now' : 'typed',
    }
  }
  const shared = unitOf(macText ?? '', entries[0])
  // Points and verdicts across what goes in: one entry's own, or, for a
  // batch named apart from its entries, theirs together.
  const t = addDraft ? tally(draft) : more.map(tally).reduce(
    (a, x) => ({ points: a.points + x.points, pass: a.pass + x.pass, fail: a.fail + x.fail }),
    { points: 0, pass: 0, fail: 0 },
  )

  const add = useMutation({
    mutationFn: async () => {
      const pid = creating ? (await reportsApi.create(newName.trim())).id : target
      // One after another, so the report holds them in the order given.
      for (const [i, d] of entries.entries()) {
        const u = unitOf(units[i].mac, d)
        const tempC = parseTemperature(units[i].temperature)
        await reportsApi.addEntry(pid, {
          ...d,
          note: note.trim(),
          operator: operator.trim(),
          temperature: tempC == null ? '' : String(tempC),
          dut: { mac: u.mac, name: u.name, nickname: u.nickname },
        })
      }
      return { pid, name: creating ? newName.trim() : products.find((p) => p.id === pid)?.name ?? '' }
    },
    onSuccess: ({ pid, name }) => {
      setActiveId(pid)
      void qc.invalidateQueries({ queryKey: ['reports'] })
      void qc.invalidateQueries({ queryKey: ['report', pid] })
      success(`Added to "${name}"`)
      onAdded?.()
      // Something new on Product reports (its module id is 'reports').
      badge('info', 'reports')
      log('Report', entries.length > 1
        ? `${draft.title}: ${entries.length} entries added to "${name}"`
        : `${draft.title}: ${t.points} points added to "${name}"`)
      onClose()
    },
  })

  const batch = entries.length > 1
  const canAdd = !add.isPending && !list.isLoading && !tempBad && (!creating || newName.trim() !== '')

  return (
    <ModalShell
      open
      onClose={onClose}
      title="Add to report"
      subtitle={draft.title}
      maxWidth="sm"
      footer={{
        secondary: <Button variant="outlined" color="inherit" onClick={onClose}>Cancel</Button>,
        primary: (
          <Button variant="contained" disabled={!canAdd} onClick={() => add.mutate()}
            startIcon={add.isPending ? <KeySpinner /> : <PostAddIcon />}>
            Add
          </Button>
        ),
      }}
    >
      <Stack spacing={2}>
        {/* What goes in, before where it goes: the counts are what the
            report's summary will say about this run. */}
        <Stack direction="row" spacing={2.5} sx={{ ...TEXT.label, fontVariantNumeric: 'tabular-nums' }}>
          {/* Several entries: the first is a summary with a row per entry
              after it, so its rows are counted as those. */}
          {entries.length > 1
            ? <span><b>{entries.length}</b> entries</span>
            : <span><b>{t.points}</b> point{t.points === 1 ? '' : 's'}</span>}
          {(t.pass > 0 || t.fail > 0) && (
            <>
              <Box component="span" sx={{ color: 'success.main' }}><b>{t.pass}</b> pass</Box>
              <Box component="span" sx={{ color: t.fail ? 'error.main' : 'text.secondary' }}><b>{t.fail}</b> fail</Box>
            </>
          )}
        </Stack>

        <LabeledField select label="Product" value={list.isLoading ? '' : target}
          hint={list.isError ? 'could not load the list' : undefined}
          disabled={list.isLoading} onChange={(e) => setPicked(e.target.value)}>
          {products.map((p) => (
            <MenuItem key={p.id} value={p.id}>
              {p.name}
              <Box component="span" sx={{ ...TEXT.hint, color: 'text.secondary', ml: 1 }}>
                {p.entry_count} entr{p.entry_count === 1 ? 'y' : 'ies'}
              </Box>
            </MenuItem>
          ))}
          <MenuItem value={NEW}>New product…</MenuItem>
        </LabeledField>

        {/* Kept in the layout while an existing product is picked, so
            switching to "New product" does not grow the dialog. */}
        <Box sx={{ display: creating ? 'block' : 'none' }}>
          <LabeledField label="Product name" autoFocus={creating} value={newName}
            placeholder="e.g. Sonata 2 IL rev B" onChange={(e) => setNewName(e.target.value)} />
        </Box>

        <Stack direction="row" spacing={2}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <LabeledField label="Operator" value={operator} onChange={(e) => setOperator(e.target.value)} />
          </Box>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <LabeledField label={batch ? 'DUT MAC, all tests' : 'DUT MAC'} value={macText ?? ''}
              placeholder={macText == null ? 'differs by test' : 'e.g. 80E127FAA9F9'}
              hint={macText == null ? 'see each test below'
                : shared.nickname ? `${shared.nickname}${shared.source ? ` · ${shared.source}` : ''}`
                  : shared.source ?? 'no DUT known for this run'}
              onChange={(e) => setAll({ mac: e.target.value })}
              slotProps={{ htmlInput: { style: { fontFamily: 'monospace' }, spellCheck: false } }} />
          </Box>
        </Stack>

        <Box sx={{ width: '50%', pr: 1 }}>
          <TemperatureField
            title={batch ? 'Temperature, all tests' : undefined}
            placeholder={tempText == null ? 'differs by test' : undefined}
            value={tempText ?? ''}
            onChange={(v) => { setTemperature(v); setAll({ temperature: v }) }}
          />
        </Box>

        {batch && (
          <EntryUnits
            titles={entries.map((e) => e.title)} units={units} onChange={setOne}
          />
        )}

        <LabeledField label="Note" hint="optional" multiline minRows={2} value={note}
          placeholder="What this run was for, rework, conditions"
          onChange={(e) => setNote(e.target.value)} />

        {add.isError && (
          <Typography sx={{ ...TEXT.hint, color: 'error.main' }}>
            Could not add: {(add.error as Error).message}
          </Typography>
        )}
      </Stack>
    </ModalShell>
  )
}
