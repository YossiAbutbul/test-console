import { PowerSourceFields } from '../../components/PowerSourceFields'
import {
  powerSourceOf, powerSourceValid, type PowerSourceState,
} from '../../lib/powerSource'
import { usePersistedState } from '../../store/persistent'
import { STORAGE_KEYS } from '../../store/keys'
import { useState } from 'react'
import { Box, MenuItem, Stack, Typography } from '@mui/material'
import { PageHeader } from '../../components/PageHeader'
import { ValidationAdornment, shouldShowValidation } from '../../components/ValidationAdornment'
import { LabeledField } from '../../components/LabeledField'
import { MeasurementCard } from '../../components/MeasurementCard'
import { useMutation } from '@tanstack/react-query'
import { device } from '../../api/device'
import { useLog } from '../../context/LogContext'
import { useDutToast } from '../../context/dutToast'
import { useInstrumentPreflight } from '../engine/useInstrumentPreflight'
import type { CommandResponse } from '../../types/models'
import type { TestPageProps } from '../types'
import {
  FieldGrid, LastFrameSection, MeasureOptions, PageBody, Section, SendStopControls, TEXT,
  measuresAnything, requiredInstruments, type MeasureSelection,
} from '../../ui'

/** What Send reads back by default: everything, as it always did. The
 *  operator can drop either, or both, as on the CW page -- and only the
 *  instruments for what is ticked are asked for. */
const DEFAULT_MEASURE: MeasureSelection = { power: true, current: true }

export function CwDebugPage({ protocol, group }: TestPageProps) {
  const { log } = useLog()
  const dutToast = useDutToast()
  const hasBackend = protocol === 'LoRa'
  const [freqMhz, setFreqMhz] = useState(902.3)
  const [power, setPower] = useState(14)
  // Kept as strings so clearing the field shows empty (not auto-0).
  const [duty, setDuty] = useState('1')
  const [hp, setHp] = useState('7')
  const [paMode, setPaMode] = useState(0)
  const [last, setLast] = useState<CommandResponse | null>(null)
  const [measureTrigger, setMeasureTrigger] = useState(0)
  const [measure, setMeasure] = useState<MeasureSelection>(DEFAULT_MEASURE)
  const [savedSrc, setPowerSrc] = usePersistedState<Partial<PowerSourceState>>(STORAGE_KEYS.cwDebugPowerSource, {})
  const powerSrc = powerSourceOf(savedSrc)
  const sourceOk = !measure.power || powerSourceValid(powerSrc)
  const willMeasure = measuresAnything(measure)
  const preflight = useInstrumentPreflight(requiredInstruments(measure, powerSrc.source), { verb: 'send' })
  // Display only: a Send the preflight called off. It returns no error, so
  // without this the page showed nothing and the reason was only in the log.
  const [cancelled, setCancelled] = useState(false)

  // PA duty cycle and HP max are valid only in 1..7 (0 doesn't work on the DUT).
  const inRange = (v: number) => Number.isInteger(v) && v >= 1 && v <= 7
  const inRangeStr = (s: string) => s.trim() !== '' && inRange(Number(s))
  const dutyValid = inRangeStr(duty)
  const hpValid = inRangeStr(hp)
  // Track which field is focused so an empty field doesn't nag while editing.
  const [focusKey, setFocusKey] = useState<string | null>(null)
  const focusBind = (key: string) => ({
    onFocus: () => setFocusKey(key),
    onBlur: () => setFocusKey((k) => (k === key ? null : k)),
  })

  const send = useMutation({
    onMutate: () => setCancelled(false),
    mutationFn: async () => {
      if (!hasBackend) {
        log('DUT', `${protocol} Debug: not available for this radio yet`, 'warn')
        return null
      }
      // Connect before keying the PA — see PowerPage.send. Skipped when
      // nothing is measured, for the same reason it is there.
      if (willMeasure && !(await preflight.run())) {
        log('DUT', 'Send cancelled: instruments not connected. Connect them, or choose Send anyway.', 'warn')
        setCancelled(true)
        return null
      }
      return device.loraCw({ freq_hz: Math.round(freqMhz * 1_000_000), power_dbm: power, pa_duty_cycle: Number(duty), hp_max: Number(hp), pa_mode: paMode })
    },
    onSuccess: (r) => {
      if (!r) return
      setLast(r)
      log('DUT', `CW sent: ok=${r.ok} status=${r.status}`)
      dutToast.answered(`CW debug sent · ${freqMhz} MHz · ${power} dBm`, r)
      if (r.ok && willMeasure) setMeasureTrigger((n) => n + 1)
    },
    onError: (e: Error) => {
      log('DUT', `CW failed: ${e.message}`, 'error')
      dutToast.failed('CW debug', e)
    },
  })

  const stop = useMutation({
    mutationFn: () => {
      if (!hasBackend) return Promise.resolve(null)
      return device.stop()
    },
    onSuccess: (r) => {
      if (!r) return
      setLast(r)
      log('DUT', `Stop sent: ok=${r.ok} status=${r.status}`)
      dutToast.answered('Stop sent', r)
    },
    onError: (e: Error) => {
      log('DUT', `Stop failed: ${e.message}`, 'error')
      dutToast.failed('Stop', e)
    },
  })

  const busy = send.isPending || stop.isPending

  // The latest Send/Stop outcome that did not go through, said on the page as
  // well as in the log. Whichever was pressed last wins.
  const lastFailed = send.submittedAt >= stop.submittedAt ? send : stop
  const outcome = lastFailed.error
    ? { text: `failed · ${lastFailed.error.message}`, color: 'error.main' }
    : cancelled && !send.isPending
      ? { text: 'cancelled · instruments not ready', color: 'text.secondary' }
      : null

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', flexGrow: 1, minHeight: 0 }}>
      <PageHeader
        protocol={protocol}
        group={group}
        label="Debug"
        actions={
          <SendStopControls
            busy={busy}
            sending={send.isPending}
            stopping={stop.isPending}
            canSend={dutyValid && hpValid && sourceOk}
            sendDisabledReason={!sourceOk ? 'Spectrum analyzer settings must be positive numbers' : 'PA duty cycle and HP max must be 1 to 7'}
            onSend={() => send.mutate()}
            onStop={() => stop.mutate()}
          />
        }
      />

      <PageBody width="fluid">
        <Section
          title="Transmit"
          panel
          // In the heading row, which is there anyway, so the line costs no
          // height and nothing under it moves when it appears.
          action={
            <Typography
              role="status"
              title={outcome?.text}
              sx={{
                ...TEXT.hint, fontWeight: 600, color: outcome?.color,
                minWidth: 0, maxWidth: '60%',
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              }}
            >
              {outcome?.text}
            </Typography>
          }
        >
          {/* Radio settings first, PA trims after, so the second row is the
              pair that belongs together rather than a ragged leftover. */}
          <FieldGrid>
            <LabeledField label="Frequency" hint="MHz" type="number" value={freqMhz}
              onChange={(e) => setFreqMhz(Number(e.target.value))}
              inputProps={{ step: 0.1 }} />
            <LabeledField label="Power" hint="dBm" type="number" value={power}
              onChange={(e) => setPower(Number(e.target.value))} />
            <LabeledField
              label="PA mode"
              select
              value={paMode}
              onChange={(e) => setPaMode(Number(e.target.value))}
            >
              <MenuItem value={2}>Auto</MenuItem>
              <MenuItem value={1}>On</MenuItem>
              <MenuItem value={0}>Off</MenuItem>
            </LabeledField>
            <LabeledField label="PA duty cycle" hint="1 to 7" type="number" value={duty}
              inputProps={{ min: 1, max: 7 }}
              error={!dutyValid}
              {...focusBind('duty')}
              InputProps={{ endAdornment: <ValidationAdornment show={shouldShowValidation(duty, dutyValid, focusKey === 'duty')} message={duty.trim() === '' ? 'Enter a value' : 'Allowed range: 1 to 7'} /> }}
              onChange={(e) => setDuty(e.target.value)} />
            <LabeledField label="HP max" hint="1 to 7" type="number" value={hp}
              inputProps={{ min: 1, max: 7 }}
              error={!hpValid}
              {...focusBind('hp')}
              InputProps={{ endAdornment: <ValidationAdornment show={shouldShowValidation(hp, hpValid, focusKey === 'hp')} message={hp.trim() === '' ? 'Enter a value' : 'Allowed range: 1 to 7'} /> }}
              onChange={(e) => setHp(e.target.value)} />
          </FieldGrid>
        </Section>

        {/* What to read back after the send, as on the CW page. */}
        <Section title="Measure" panel>
          <Stack spacing={1.75}>
            <MeasureOptions value={measure} onChange={setMeasure} disabled={busy} />
            <PowerSourceFields value={powerSrc} onChange={setPowerSrc} disabled={busy || !measure.power} />
          </Stack>
        </Section>

        {/* Hidden when nothing is measured: a strip of dashes reads as a
            failed read rather than one that was never asked for. */}
        {willMeasure && (
          <MeasurementCard
            freqHz={Math.round(freqMhz * 1_000_000)}
            triggerId={measureTrigger}
            targetDbm={power}
            wants={measure}
            powerSource={powerSrc}
          />
        )}

        <LastFrameSection result={last} />
      </PageBody>

      {preflight.dialog}
    </Box>
  )
}
