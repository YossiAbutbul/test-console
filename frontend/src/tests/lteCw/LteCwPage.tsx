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
import { Box, Stack, Tab } from '@mui/material'
import { useMutation } from '@tanstack/react-query'
import { PageHeader } from '../../components/PageHeader'
import { LabeledField } from '../../components/LabeledField'
import { MeasurementCard } from '../../components/MeasurementCard'
import { ValidationAdornment, shouldShowValidation } from '../../components/ValidationAdornment'
import { device } from '../../api/device'
import { useLog } from '../../context/LogContext'
import { useDutToast } from '../../context/dutToast'
import { uplinkFromEarfcn, uplinkFromMhz, type UplinkMatch, channelIssues, shortChannelIssue } from '../../lib/earfcn'
import { useInstrumentPreflight } from '../engine/useInstrumentPreflight'
import type { CommandResponse, LteCwRequest } from '../../types/models'
import type { TestPageProps } from '../types'
import { useChatSource } from '../../context/ChatContext'
import { mA, statusOf } from '../../lib/chatRows'
import {
  FieldGrid, LastFrameSection, LatchingKey, MeasureOptions, PageBody,
  RunControls, Section, SendStopControls, measuresAnything,
  requiredInstruments, type MeasureSelection,
  DenseTabs,
} from '../../ui'
import { BandsModal } from '../lte/BandsModal'
import { useLteBands, useLteChannelUnit, type ChannelUnit } from '../lte/channel'
import { ChannelUnitControls } from '../lte/ChannelUnitControls'
import { useLteModem, type LiveTest } from '../lte/useLteModem'
import { LteAutomationPanel, type AutomationControls } from './LteAutomationPanel'
import {
  lteCwPageSnapshot, persistLteCwPage, type LteCwPageTab,
} from '../../store/lteCwPageStore'

/**
 * LTE CW transmit — manual and automation.
 *
 * The modem is off at rest and takes ~10 s to boot, so its power is held by
 * the operator rather than bracketed around each command: leave it on and a
 * second send costs one frame instead of eleven seconds. The modem key is the
 * only thing that powers it down — neither Stop nor the end of an automation
 * run does.
 *
 *     Key on     ->  MODEM_ON
 *     Send       ->  (MODEM_ON if off) -> (ABORT_TEST if one is running)
 *                    -> TEST_RF_CW(START_TX_TEST)
 *     Stop       ->  TEST_RF_CW(ABORT_TEST)
 *     Key off    ->  MODEM_OFF
 *     Run        ->  MODEM_OFF -> MODEM_ON, then per point
 *                    START_TX_TEST -> settle -> measure -> ABORT_TEST
 *
 * A run power-cycles rather than reusing a modem that looks up: it is the one
 * place that can afford the ~10 s, and starting a sweep from a known modem is
 * worth more than starting it ten seconds sooner.
 *
 * Modem power and the live test are held by `useLteModem` at page level rather
 * than in either tab, because they describe one piece of hardware that both
 * tabs drive. A panel with its own copy would send a MODEM_ON the other tab
 * had already sent, and the modem refuses that.
 */

/** What the manual tab reads back by default: everything, as it always did.
 *  The operator can drop either, or both — see `MeasureOptions`. The
 *  automation tab is unaffected; a sweep with nothing to record is not a
 *  sweep, so it still requires both. */
const DEFAULT_MEASURE: MeasureSelection = { power: true, current: true }

/** The modem's ceiling; mirrors MAX_TX_POWER_DBM on the backend. */
const MAX_POWER_DBM = 23

/** Defaults are the values from the captured frames, so the page opens on
 *  something known to be well-formed rather than on zeros. `earfcn` and `mhz`
 *  are the same channel either way round, so switching units on a fresh page
 *  does not change what it is pointed at. */
const DEFAULTS = {
  earfcn: '18900', mhz: '1880', seconds: '200', power: '23', offset: '0',
}

/** Nested snapshot for the manual tab — auto-created on first write, so the
 *  page-level store stays one object. Mirrors `snap()` in the automation
 *  panel. */
function man(): NonNullable<typeof lteCwPageSnapshot.manual> {
  if (!lteCwPageSnapshot.manual) lteCwPageSnapshot.manual = {}
  return lteCwPageSnapshot.manual
}

export function LteCwPage({ protocol, group, active }: TestPageProps) {
  const { log } = useLog()
  const dutToast = useDutToast()
  /**
   * Whether channel inputs are read as EARFCNs or as MHz, and which bands a
   * MHz value is allowed to mean. Both are rig-wide rather than per-page — see
   * `tests/lte/channel`.
   */
  const [unit, setUnit] = useLteChannelUnit()
  const [bands, setBands] = useLteBands()
  // Read once, for the initialisers below: the field defaults depend on which
  // unit the page is coming back in, and a channel default of 18900 makes no
  // sense to a page that reopens in MHz.
  const [initialUnit] = useState<ChannelUnit>(unit)
  const [earfcn, setEarfcn] = useState(
    () => man().channel ?? (initialUnit === 'mhz' ? DEFAULTS.mhz : DEFAULTS.earfcn),
  )
  const [seconds, setSeconds] = useState(() => man().seconds ?? DEFAULTS.seconds)
  const [power, setPower] = useState(() => man().power ?? DEFAULTS.power)
  const [offset, setOffset] = useState(() => man().offset ?? DEFAULTS.offset)
  useEffect(() => { man().channel = earfcn; persistLteCwPage() }, [earfcn])
  useEffect(() => { man().seconds = seconds; persistLteCwPage() }, [seconds])
  useEffect(() => { man().power = power; persistLteCwPage() }, [power])
  useEffect(() => { man().offset = offset; persistLteCwPage() }, [offset])

  // The run lives in LteAutomationPanel; the snapshot is where it already
  // mirrors every row, so the assistant reads that rather than the panel's state.
  useChatSource('LTE CW', !!active, () => ({
    title: 'LTE CW automation results',
    rows: (lteCwPageSnapshot.automation?.results ?? []).map((r, i) => ({
      '#': i + 1,
      EARFCN: r.earfcn,
      Band: r.band,
      'Freq [MHz]': r.freq_mhz,
      'Set [dBm]': r.set_power_dbm,
      'Measured [dBm]': r.measured_dbm,
      'Current [mA]': mA(r.current_a),
      'V [V]': r.voltage_v,
      Verdict: r.verdict,
      Status: statusOf(r),
    })),
  }))
  const [last, setLast] = useState<CommandResponse | null>(null)
  const [measureTrigger, setMeasureTrigger] = useState(0)
  const [focusKey, setFocusKey] = useState<string | null>(null)
  const [measure, setMeasure] = useState<MeasureSelection>(
    () => lteCwPageSnapshot.manualMeasure ?? DEFAULT_MEASURE,
  )
  useEffect(() => { lteCwPageSnapshot.manualMeasure = measure; persistLteCwPage() }, [measure])
  const [powerSrc, setPowerSrc] = useState<PowerSourceState>(
    () => powerSourceOf(lteCwPageSnapshot.manualPowerSource),
  )
  useEffect(() => { lteCwPageSnapshot.manualPowerSource = powerSrc; persistLteCwPage() }, [powerSrc])
  const [supply, setSupply] = useState<SupplyVoltageState>(
    () => supplyVoltageOf(lteCwPageSnapshot.manualSupply),
  )
  useEffect(() => { lteCwPageSnapshot.manualSupply = supply; persistLteCwPage() }, [supply])
  const sourceOk = (!measure.power || powerSourceValid(powerSrc)) && supplyVoltageValid(supply)
  const willMeasure = measuresAnything(measure)
  const preflight = useInstrumentPreflight(
    withSupplyInstrument(requiredInstruments(measure, powerSrc.source), supply), { verb: 'send' },
  )

  const [tab, setTab] = useState<LteCwPageTab>(() => lteCwPageSnapshot.tab ?? 'manual')
  useEffect(() => { lteCwPageSnapshot.tab = tab; persistLteCwPage() }, [tab])

  const [bandsOpen, setBandsOpen] = useState(false)
  // The automation tab owns its run; it publishes just enough for the header
  // to render the buttons in the same slot the manual tab uses.
  const [autoCtl, setAutoCtl] = useState<AutomationControls | null>(null)

  // The id is this page's registry id, for the top bar's LTE TX pill.
  const modem = useLteModem({ onFrame: setLast, pageId: 'lte-cw' })

  const focusBind = (key: string) => ({
    onFocus: () => setFocusKey(key),
    onBlur: () => setFocusKey((k) => (k === key ? null : k)),
  })

  // Kept as strings so clearing a field shows empty rather than snapping to 0.
  const asNum = (s: string) => (s.trim() === '' ? NaN : Number(s))
  const isU32Int = (s: string) => {
    const v = asNum(s)
    return Number.isInteger(v) && v >= 0 && v <= 0xFFFFFFFF
  }
  const isI32Int = (s: string) => {
    const v = asNum(s)
    return Number.isInteger(v) && v >= -0x80000000 && v <= 0x7FFFFFFF
  }
  // Seconds on screen, milliseconds on the wire, so the limit is the uint32
  // ceiling divided by 1000 rather than the raw field width.
  const isSeconds = (s: string) => {
    const v = asNum(s)
    return Number.isFinite(v) && v >= 0 && Math.round(v * 1000) <= 0xFFFFFFFF
  }
  const isPower = (s: string) => {
    const v = asNum(s)
    return Number.isFinite(v) && v >= 0 && v <= MAX_POWER_DBM
  }

  const secondsValid = isSeconds(seconds)
  const offsetValid = isI32Int(offset)
  const powerValid = isPower(power)

  /**
   * The channel the field names, in whichever unit is selected.
   *
   * Both directions end at the same place — an EARFCN to transmit on and the
   * frequency to measure at — but they fail differently. An EARFCN can be in
   * no band we know; a frequency can be in no *selected* band, or in more than
   * one, and 'ambiguous' is its own answer because picking a band for the
   * operator would put the DUT on a channel they never asked for.
   */
  const resolveChannel = (text: string): UplinkMatch | 'ambiguous' | null => {
    const v = asNum(text)
    if (!Number.isFinite(v)) return null
    if (unit === 'earfcn') {
      if (!isU32Int(text)) return null
      const ch = uplinkFromEarfcn(v)
      return ch ? { ...ch, earfcn: v } : null
    }
    const hits = uplinkFromMhz(v, bands)
    if (hits.length === 0) return null
    return hits.length > 1 ? 'ambiguous' : hits[0]
  }

  const resolved = resolveChannel(earfcn)
  const channel = resolved && resolved !== 'ambiguous' ? resolved : null
  const channelValid = channel != null
  const canSend = channelValid && secondsValid && offsetValid && powerValid && sourceOk

  /** Shows the *other* unit, so the field always states what it resolved to. */
  const channelHint = (): string => {
    if (resolved === 'ambiguous') return 'in several selected bands'
    if (!channel) return unit === 'earfcn' ? 'EARFCN' : 'MHz'
    return unit === 'earfcn'
      ? `${(channel.freqHz / 1e6).toFixed(1)} MHz · Band ${channel.band}`
      : `EARFCN ${channel.earfcn} · Band ${channel.band}`
  }

  // Kept short: the message renders in a bubble that cannot escape the panel
  // it sits in, so a long one wraps into a block that covers the field above.
  // A band to keep or tick fixes it: the field's mark opens Bands.
  const bandsFix = (() => {
    const v = asNum(earfcn)
    return Number.isFinite(v)
      && channelIssues([v], unit === 'earfcn', bands).some((i) => i.kind === 'several' || i.kind === 'unselected')
  })()

  const channelError = (): string => {
    if (earfcn.trim() === '') return 'Enter a value'
    // Names the bands, so the fix (which to untick, or tick) is in the
    // message rather than left to work out.
    const v = asNum(earfcn)
    const issue = Number.isFinite(v) ? shortChannelIssue(channelIssues([v], unit === 'earfcn', bands)) : ''
    if (issue) return issue
    return unit === 'earfcn'
      ? 'Outside the known bands'
      : 'Not in the selected bands'
  }

  /**
   * Switch units, carrying the channel across.
   *
   * The manual field holds one value, so it can be converted exactly. The
   * automation rows hold range specs, and the panel rewrites those itself on
   * the same edge.
   */
  const switchUnit = (next: ChannelUnit) => {
    if (channel) {
      setEarfcn(next === 'mhz' ? String(channel.freqHz / 1e6) : String(channel.earfcn))
    }
    setUnit(next)
  }

  const req = (): LteCwRequest => ({
    earfcn: channel?.earfcn ?? NaN,
    time_ms: Math.round(asNum(seconds) * 1000),
    tx_power_dbm: asNum(power),
    offset_hz: asNum(offset),
  })

  /** How to stop a CW test once it has been started. */
  const cwTest = (params: LteCwRequest): LiveTest => ({
    label: 'CW',
    abort: () => device.lteCw({ ...params, start: false }),
    // Lets the top bar count down a manual Send; 0 has no countdown.
    durationMs: params.time_ms,
  })

  const send = useMutation({
    mutationFn: async () => {
      // Connect before keying the PA — see PowerPage.send. Skipped outright
      // when nothing is being measured: preflight with an empty list still
      // puts a dialog in front of a transmit that needs no instruments.
      if ((willMeasure || supply.enabled) && !(await preflight.run())) {
        log('DUT', 'Send cancelled: instruments not connected. Connect them, or choose Send anyway.', 'warn')
        return null
      }
      // Before the radio is keyed, so the tone starts at the voltage asked for.
      await applySupplyVoltage(supply, (msg) => log('DUT', msg))
      // Powers the modem up if it is down, and aborts whatever is already
      // running on it — the modem takes one test at a time and silently drops
      // a START that arrives while another is live.
      await modem.prepare()
      const params = req()
      const started = await device.lteCw({ ...params, start: true })
      return { started, params }
    },
    onSuccess: (r) => {
      if (!r) return
      setLast(r.started)
      log('DUT', `LTE CW start: ok=${r.started.ok} status=${r.started.status}`)
      dutToast.answered(`LTE CW sent · EARFCN ${r.params.earfcn} · ${r.params.tx_power_dbm} dBm`, r.started)
      if (!r.started.ok) return
      // Remembered so the next Send knows to abort, and so Stop aborts what is
      // actually running even if the form has been edited since.
      modem.setRunning(cwTest(r.params))
      if (willMeasure) setMeasureTrigger((n) => n + 1)
    },
    // No power-down here. The modem may well be up with the command having
    // failed; it stays up so the operator can fix the parameters and retry
    // without waiting for another boot.
    onError: (e: Error) => {
      log('DUT', `LTE CW failed: ${e.message}`, 'error')
      dutToast.failed('LTE CW', e)
    },
  })

  const stop = useMutation({
    // Falls back to the form when nothing is known to be running — Stop is a
    // safety control, so it stays useful even if our idea of the state is off.
    mutationFn: () => (modem.getRunning() ?? cwTest(req())).abort(),
    onSuccess: (r) => {
      setLast(r)
      modem.setRunning(null)
      log('DUT', `LTE CW abort: ok=${r.ok} status=${r.status}`)
      dutToast.answered('LTE CW stopped', r)
    },
    onError: (e: Error) => {
      log('DUT', `LTE stop failed: ${e.message}`, 'error')
      dutToast.failed('LTE stop', e)
    },
  })

  const busy = send.isPending || stop.isPending || modem.busy
  const autoRunning = autoCtl?.running ?? false

  // `msg` is the whole message, blank case included — the channel field's
  // reason for being invalid depends on which unit it is in.
  const validation = (value: string, valid: boolean, msg: string, key: string, action?: { label: string; onClick: () => void }) => ({
    error: !valid,
    ...focusBind(key),
    InputProps: {
      endAdornment: (
        <ValidationAdornment
          show={shouldShowValidation(value, valid, focusKey === key)}
          message={msg}
          action={action}
        />
      ),
    },
  })

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', flexGrow: 1, minHeight: 0 }}>
      <PageHeader
        protocol={protocol}
        group={group}
        label="CW"
        actions={
          <Stack direction="row" spacing={2} alignItems="center">
            {/* Modem power sits outside the tabs: it is one piece of hardware
                both tabs need, so it stays put when they switch. Locked during
                a run — pulling power mid-sweep would fail every point after. */}
            <LatchingKey
              value={modem.on}
              disabled={busy || autoRunning}
              offLabel="Modem off"
              onLabel="Modem on"
              onChange={modem.toggle}
            />
            {/* Both tabs put their primary action in the same place, so
                switching tabs does not move Run/Send across the screen. */}
            {tab === 'manual' ? (
              <SendStopControls
                busy={busy}
                sending={send.isPending}
                stopping={stop.isPending}
                canSend={canSend}
                // A powered-down modem cannot be running a test, so aborting is
                // meaningless. Cutting transmission still has a route: the
                // modem key, which is the harder stop anyway.
                canStop={modem.on}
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
            ) : null}
          </Stack>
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
          <Section
            title="Transmit"
            panel
            action={
              <Stack direction="row" alignItems="center" spacing={0.75}>
                {/* Held while any run has the rig, this page's own sweep
                    included: the unit is rig-wide, and flipping it here
                    rewrote a running sweep's rows. */}
                <ChannelUnitControls
                  unit={unit}
                  onUnitChange={switchUnit}
                  onEditBands={() => setBandsOpen(true)}
                  disabled={autoRunning}
                />
              </Stack>
            }
          >
            {/* Four across: in the default three the fourth field sat
                alone on a second row. */}
            <FieldGrid columns={4}>
              <LabeledField
                label={unit === 'earfcn' ? 'EARFCN' : 'Frequency'}
                hint={channelHint()} type="number" value={earfcn}
                {...validation(earfcn, channelValid, channelError(), 'earfcn',
                  bandsFix && !busy ? { label: 'Edit Bands', onClick: () => setBandsOpen(true) } : undefined)}
                onChange={(e) => setEarfcn(e.target.value)}
              />
              <LabeledField
                label="Power" hint="dBm" type="number" value={power}
                inputProps={{ step: 0.01, min: 0, max: MAX_POWER_DBM }}
                {...validation(power, powerValid, power.trim() === '' ? 'Enter a value' : `Allowed range: 0 to ${MAX_POWER_DBM} dBm`, 'power')}
                onChange={(e) => setPower(e.target.value)}
              />
              <LabeledField
                label="Duration" hint="s" type="number" value={seconds}
                inputProps={{ step: 0.1, min: 0 }}
                {...validation(seconds, secondsValid, seconds.trim() === '' ? 'Enter a value' : 'Seconds, 0 to 4294967 (about 49 days)', 'seconds')}
                onChange={(e) => setSeconds(e.target.value)}
              />
              <LabeledField
                label="Offset from centre" hint="Hz" type="number" value={offset}
                {...validation(offset, offsetValid, offset.trim() === '' ? 'Enter a value' : 'Whole number of Hz, within ±2.147 GHz', 'offset')}
                onChange={(e) => setOffset(e.target.value)}
              />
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

          {/* Hidden when nothing is being measured; an empty strip of dashes
              reads as a failed read rather than one never asked for. */}
          {willMeasure && (
            <MeasurementCard
              freqHz={channel?.freqHz}
              triggerId={measureTrigger}
              targetDbm={powerValid ? asNum(power) : null}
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
        <LteAutomationPanel
          modem={modem}
          unit={unit}
          bands={bands}
          // switchUnit, not setUnit: whichever toggle is used, both the
          // manual field and the automation rows carry their channels across.
          onUnitChange={switchUnit}
          onEditBands={() => setBandsOpen(true)}
          onControlsChange={setAutoCtl}
        />
      </Box>

      {modem.dialog}

      <BandsModal
        open={bandsOpen}
        onClose={() => setBandsOpen(false)}
        bands={bands}
        onSave={setBands}
      />

      {preflight.dialog}
    </Box>
  )
}
