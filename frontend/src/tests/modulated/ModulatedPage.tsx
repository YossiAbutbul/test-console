import { PowerSourceFields } from '../../components/PowerSourceFields'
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
import { AutomationPanel, type AutomationControls } from './AutomationPanel'
import { BW_OPTIONS, MODEM_FSK, MODEM_LABEL, MODEM_LORA } from './signal'
import {
  modulatedPageSnapshot, persistModulatedPage, type ModulatedPageTab,
} from '../../store/modulatedPageStore'
import type { CommandResponse } from '../../types/models'
import type { TestPageProps } from '../types'
import { useChatSource } from '../../context/ChatContext'
import { mA, statusOf } from '../../lib/chatRows'

/** What the manual tab reads back by default: everything, as it always did.
 *  The operator can drop either, or both — see `MeasureOptions`, shared with
 *  the CW pages so the two read the same. */
const DEFAULT_MEASURE: MeasureSelection = { power: true, current: true }

const MODEM = { FSK: 0, LoRa: 1 } as const
type ModemName = keyof typeof MODEM

/** Modem picker order, LoRa first as on the Automation tab. The labels come
 *  from `./signal`, the list the sweep and the CSV use, so the two tabs cannot
 *  name the options differently. */
const MODEM_ORDER = [MODEM_LORA, MODEM_FSK]

const DR_MIN = 6
const DR_MAX = 12

export function ModulatedPage({ protocol, group, active }: TestPageProps) {
  const { log } = useLog()
  const dutToast = useDutToast()
  const hasBackend = protocol === 'LoRa'
  const [modem, setModem] = useState<ModemName>('LoRa')
  const [freqMhz, setFreqMhz] = useState(902.3)
  const [bandwidth, setBandwidth] = useState(0)
  const [datarate, setDatarate] = useState(7)
  const [power, setPower] = useState(14)
  const [last, setLast] = useState<CommandResponse | null>(null)
  const [measureTrigger, setMeasureTrigger] = useState(0)
  const [measure, setMeasure] = useState<MeasureSelection>(
    () => modulatedPageSnapshot.manualMeasure ?? DEFAULT_MEASURE,
  )
  useEffect(() => { modulatedPageSnapshot.manualMeasure = measure; persistModulatedPage() }, [measure])
  const [powerSrc, setPowerSrc] = useState<PowerSourceState>(
    () => powerSourceOf(modulatedPageSnapshot.manualPowerSource),
  )
  useEffect(() => { modulatedPageSnapshot.manualPowerSource = powerSrc; persistModulatedPage() }, [powerSrc])
  const sourceOk = !measure.power || powerSourceValid(powerSrc)
  const willMeasure = measuresAnything(measure)
  const preflight = useInstrumentPreflight(requiredInstruments(measure, powerSrc.source), { verb: 'send' })
  // The automation tab owns its run; it publishes just enough for the header
  // to render the buttons in the same slot the manual tab uses.
  const [autoCtl, setAutoCtl] = useState<AutomationControls | null>(null)
  const [tab, setTab] = useState<ModulatedPageTab>(
    () => modulatedPageSnapshot.tab ?? 'manual',
  )
  useEffect(() => { modulatedPageSnapshot.tab = tab; persistModulatedPage() }, [tab])

  // The run lives in AutomationPanel; the snapshot is where it already mirrors
  // every row, so the assistant reads that rather than the panel's state.
  useChatSource(`${protocol} Modulated`, !!active, () => ({
    title: `${protocol} TX modulated automation results`,
    rows: (modulatedPageSnapshot.automation?.results ?? []).map((r, i) => ({
      '#': i + 1,
      'Freq [MHz]': r.freq_mhz,
      'Set [dBm]': r.set_power_dbm,
      Modem: r.modem,
      BW: r.bandwidth,
      DR: r.datarate,
      'Measured [dBm]': r.measured_dbm,
      'Current [mA]': mA(r.current_a),
      'V [V]': r.voltage_v,
      Verdict: r.verdict,
      Status: statusOf(r),
    })),
  }))

  useEffect(() => {
    if (modem === 'FSK' && bandwidth !== 0) setBandwidth(0)
  }, [modem, bandwidth])

  const send = useMutation({
    mutationFn: async () => {
      if (!hasBackend) {
        log('DUT', `${protocol} Modulated: not available for this radio yet`, 'warn')
        return null
      }
      // Connect before keying the PA — see PowerPage.send. Skipped outright
      // when nothing is being measured, as there.
      if (willMeasure && !(await preflight.run())) {
        log('DUT', 'Send cancelled: instruments not connected. Connect them, or choose Send anyway.', 'warn')
        return null
      }
      return device.loraModulated({
        bandwidth,
        freq_hz: Math.round(freqMhz * 1_000_000),
        power_dbm: power,
        modem: MODEM[modem],
        datarate,
      })
    },
    onSuccess: (r) => {
      if (!r) return
      setLast(r)
      log('DUT', `Modulated sent: ok=${r.ok} status=${r.status}`)
      dutToast.answered(`${protocol} modulated sent · ${freqMhz} MHz · ${power} dBm · ${modem}`, r)
      if (r.ok && willMeasure) setMeasureTrigger((n) => n + 1)
    },
    onError: (e: Error) => {
      log('DUT', `Modulated failed: ${e.message}`, 'error')
      dutToast.failed(`${protocol} modulated`, e)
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
        label="Modulated"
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

      {/* Both panels stay mounted; toggle via display so switching is instant
          and a run keeps going while the manual tab is on screen. */}
      <Box sx={{ display: tab === 'manual' ? 'block' : 'none' }}>
        <PageBody width="fluid">
          <Section title="Transmit" panel>
            <FieldGrid>
              <LabeledField
                label="Frequency"
                hint="MHz"
                type="number"
                value={freqMhz}
                onChange={(e) => setFreqMhz(Number(e.target.value))}
                inputProps={{ step: 0.1 }}
              />

              {/* Frequency, Power, then the signal: the order of the
                  Automation sweep's columns and of the CW page. */}
              <LabeledField
                label="Power"
                hint="dBm"
                type="number"
                value={power}
                onChange={(e) => setPower(Number(e.target.value))}
              />

              <LabeledField
                label="Modem"
                select
                value={modem}
                onChange={(e) => setModem(e.target.value as ModemName)}
              >
                {MODEM_ORDER.map((code) => (
                  <MenuItem key={code} value={MODEM_LABEL[code]}>{MODEM_LABEL[code]}</MenuItem>
                ))}
              </LabeledField>

              {/* A LabeledField like its neighbours, not a hand-rolled label +
                  select: the two markups put the label on a different baseline,
                  so Bandwidth sat a few pixels off from Datarate beside it. */}
              <LabeledField
                label="Bandwidth"
                select
                value={bandwidth}
                disabled={modem === 'FSK'}
                onChange={(e) => setBandwidth(Number(e.target.value))}
              >
                {BW_OPTIONS.map((bw) => (
                  <MenuItem key={bw.code} value={bw.code}>
                    {/* The label alone, as the Automation tab shows it: the
                        command code is the DUT's business, not the operator's. */}
                    {bw.label}
                  </MenuItem>
                ))}
              </LabeledField>

              <LabeledField
                label="SF"
                hint={`${DR_MIN} to ${DR_MAX}`}
                type="number"
                value={datarate}
                inputProps={{ min: DR_MIN, max: DR_MAX, step: 1 }}
                onChange={(e) => setDatarate(Number(e.target.value))}
              />
            </FieldGrid>
          </Section>

          {/* What to read back after the send, and what reads TX power —
              as on the CW pages. */}
          <Section title="Measure" panel>
            <Stack spacing={1.75}>
              <MeasureOptions value={measure} onChange={setMeasure} disabled={busy} />
              <PowerSourceFields value={powerSrc} onChange={setPowerSrc} disabled={busy || !measure.power} />
            </Stack>
          </Section>

          {/* Hidden when nothing is measured — see PowerPage. */}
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
