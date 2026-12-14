import { PowerSourceFields } from '../../components/PowerSourceFields'
import { SupplyVoltageField } from '../../components/SupplyVoltageField'
import {
  applySupplyVoltage, supplyVoltageOf, supplyVoltageValid, withSupplyInstrument,
  type SupplyVoltageState,
} from '../../lib/supplyVoltage'
import {
  powerSourceOf, powerSourceValid, type PowerSourceState,
} from '../../lib/powerSource'
import { useEffect, useState } from 'react'
import { Box, MenuItem, Stack, Tab } from '@mui/material'
import { useMutation } from '@tanstack/react-query'
import { PageHeader } from '../../components/PageHeader'
import { LabeledField } from '../../components/LabeledField'
import { MeasurementCard } from '../../components/MeasurementCard'
import { device } from '../../api/device'
import { useLog } from '../../context/LogContext'
import { useDutToast } from '../../context/dutToast'
import { useInstrumentPreflight } from '../engine/useInstrumentPreflight'
import {
  FieldGrid, LastFrameSection, MeasureOptions, PageBody, RunControls, Section,
  SendStopControls, measuresAnything, requiredInstruments, type MeasureSelection,
  DenseTabs,
} from '../../ui'
import type { CommandResponse } from '../../types/models'
import type { TestPageProps } from '../types'
import { useChatSource } from '../../context/ChatContext'
import { mA, statusOf } from '../../lib/chatRows'
import { AutomationPanel, type AutomationControls } from './AutomationPanel'
import { powerPageSnapshot, persistPowerPage, type PowerPageTab } from '../../store/powerPageStore'

/** What the manual tab reads back by default: everything, as it always did.
 *  The operator can drop either, or both — see `MeasureOptions`. */
const DEFAULT_MEASURE: MeasureSelection = { power: true, current: true }

export function PowerPage({ protocol, group, active }: TestPageProps) {
  const { log } = useLog()
  const dutToast = useDutToast()
  const hasBackend = protocol === 'LoRa'
  const [freqMhz, setFreqMhz] = useState(902.3)
  const [power, setPower] = useState(14)
  const [paMode, setPaMode] = useState(2)
  const [last, setLast] = useState<CommandResponse | null>(null)
  const [measureTrigger, setMeasureTrigger] = useState(0)
  const [measure, setMeasure] = useState<MeasureSelection>(
    () => powerPageSnapshot.manualMeasure ?? DEFAULT_MEASURE,
  )
  useEffect(() => { powerPageSnapshot.manualMeasure = measure; persistPowerPage() }, [measure])
  const [powerSrc, setPowerSrc] = useState<PowerSourceState>(
    () => powerSourceOf(powerPageSnapshot.manualPowerSource),
  )
  useEffect(() => { powerPageSnapshot.manualPowerSource = powerSrc; persistPowerPage() }, [powerSrc])
  const [supply, setSupply] = useState<SupplyVoltageState>(
    () => supplyVoltageOf(powerPageSnapshot.manualSupply),
  )
  useEffect(() => { powerPageSnapshot.manualSupply = supply; persistPowerPage() }, [supply])
  const sourceOk = (!measure.power || powerSourceValid(powerSrc)) && supplyVoltageValid(supply)
  const willMeasure = measuresAnything(measure)
  const preflight = useInstrumentPreflight(
    withSupplyInstrument(requiredInstruments(measure, powerSrc.source), supply), { verb: 'send' },
  )
  // The automation tab owns its run; it publishes just enough for the header
  // to render the buttons in the same slot the manual tab uses.
  const [autoCtl, setAutoCtl] = useState<AutomationControls | null>(null)
  const [tab, setTab] = useState<PowerPageTab>(() => powerPageSnapshot.tab ?? 'manual')
  useEffect(() => { powerPageSnapshot.tab = tab; persistPowerPage() }, [tab])

  // Read from the snapshot rather than from the automation tab's state: the
  // run lives inside AutomationPanel, and the snapshot is where it already
  // mirrors every row.
  useChatSource(`${protocol} CW`, !!active, () => ({
    title: `${protocol} TX CW automation results`,
    // Column names and units as the table on screen shows them, so a question
    // about "CC" is about the column the operator can see.
    rows: (powerPageSnapshot.automation?.results ?? []).map((r, i) => ({
      '#': i + 1,
      'Freq [MHz]': r.freq_mhz,
      'Set [dBm]': r.set_power_dbm,
      PA: r.pa_mode,
      'Measured [dBm]': r.measured_dbm,
      'Current [mA]': mA(r.current_a),
      'V [V]': r.voltage_v,
      Verdict: r.verdict,
      Status: statusOf(r),
    })),
  }))

  const send = useMutation({
    mutationFn: async () => {
      if (!hasBackend) {
        log('DUT', `${protocol} Power: not available for this radio yet`, 'warn')
        return null
      }
      // Connect the instruments before keying the PA, not after: the card
      // auto-measures once the command lands, and connecting a VISA session
      // takes long enough that the DUT would already be transmitting into a
      // sensor nobody was reading.
      //
      // Skipped outright when nothing is being measured. Preflight with an
      // empty list still puts a dialog in front of a transmit that needs no
      // instruments at all.
      if ((willMeasure || supply.enabled) && !(await preflight.run())) {
        log('DUT', 'Send cancelled: instruments not connected. Connect them, or choose Send anyway.', 'warn')
        return null
      }
      // Before the radio is keyed, so the tone starts at the voltage asked for.
      await applySupplyVoltage(supply, (msg) => log('DUT', msg))
      return device.loraPower({
        freq_hz: Math.round(freqMhz * 1_000_000),
        power_dbm: power,
        pa_mode: paMode,
      })
    },
    onSuccess: (r) => {
      if (!r) return
      setLast(r)
      log('DUT', `Power sent: ok=${r.ok} status=${r.status}`)
      dutToast.answered(`${protocol} CW sent · ${freqMhz} MHz · ${power} dBm`, r)
      if (r.ok && willMeasure) setMeasureTrigger((n) => n + 1)
    },
    onError: (e: Error) => {
      log('DUT', `Power failed: ${e.message}`, 'error')
      dutToast.failed(`${protocol} CW`, e)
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

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', flexGrow: 1, minHeight: 0 }}>
      <PageHeader
        protocol={protocol}
        group={group}
        label="CW"
        actions={
          // Both tabs put their primary action in the same place, so switching
          // tabs does not move Run/Send to a different part of the screen.
          tab === 'manual' ? (
            <SendStopControls
              busy={busy}
              sending={send.isPending}
              stopping={stop.isPending}
              canSend={sourceOk}
              sendDisabledReason="Spectrum analyzer settings must be positive numbers"
              onSend={() => send.mutate()}
              onStop={() => stop.mutate()}
            />
          ) : autoCtl ? (
            <RunControls
              running={autoCtl.running}
              canRun={autoCtl.canRun}
              progress={autoCtl.progress}
              onRun={autoCtl.onRun}
              onStop={autoCtl.onStop}
              starting={autoCtl.starting}
              stopping={autoCtl.stopping}
            />
          ) : null
        }
      />

      <DenseTabs
        value={tab}
        onChange={(_, v) => setTab(v)}
      >
        <Tab value="manual" label="Manual" />
        <Tab value="automation" label="Automation" />
      </DenseTabs>

      {/* Both panels stay mounted; toggle via display so switching is instant. */}
      <Box sx={{ display: tab === 'manual' ? 'block' : 'none' }}>
        <PageBody width="fluid">
          {/* Top-down: what to transmit, what went over the wire, what came
              back. The result sits last because that is where the eye lands
              after pressing Send. */}
          {/* Every field on one row: they are three short values, and stacking
              them made a tall lonely column that pushed the result off screen. */}
          <Section title="Transmit" panel>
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
            </FieldGrid>
          </Section>

          {/* What to read back after the send. Above the result rather than
              beside it, because it decides whether there is one. */}
          <Section title="Measure" panel>
            <Stack spacing={1.75}>
              <MeasureOptions value={measure} onChange={setMeasure} disabled={busy} />
              <PowerSourceFields value={powerSrc} onChange={setPowerSrc} disabled={busy || !measure.power} />
              <SupplyVoltageField value={supply} onChange={setSupply} disabled={busy} />
            </Stack>
          </Section>

          {/* The answer: what we asked for, what came out, and the error
              between them — the question this page exists to settle. Hidden
              when nothing is being measured; an empty strip of dashes reads
              as a failed read rather than one that was never asked for. */}
          {willMeasure && (
            <MeasurementCard
              freqHz={Math.round(freqMhz * 1_000_000)}
              triggerId={measureTrigger}
              targetDbm={power}
              wants={measure}
              powerSource={powerSrc}
            />
          )}

          {/* Wire detail last, and collapsed: it explains a result you have
              already read. */}
          <LastFrameSection result={last} />
        </PageBody>
      </Box>

      {/* mt 1, the same top as the Manual tab's PageBody, so switching tabs
          does not move the first card. */}
      <Box
        sx={{
          mt: 1, flexGrow: 1, minHeight: 0, flexDirection: 'column',
          display: tab === 'automation' ? 'flex' : 'none',
          // Scrolls when the cards are taller than the window, rather than
          // squeezing the Results table below its floor (ResultsFloor).
          overflowY: 'auto', scrollbarGutter: 'stable', '& > *': { flexShrink: 0 },
        }}
      >
        <AutomationPanel protocol={protocol} onControlsChange={setAutoCtl} />
      </Box>

      {preflight.dialog}
    </Box>
  )
}
