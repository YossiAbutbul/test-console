/**
 * An Occupied BW step's settings, edited in place: its LoRa signals (Sweep
 * tab) and what judges and captures them (Measure tab), in the compact Sweep
 * card every step editor uses.
 *
 * The OBW page's panel has no editor mode -- its limits sit beside a live
 * trace -- so this lays the same fields out in a step's one row: the limit
 * profile and its figures, and the analyzer's capture behind a key, through
 * the page's own dialog (`ObwAnalyzerModal`). The limit fields mirror
 * `LimitsFields` in loraObw/ObwPanel.tsx; keep the two in step.
 */
import { useState } from 'react'
import { Box, IconButton, MenuItem, TextField, Tooltip } from '@mui/material'
import TuneIcon from '@mui/icons-material/TuneRounded'
import { LabeledField } from '../../components/LabeledField'
import { parseRangeSpec } from '../../lib/numericList'
import { selectOnFocus } from '../../lib/selectOnFocus'
import { isBadLimit } from '../../lib/verdict'
import type { ObwLimitSettings, ObwSweepRow } from '../../store/obwPageStore'
import { setStepSetting, type FullRunStep } from '../../store/fullRunStore'
import { NumberField } from '../../ui/NumberField'
import { ColHead, SettleField, SweepCard, SweepRowShell } from '../engine/AutomationKit'
import { CELL_SX, useAddRowFocus } from '../engine/automationLayout'
import { ObwAnalyzerModal } from '../loraObw/ObwAnalyzerModal'
import { PROFILE_LABEL } from '../loraObw/limits'
import { DEFAULT_POWER, DEFAULT_ROW, obwTest, rowPoints, sfValid, type ObwRaw } from '../loraObw/sweepTest'
import { BW_OPTIONS, SF_MAX, SF_MIN } from '../modulated/signal'

// As the OBW page's sweep: Freq, Power, BW, SF, count, Remove.
const COLS = '20px minmax(140px, 2fr) minmax(104px, 1fr) 112px 92px 64px 32px'
const MIN_TABLE_W = 640

/** Each profile's figures, in the page's order (ObwPanel LimitsFields). */
const FIELDS: Record<ObwLimitSettings['profile'], Array<[keyof ObwLimitSettings, string, string]>> = {
  fcc: [['fccHopMaxKhz', '20 dB BW max', 'kHz · 125/250'], ['fccDtsMinKhz', '6 dB BW min', 'kHz · 500']],
  etsi: [
    ['etsiOcwKhz', 'Operating channel', 'kHz · blank = LoRa BW'],
    ['etsiLoMhz', 'Sub-band low', 'MHz · blank = auto'], ['etsiHiMhz', 'Sub-band high', 'MHz'],
  ],
  custom: [
    ['customPercent', 'OBW', '% of power'], ['customObwMinKhz', 'OBW min', 'kHz'], ['customObwMaxKhz', 'OBW max', 'kHz'],
    ['customXdb', 'x', 'dB below peak'], ['customXdbMinKhz', 'x dB BW min', 'kHz'], ['customXdbMaxKhz', 'x dB BW max', 'kHz'],
  ],
  none: [],
}

export function ObwStepEditor({ step, view, onChange }: {
  step: FullRunStep
  view: 'sweep' | 'measure'
  onChange: () => void
}) {
  const raw = step.settings as ObwRaw
  const [, setBump] = useState(0)
  const s = obwTest.resolve(raw)
  const plan = obwTest.plan(s)
  const addFocus = useAddRowFocus(s.rows.length)
  const [analyzerOpen, setAnalyzerOpen] = useState(false)

  const write = <K extends keyof ObwRaw>(key: K, value: ObwRaw[K]) => {
    setStepSetting(step, key, value)
    setBump((n) => n + 1)
    onChange()
  }
  const setRows = (rows: ObwSweepRow[]) => write('rows', rows)
  const updateRow = (i: number, patch: Partial<ObwSweepRow>) => setRows(s.rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))

  if (view === 'measure') {
    const l = s.limits
    const set = (patch: Partial<ObwLimitSettings>) => write('limits', { ...l, ...patch })
    return (
      <>
        {/* One row: the profile, its figures, the capture key. The grid keeps
            seven tracks whatever the profile, so changing it moves nothing. */}
        <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: 'minmax(150px, 1.2fr) repeat(6, minmax(96px, 1fr)) auto', alignItems: 'end' }}>
          <LabeledField
            select label="Limits" value={l.profile}
            onChange={(e) => set({ profile: e.target.value as ObwLimitSettings['profile'] })}
          >
            {(['fcc', 'etsi', 'custom', 'none'] as const).map((p) => <MenuItem key={p} value={p}>{PROFILE_LABEL[p]}</MenuItem>)}
          </LabeledField>
          {Array.from({ length: 6 }, (_, k) => {
            const f = FIELDS[l.profile][k]
            if (!f) return <Box key={k} />
            const [key, label, hint] = f
            return (
              <LabeledField
                key={key} label={label} hint={hint} value={l[key] as string} placeholder="none"
                error={isBadLimit(l[key] as string)}
                onChange={(e) => set({ [key]: e.target.value } as Partial<ObwLimitSettings>)}
                onFocus={selectOnFocus}
              />
            )
          })}
          <Tooltip title="Analyzer settings">
            <IconButton size="small" aria-label="Analyzer settings" onClick={() => setAnalyzerOpen(true)} sx={{ mb: 0.25 }}>
              <TuneIcon sx={{ fontSize: 18 }} />
            </IconButton>
          </Tooltip>
        </Box>
        <ObwAnalyzerModal
          open={analyzerOpen} onClose={() => setAnalyzerOpen(false)}
          capture={s.capture} onSave={(c) => write('capture', c)} etsi={l.profile === 'etsi'}
        />
      </>
    )
  }

  return (
    <SweepCard
      compact
      running={false}
      totalPoints={plan.length}
      completedPoints={0}
      plannedRunMs={0}
      controls={(
        <SettleField
          value={s.settleMs}
          onChange={(u) => write('settleMs', typeof u === 'function' ? u(s.settleMs) : u)}
          disabled={false}
        />
      )}
      onAdd={() => {
        addFocus.request(s.rows.length)
        setRows([...s.rows, { ...(s.rows[s.rows.length - 1] ?? DEFAULT_ROW), freq: '' }])
      }}
      cols={COLS}
      minTableW={MIN_TABLE_W}
      heads={<>
        <ColHead label="Freq" hint="MHz" />
        <ColHead label="Power" hint="dBm" />
        <ColHead label="Bandwidth" />
        <ColHead label="SF" hint={`${SF_MIN} to ${SF_MAX}`} />
      </>}
      bodyRef={addFocus.bodyRef}
      syntaxHint=""
      syntaxLine=""
      estimate={null}
    >
      {s.rows.map((r, i) => {
        const badFreq = r.freq.trim() !== '' && parseRangeSpec(r.freq).filter((f) => f > 0).length === 0
        const badPower = r.power.trim() !== '' && parseRangeSpec(r.power, Number(DEFAULT_POWER)).length === 0
        return (
          <SweepRowShell
            key={i} index={i} cols={COLS} points={rowPoints(r, s).length}
            onRemove={() => setRows(s.rows.filter((_, j) => j !== i))} disabled={false}
          >
            <TextField
              size="small" sx={CELL_SX} value={r.freq} placeholder="915 or 902.3,915" error={badFreq}
              inputRef={addFocus.inputRef(i)} onFocus={selectOnFocus}
              onChange={(e) => updateRow(i, { freq: e.target.value })}
            />
            <TextField
              size="small" sx={CELL_SX} value={r.power} placeholder="14" error={badPower} onFocus={selectOnFocus}
              onChange={(e) => updateRow(i, { power: e.target.value })}
            />
            <TextField
              size="small" select sx={CELL_SX} value={r.bandwidth}
              onChange={(e) => updateRow(i, { bandwidth: Number(e.target.value) })}
            >
              {BW_OPTIONS.map((bw) => <MenuItem key={bw.code} value={bw.code}>{bw.label}</MenuItem>)}
            </TextField>
            <NumberField
              size="small" sx={CELL_SX} value={r.datarate} error={!sfValid(r)}
              onChange={(e) => updateRow(i, { datarate: Math.round(Number(e.target.value) || 0) })}
              inputProps={{ min: SF_MIN, max: SF_MAX, step: 1 }}
            />
          </SweepRowShell>
        )
      })}
    </SweepCard>
  )
}

