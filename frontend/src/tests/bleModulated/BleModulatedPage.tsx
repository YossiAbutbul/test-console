import { PowerSourceFields } from '../../components/PowerSourceFields'
import {
  powerSourceOf, powerSourceValid, type PowerSourceState,
} from '../../lib/powerSource'
import { useEffect, useRef, useState } from 'react'
import { Box, Stack, Tab } from '@mui/material'
import { useMutation } from '@tanstack/react-query'
import { PageHeader } from '../../components/PageHeader'
import { LabeledField } from '../../components/LabeledField'
import { MeasurementCard } from '../../components/MeasurementCard'
import { ValidationAdornment, shouldShowValidation } from '../../components/ValidationAdornment'
import { useConnection } from '../../context/ConnectionContext'
import { useLog } from '../../context/LogContext'
import { useDutToast } from '../../context/dutToast'
import { sleep } from '../../lib/async'
import { DEFAULT_SETTLE_MS } from '../../lib/settle'
import { useInstrumentPreflight } from '../engine/useInstrumentPreflight'
import type { BleWrite } from '../../types/models'
import type { TestPageProps } from '../types'
import { useChatSource } from '../../context/ChatContext'
import { mA, statusOf } from '../../lib/chatRows'
import {
  DenseTabs, FieldGrid, LastFrameSection, MeasureOptions, PageBody, RunControls, Section,
  SegmentedChoice, SendStopControls, measuresAnything, requiredInstruments,
  type MeasureSelection,
} from '../../ui'
import { BleAutomationPanel, type AutomationControls } from '../bleCw/BleAutomationPanel'
import { BleLinkStatus } from '../ble/BleLinkStatus'
import { asFrame } from '../ble/frame'
import {
  CHANNEL_MAX, DATA_LENGTH_MAX, DATA_LENGTH_MIN, DURATION_MAX_S, DURATION_MIN_S,
  POWER_PARAM_MAX, POWER_PARAM_MIN, channelFromMhz, channelMhz, isByte, isChannel,
  isDataLength, isDuration, isPowerParam, offAirReason,
} from '../ble/radio'
import { useBleLink } from '../ble/useBleLink'
import type { MeasureResponse } from '../../api/instruments'
import { convertChannelSpec, minToneSeconds } from '../bleCw/plan'
import type { BleChannelUnit, BleCwPageTab } from '../../store/bleCwPageStore'
import {
  bleModulatedPageSnapshot, persistBleModulatedPage,
} from '../../store/bleModulatedPageStore'

/**
 * BLE modulated transmit -- test packets (HWTP_BleTxTestParams_t), the
 * modulated counterpart of the BLE CW page's tone.
 *
 *     Send   ->  (TX_POWER_GET; differs?  TX_POWER_SET -> SAVE_AND_RESET
 *                 -> relink -> TX_POWER_GET to confirm)
 *                -> TX_TEST_START -> settle -> measure
 *                -> wait out the duration -> relink
 *
 * The same radio carries our commands, so the DUT is off the link while it
 * transmits, exactly as for a tone: no Stop (kept, greyed, for the header's
 * shape), and the page waits the duration out before reconnecting. See the
 * BLE CW page and `tests/ble/useBleLink`, which this shares.
 *
 * Automation is BLE CW's sweep with packets for tones: the same panel, run
 * by the backend's BleModulated step (bleModulated/sweepTest.ts).
 *
 * Payload pattern and PHY are raw firmware enum values: their names were not
 * given with the frames, and labelling them from the BLE spec's numbering
 * would be a guess about this firmware.
 */

const DEFAULT_MEASURE: MeasureSelection = { power: true, current: true }

/** The values of the first supplied frame (12 21 06 00 16 01 01 02 14 00). */
const DEFAULTS = {
  channel: '22', power: '31', seconds: '20', dataLength: '1', payloadPattern: '1', phyType: '2',
}

const msUntil = (t: number | null): number => (t == null ? 0 : Math.max(0, t - Date.now()))
const epochNow = (): number => Date.now()

function man(): NonNullable<typeof bleModulatedPageSnapshot.manual> {
  if (!bleModulatedPageSnapshot.manual) bleModulatedPageSnapshot.manual = {}
  return bleModulatedPageSnapshot.manual
}

export function BleModulatedPage({ protocol, group, active }: TestPageProps) {
  const { log } = useLog()
  const dutToast = useDutToast()

  const [unit, setUnit] = useState<BleChannelUnit>(() => bleModulatedPageSnapshot.unit ?? 'channel')
  useEffect(() => { bleModulatedPageSnapshot.unit = unit; persistBleModulatedPage() }, [unit])

  const [channel, setChannel] = useState(() => man().channel ?? (
    unit === 'mhz' ? String(channelMhz(Number(DEFAULTS.channel))) : DEFAULTS.channel
  ))
  const [power, setPower] = useState(() => man().power ?? DEFAULTS.power)
  const [seconds, setSeconds] = useState(() => man().seconds ?? DEFAULTS.seconds)
  const [dataLength, setDataLength] = useState(() => man().dataLength ?? DEFAULTS.dataLength)
  const [payloadPattern, setPayloadPattern] = useState(() => man().payloadPattern ?? DEFAULTS.payloadPattern)
  const [phyType, setPhyType] = useState(() => man().phyType ?? DEFAULTS.phyType)
  useEffect(() => { man().channel = channel; persistBleModulatedPage() }, [channel])
  useEffect(() => { man().power = power; persistBleModulatedPage() }, [power])
  useEffect(() => { man().seconds = seconds; persistBleModulatedPage() }, [seconds])
  useEffect(() => { man().dataLength = dataLength; persistBleModulatedPage() }, [dataLength])
  useEffect(() => { man().payloadPattern = payloadPattern; persistBleModulatedPage() }, [payloadPattern])
  useEffect(() => { man().phyType = phyType; persistBleModulatedPage() }, [phyType])

  useChatSource('BLE Modulated', !!active, () => ({
    title: 'BLE Modulated automation results',
    rows: (bleModulatedPageSnapshot.automation?.results ?? []).map((r, i) => ({
      '#': i + 1,
      Channel: r.channel,
      'Freq [MHz]': r.freq_mhz,
      'Power param': r.power_param,
      'Measured [dBm]': r.measured_dbm,
      'Current [mA]': mA(r.current_a),
      'V [V]': r.voltage_v,
      Verdict: r.verdict,
      Status: statusOf(r),
    })),
  }))

  const [tab, setTab] = useState<BleCwPageTab>(() => bleModulatedPageSnapshot.tab ?? 'manual')
  useEffect(() => { bleModulatedPageSnapshot.tab = tab; persistBleModulatedPage() }, [tab])
  const [autoCtl, setAutoCtl] = useState<AutomationControls | null>(null)

  const [last, setLast] = useState<BleWrite | null>(null)
  const [measureTrigger, setMeasureTrigger] = useState(0)
  /** Resolves the Send's wait for the card's reading -- see `send`. */
  const readDone = useRef<(() => void) | null>(null)
  const [focusKey, setFocusKey] = useState<string | null>(null)
  const [measure, setMeasure] = useState<MeasureSelection>(
    () => bleModulatedPageSnapshot.manualMeasure ?? DEFAULT_MEASURE,
  )
  useEffect(() => { bleModulatedPageSnapshot.manualMeasure = measure; persistBleModulatedPage() }, [measure])
  const [powerSrc, setPowerSrc] = useState<PowerSourceState>(
    () => powerSourceOf(bleModulatedPageSnapshot.manualPowerSource),
  )
  useEffect(() => { bleModulatedPageSnapshot.manualPowerSource = powerSrc; persistBleModulatedPage() }, [powerSrc])
  const sourceOk = !measure.power || powerSourceValid(powerSrc)
  const willMeasure = measuresAnything(measure)
  const preflight = useInstrumentPreflight(requiredInstruments(measure, powerSrc.source), { verb: 'send' })

  const link = useBleLink({ onFrame: setLast, pageId: 'ble-modulated' })
  const { status: conn } = useConnection()
  const showLink = link.phase.kind !== 'idle' || !!(conn?.connected && conn.transport_ready)

  const asNum = (s: string) => (s.trim() === '' ? NaN : Number(s))
  const resolvedChannel = (() => {
    const v = asNum(channel)
    if (!Number.isFinite(v)) return null
    if (unit === 'channel') return isChannel(v) ? v : null
    return channelFromMhz(v)
  })()
  const channelValid = resolvedChannel != null
  const powerValid = isPowerParam(asNum(power))
  // As on the CW page: a burst the reading cannot land inside measures the
  // DUT back on advertising and records that as its power.
  const toneMin = willMeasure ? minToneSeconds(DEFAULT_SETTLE_MS) : DURATION_MIN_S
  const secondsValid = isDuration(asNum(seconds)) && asNum(seconds) >= toneMin
  const dataLengthValid = isDataLength(asNum(dataLength))
  const patternValid = isByte(asNum(payloadPattern))
  const phyValid = isByte(asNum(phyType))
  const canSend = channelValid && powerValid && secondsValid && dataLengthValid
    && patternValid && phyValid && sourceOk

  const channelHint = (): string => {
    if (resolvedChannel == null) return unit === 'channel' ? `0 to ${CHANNEL_MAX}` : 'MHz'
    return unit === 'channel' ? `${channelMhz(resolvedChannel)} MHz` : `ch ${resolvedChannel}`
  }

  const switchUnit = (next: BleChannelUnit) => {
    setChannel((c) => convertChannelSpec(c, unit, next))
    setUnit(next)
  }

  const send = useMutation({
    mutationFn: async () => {
      if (willMeasure && !(await preflight.run())) {
        log('DUT', 'Send cancelled: instruments not connected. Connect them, or choose Send anyway.', 'warn')
        return
      }
      const ch = resolvedChannel!
      await link.ensurePower(asNum(power))
      await link.packets({
        channel: ch,
        duration_s: asNum(seconds),
        data_length: asNum(dataLength),
        payload_pattern: asNum(payloadPattern),
        phy_type: asNum(phyType),
      })
      dutToast.sent(`BLE modulated sent · ch ${ch} · ${channelMhz(ch)} MHz · ${asNum(seconds)} s`)
      if (willMeasure) {
        const answered = new Promise<void>((resolve) => { readDone.current = resolve })
        setMeasureTrigger((n) => n + 1)
        await Promise.race([answered, sleep(msUntil(link.onAirUntil()))])
        readDone.current = null
      }
      // Held until the DUT is back, so the key cannot start a second burst
      // into a DUT that cannot hear it.
      await link.finishTone()
    },
    onError: (e: Error) => {
      log('DUT', `BLE modulated failed: ${e.message}`, 'error')
      dutToast.failed('BLE modulated', e)
    },
  })

  const onReading = (r: MeasureResponse) => {
    const offAir = offAirReason(epochNow(), link.onAirUntil(), r.t_ms)
    if (offAir) log('DUT', `BLE modulated measurement: ${offAir}`, 'warn')
    readDone.current?.()
  }

  const busy = send.isPending || link.busy
  const autoRunning = autoCtl?.running ?? false

  const focusBind = (key: string) => ({
    onFocus: () => setFocusKey(key),
    onBlur: () => setFocusKey((k) => (k === key ? null : k)),
  })
  const validation = (value: string, valid: boolean, msg: string, key: string) => ({
    error: !valid,
    ...focusBind(key),
    InputProps: {
      endAdornment: (
        <ValidationAdornment
          show={shouldShowValidation(value, valid, focusKey === key)}
          message={value.trim() === '' ? 'Enter a value' : msg}
        />
      ),
    },
  })

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', flexGrow: 1, minHeight: 0 }}>
      <PageHeader
        protocol={protocol}
        group={group}
        label="Modulated"
        status={showLink ? <BleLinkStatus phase={link.phase} power={link.power} /> : undefined}
        actions={
          <Stack direction="row" spacing={2} alignItems="center">
            {tab === 'manual' ? (
              <SendStopControls
                busy={busy || autoRunning}
                sending={send.isPending}
                stopping={false}
                canSend={canSend}
                // Off the link while it transmits -- see the note at the top.
                canStop={false}
                onSend={() => send.mutate()}
                onStop={() => {}}
              />
            ) : autoCtl ? (
              <RunControls
                running={autoCtl.running}
                canRun={autoCtl.canRun && !send.isPending}
                progress={autoCtl.progress}
                onRun={autoCtl.onRun}
                onStop={autoCtl.onStop}
                starting={autoCtl.starting}
                stopping={autoCtl.stopping}
              />
            ) : null}
          </Stack>
        }
      />

      <DenseTabs value={tab} onChange={(_, t) => setTab(t)}>
        <Tab value="manual" label="Manual" />
        <Tab value="automation" label="Automation" />
      </DenseTabs>

      {/* Both panels stay mounted, so a run keeps going on the other tab. */}
      <Box sx={{ display: tab === 'manual' ? 'block' : 'none' }}>
        <PageBody width="fluid">
          <Section
            title="Transmit"
            panel
            action={
              <SegmentedChoice
                value={unit}
                options={[
                  { value: 'channel', label: 'Channel' },
                  { value: 'mhz', label: 'MHz' },
                ]}
                onChange={switchUnit}
                disabled={busy || autoRunning}
              />
            }
          >
            <FieldGrid columns={3}>
              <LabeledField
                label={unit === 'channel' ? 'Channel' : 'Frequency'}
                hint={channelHint()} type="number" value={channel}
                inputProps={unit === 'channel' ? { min: 0, max: CHANNEL_MAX, step: 1 } : { min: 2402, max: 2480, step: 2 }}
                {...validation(
                  channel, channelValid,
                  unit === 'channel' ? `Channels are 0 to ${CHANNEL_MAX}` : '2402 to 2480 MHz, even',
                  'channel',
                )}
                onChange={(e) => setChannel(e.target.value)}
              />
              <LabeledField
                label="Power" hint="param" type="number" value={power}
                inputProps={{ min: POWER_PARAM_MIN, max: POWER_PARAM_MAX, step: 1 }}
                {...validation(power, powerValid, `Whole number, ${POWER_PARAM_MIN} to ${POWER_PARAM_MAX}`, 'power')}
                onChange={(e) => setPower(e.target.value)}
              />
              <LabeledField
                label="Duration" hint="s" type="number" value={seconds}
                inputProps={{ min: DURATION_MIN_S, max: DURATION_MAX_S, step: 1 }}
                {...validation(
                  seconds, secondsValid,
                  `Whole seconds, ${toneMin} to ${DURATION_MAX_S}${willMeasure ? ': the reading must land inside the transmission' : ''}`,
                  'seconds',
                )}
                onChange={(e) => setSeconds(e.target.value)}
              />
              <LabeledField
                label="Data length" hint="bytes" type="number" value={dataLength}
                inputProps={{ min: DATA_LENGTH_MIN, max: DATA_LENGTH_MAX, step: 1 }}
                {...validation(dataLength, dataLengthValid, `Whole number, ${DATA_LENGTH_MIN} to ${DATA_LENGTH_MAX}`, 'dataLength')}
                onChange={(e) => setDataLength(e.target.value)}
              />
              <LabeledField
                label="Payload pattern" hint="raw" type="number" value={payloadPattern}
                inputProps={{ min: 0, max: 255, step: 1 }}
                {...validation(payloadPattern, patternValid, 'Whole number, 0 to 255', 'payloadPattern')}
                onChange={(e) => setPayloadPattern(e.target.value)}
              />
              <LabeledField
                label="PHY type" hint="raw" type="number" value={phyType}
                inputProps={{ min: 0, max: 255, step: 1 }}
                {...validation(phyType, phyValid, 'Whole number, 0 to 255', 'phyType')}
                onChange={(e) => setPhyType(e.target.value)}
              />
            </FieldGrid>
          </Section>

          <Section title="Measure" panel>
            <Stack spacing={1.75}>
              <MeasureOptions value={measure} onChange={setMeasure} disabled={busy} />
              <PowerSourceFields value={powerSrc} onChange={setPowerSrc} disabled={busy || !measure.power} />
            </Stack>
          </Section>

          {willMeasure && (
            <MeasurementCard
              freqHz={resolvedChannel == null ? undefined : channelMhz(resolvedChannel) * 1e6}
              triggerId={measureTrigger}
              onResult={onReading}
              targetDbm={null}
              wants={measure}
              powerSource={powerSrc}
            />
          )}

          <LastFrameSection
            result={last ? asFrame(last) : null}
            unanswered={last != null && !last.acknowledged}
          />
        </PageBody>
      </Box>

      <Box
        sx={{
          mt: 1, flexGrow: 1, minHeight: 0, flexDirection: 'column',
          display: tab === 'automation' ? 'flex' : 'none',
          overflowY: 'auto', scrollbarGutter: 'stable', '& > *': { flexShrink: 0 },
        }}
      >
        <BleAutomationPanel
          variant="modulated"
          link={link}
          unit={unit}
          onUnitChange={switchUnit}
          blocked={send.isPending}
          onControlsChange={setAutoCtl}
        />
      </Box>

      {preflight.dialog}
    </Box>
  )
}
