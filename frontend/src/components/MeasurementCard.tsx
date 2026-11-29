import { measureSpectrumOf, powerInstrument, type PowerSourceState } from '../lib/powerSource'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Box, Button, Stack, Tooltip, Typography } from '@mui/material'
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded'
import ErrorOutlineRoundedIcon from '@mui/icons-material/ErrorOutlineRounded'
import { useMutation } from '@tanstack/react-query'
import { instrumentsApi, type MeasureResponse } from '../api/instruments'
import { useInstruments } from '../context/InstrumentsContext'
import { outsideSensorRange, sensorRangeText, useSensorRange } from '../lib/sensorRange'
import { usePathLoss } from '../context/PathLossContext'
import { describeMeasureError } from '../lib/instrumentError'
import { DASH } from '../lib/format'
import { DEFAULT_SETTLE_MS } from '../lib/settle'
import { useAppPalette } from '../context/ThemeModeContext'
import {
  ACTION_W, CONTROL_H, KeySpinner, MEASURE_ALL, Section, StatRow, StatTile, TEXT, actionSx,
  type MeasureSelection,
} from '../ui'

interface Props {
  /** Hz, used to set sensor calibration freq before reading. */
  freqHz?: number
  /** Bumped by parent to trigger an auto-measure (after Send succeeds). */
  triggerId?: number
  /** Delay before auto-measure fires, lets DUT settle. */
  settleMs?: number
  onResult?: (r: MeasureResponse) => void
  /**
   * The power we asked the DUT for, in dBm. When given, the strip adds the
   * error against it — the number a TX power test actually exists to produce.
   * Without it the operator has to subtract two readings in their head.
   */
  targetDbm?: number | null
  /** |error| at or under this is on-spec; up to twice this is marginal. */
  toleranceDb?: number
  /**
   * Which instruments this card is allowed to bring up and read.
   *
   * Defaults to both, which is what every caller wanted before the CW pages
   * let the operator turn one off. An excluded instrument is treated as absent
   * rather than merely unread: `fire` will not open a VISA session for it, and
   * its tile greys out the same as an unplugged one.
   *
   * Ignored for `staticData`, which is a record of a reading that already
   * happened — what this card is permitted to do now says nothing about it.
   */
  wants?: MeasureSelection
  /** What reads power: the sensor by default, or the spectrum analyzer at
   *  the page's own settings. Decides which instrument is connected, read
   *  and shown as "off". */
  powerSource?: PowerSourceState
  /** When set, render these values instead of fetching. Hides controls. */
  staticData?: {
    power_dbm?: number | null
    current_a?: number | null
    voltage_v?: number | null
    label?: string
    subLabel?: string
  } | null
  /** A control at the end of the heading row, after the sub-label -- Mode
   *  Sweep's "Measure CC", which belongs with the reading it switches off. */
  action?: ReactNode
}

/** Numeric part only — the unit rides in the tile's `unit` slot. */
function num(v: number | null | undefined, digits: number): string {
  if (v == null || !Number.isFinite(v)) return DASH
  return v.toFixed(digits)
}


/** Below this the supply output is off, not merely low. */
const UNPOWERED_V = 0.05

export function MeasurementCard({
  freqHz, triggerId, settleMs = DEFAULT_SETTLE_MS, onResult, staticData,
  targetDbm, toleranceDb = 1, wants = MEASURE_ALL, action, powerSource,
}: Props) {
  const powerId = powerInstrument(powerSource?.source ?? 'sensor')
  // Stable across renders while the settings are, for the callbacks below.
  const spectrumKey = JSON.stringify(measureSpectrumOf(powerSource) ?? null)
  const { instruments, connect } = useInstruments()
  const { lossAt } = usePathLoss()
  // Per-frequency: the loss of the cable run is not flat across a band, so
  // the figure that belongs to *this* reading is the one for its frequency.
  const loss = lossAt(freqHz == null ? null : freqHz / 1e6)
  const pathLossDb = loss.db
  const p = useAppPalette()
  const isStatic = staticData !== undefined
  // Pulled out as plain booleans so the effects below can depend on them.
  // `wants` is an object, and a caller passing a fresh literal each render
  // would rebuild `fire` every time; the two flags are what actually change.
  const { power: wantPower, current: wantCurrent } = wants
  // An instrument the caller excluded reads as absent, not as connected-but-
  // ignored: leaving its tile lit with a stale number would say the value
  // belongs to this send when nothing was read for it.
  const ps = isStatic
    ? staticData?.power_dbm != null
    : wantPower && instruments[powerId].status === 'connected'
  const dc = isStatic
    ? (staticData?.current_a != null || staticData?.voltage_v != null)
    : wantCurrent && instruments['dc-analyzer'].status === 'connected'
  const anyConnected = ps || dc

  // The target that was actually in force when the current reading was taken.
  // The error must be computed against this, not against the live `targetDbm`
  // prop: that one follows the Power field as it is typed, so editing it
  // recomputed the error from the previous reading against a target that was
  // never requested — the tile went out of spec without anything being measured.
  // Captured when the read is dispatched, so it survives the reply.
  const [readTargetDbm, setReadTargetDbm] = useState<number | null>(null)

  const measure = useMutation({
    // Pass the selection through: the backend reads whatever is connected, and
    // an excluded instrument that is still plugged in would otherwise be read
    // and its failure shown under a send that never asked for it.
    mutationFn: () => instrumentsApi.measure(freqHz, {
      only: { power: wantPower, current: wantCurrent },
      spectrum: JSON.parse(spectrumKey) ?? undefined,
      // The analyzer is ranged to the power asked for, as it arrives after
      // the cable; the sensor ignores it.
      expectedDbm: targetDbm != null && Number.isFinite(targetDbm) ? targetDbm - pathLossDb : null,
    }),
    onMutate: () => {
      setReadTargetDbm(targetDbm != null && Number.isFinite(targetDbm) ? targetDbm : null)
    },
    onSuccess: (r) => onResult?.(r),
  })

  const lastTrigger = useRef<number | undefined>(undefined)
  const [connecting, setConnecting] = useState(false)

  /**
   * Read, bringing the instruments up first if nothing is connected.
   *
   * Read used to sit disabled behind a separate Connect button, which made
   * the operator perform a step the app can do itself. `connect` is a no-op
   * for anything already up, so the common case costs nothing.
   */
  const fire = useCallback(async () => {
    if (!anyConnected) {
      setConnecting(true)
      try {
        // Sequential: these are USB/VISA sessions and the vendor layers do
        // not reliably tolerate concurrent opens. Only what was asked for --
        // opening a session for an instrument the operator switched off is
        // the cost they switched it off to avoid.
        if (wantPower) await connect(powerId)
        if (wantCurrent) await connect('dc-analyzer')
      } finally {
        setConnecting(false)
      }
    }
    measure.mutate()
  }, [anyConnected, connect, measure, wantPower, wantCurrent, powerId])

  // The settle timer reads through these refs rather than closing over
  // `fire`, and is cancelled only by a newer trigger or by unmount.
  //
  // It used to be the effect's cleanup, with `fire` in the effect's deps.
  // `fire` is rebuilt on most renders -- it closes over the mutation's result
  // object -- so any re-render of the card during the settle cleared the
  // timer, and the `lastTrigger` guard then skipped the read for good: the
  // strip stayed "not read yet" while the DUT was transmitting. The BLE CW
  // page hit it on every Send, because its link status and the BLE connection
  // both change during the settle; any page that re-renders then would too.
  const fireRef = useRef(fire)
  useEffect(() => { fireRef.current = fire }, [fire])
  const settleTimer = useRef<number | null>(null)

  useEffect(() => {
    if (isStatic) return
    if (!anyConnected) return
    if (triggerId === undefined || triggerId === lastTrigger.current) return
    lastTrigger.current = triggerId
    // A newer Send supersedes a read still waiting on the previous one.
    if (settleTimer.current != null) window.clearTimeout(settleTimer.current)
    settleTimer.current = window.setTimeout(() => {
      settleTimer.current = null
      void fireRef.current()
    }, settleMs)
  }, [triggerId, anyConnected, settleMs, isStatic])

  useEffect(() => () => {
    if (settleTimer.current != null) window.clearTimeout(settleTimer.current)
  }, [])

  const data = measure.data
  // Path loss is applied to the *raw* sensor reading this card fetches itself.
  // `staticData` is supplied by a caller that has already corrected it — the
  // Mode Sweep row comes from the backend, which adds path loss server-side —
  // so correcting again here counted it twice.
  const live = data?.power_dbm
  const power = isStatic
    ? staticData?.power_dbm
    : live != null && Number.isFinite(live) ? live + pathLossDb : live
  const cur = isStatic ? staticData?.current_a : data?.current_a
  const volt = isStatic ? staticData?.voltage_v : data?.voltage_v
  const power_mW = power != null && Number.isFinite(power) ? Math.pow(10, power / 10) : null
  // The raw sensor reading against the sensor's dynamic range (Power Meter
  // settings). Only for a live sensor reading: the analyzer has its own
  // range, and a static row's raw figure is not to hand.
  const [sensorRange] = useSensorRange()
  const offRange = !isStatic && powerId === 'power-sensor' ? outsideSensorRange(live, sensorRange) : null
  const cur_mA = cur != null ? cur * 1000 : null
  // The analyzer answers with its output off too, and "0.0 mA at 0.000 V" in
  // large type read as a real measurement of a DUT drawing nothing. With no
  // voltage on the output there is no current to report, so the tile says
  // why it is empty instead.
  const unpowered = volt != null && Math.abs(volt) < UNPOWERED_V

  // Show the voltage tile whenever there's a DC channel in play (live or
  // static). Power-only static rows (e.g. a mode-sweep point) stay two-up.
  const showVolt = isStatic ? staticData?.voltage_v != null : dc

  // Error against the requested power. Only meaningful once we actually have a
  // reading — before that the tile shows the target alone rather than a
  // fabricated "0.00" that reads like a passing result.
  const busy = connecting || measure.isPending
  // A failed request and a request that returned an error field are the same
  // event to the operator; only the transport differs.
  const rawError = measure.error
    ? (measure.error as Error).message
    : data?.error ?? null
  const failure = rawError ? describeMeasureError(rawError) : null

  const hasTarget = targetDbm != null && Number.isFinite(targetDbm)
  const measured = ps && power != null && Number.isFinite(power) ? power : null
  // Static rows carry a matched target/measurement pair from the caller, so
  // there is nothing to snapshot — anchor those to the prop directly.
  const errTarget = isStatic ? (hasTarget ? targetDbm : null) : readTargetDbm
  const errDb = errTarget != null && measured != null ? measured - errTarget : null
  // The Power field has moved since this reading was taken, so the error below
  // answers a question the operator is no longer asking. Say so rather than
  // silently showing a figure that looks current.
  const errStale = errDb != null && hasTarget && errTarget != null && errTarget !== targetDbm
  // No pass/fail colour on a stale figure — green here would read as "this
  // power setting is in spec" when that setting has not been measured.
  const errTone: 'ok' | 'warn' | 'bad' | undefined =
    errDb == null || errStale
      ? undefined
      : Math.abs(errDb) <= toleranceDb
        ? 'ok'
        : Math.abs(errDb) <= toleranceDb * 2
          ? 'warn'
          : 'bad'

  // A card like the ones around it (Transmit, Last frame), with its readouts
  // as a hairline strip running to the card's edges. It used to be a 12 px
  // label on the page ground above a separate bordered strip, the one block on
  // these pages that was not a card.
  //
  // Nothing in it changes size on a state change: the Read key is fixed-width
  // and keeps its label (the spinner says it is busy), and a failed read is a
  // fixed slot on the heading line plus the Measured tile's caption -- the
  // banner it used to add under the strip pushed the next card down 50 px.
  const heading = (
    <Stack direction="row" alignItems="center" spacing={1}>
      {!isStatic && (
        <Tooltip title={failure ? `${failure.title}${failure.hint ? `. ${failure.hint}` : ''}` : ''}>
          <Box
            aria-hidden={!failure}
            sx={{ display: 'flex', width: 18, color: p.data.warn, visibility: failure ? 'visible' : 'hidden' }}
          >
            <ErrorOutlineRoundedIcon sx={{ fontSize: 17 }} />
          </Box>
        </Tooltip>
      )}
      {/* State where the number came from: a corrected reading that doesn't
          say so looks like the sensor disagrees with the DUT. The correction in
          neutral ink, and "uncalibrated" in amber when this frequency is on
          the default: with the check course gone from these pages, this is
          where the page itself says the reading is not calibrated for it. */}
      {!isStatic && (pathLossDb !== 0 || !loss.calibrated) && (
        <Tooltip
          title={
            loss.calibrated
              ? 'Calibrated for this frequency'
              : 'No calibration for this frequency, so the default is used. '
                + 'Add it to the path-loss table in the Connection panel.'
          }
        >
          <Typography sx={{ ...TEXT.hint, color: 'text.secondary', cursor: 'default', whiteSpace: 'nowrap' }}>
            incl. {pathLossDb > 0 ? '+' : ''}{pathLossDb} dB path loss
            {!loss.calibrated && (
              <Box component="span" sx={{ color: 'warning.main', fontWeight: 500 }}> · uncalibrated</Box>
            )}
          </Typography>
        </Tooltip>
      )}
      {staticData?.subLabel && (
        <Typography noWrap sx={{ ...TEXT.hint, color: 'text.secondary' }}>{staticData.subLabel}</Typography>
      )}
      {action}
      {!isStatic && (
        <Typography sx={{ ...TEXT.hint, color: 'text.secondary', width: 56, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
          {data?.t_ms != null ? `${data.t_ms} ms` : ''}
        </Typography>
      )}
      {!isStatic && (
        <Tooltip
          title={connecting ? 'Connecting the instruments…' : anyConnected ? 'Re-measure' : 'Connect the instruments and read'}
        >
          <span>
            <Button
              size="small"
              variant="outlined"
              onClick={fire}
              disabled={busy}
              startIcon={busy ? <KeySpinner /> : <RefreshRoundedIcon />}
              sx={{ ...actionSx(ACTION_W.compact), height: CONTROL_H.sm }}
            >
              Read
            </Button>
          </span>
        </Tooltip>
      )}
    </Stack>
  )

  return (
    <Section title={staticData?.label ?? 'Measurement'} panel action={heading}>
      <StatRow inCard>
        {hasTarget && (
          <StatTile
            label="Target"
            value={num(targetDbm, 2)}
            unit="dBm"
            sub="requested"
          />
        )}
        <StatTile
          label={hasTarget ? 'Measured' : 'TX power'}
          // The number a TX power test exists for: it leads the strip rather
          // than reading as one of four equal cells.
          primary
          value={ps ? num(power, 2) : DASH}
          unit={ps && power != null ? 'dBm' : undefined}
          sub={
            // Static rows are history: we are not reading anything now, so the
            // live sensor's state says nothing about why a value is missing —
            // "sensor off" under a sweep row that has not run yet is just wrong.
            isStatic
              ? (power_mW != null ? `${power_mW.toFixed(2)} mW` : undefined)
              : !ps
                ? (powerId === 'spectrum' ? 'analyzer off' : 'sensor off')
                : offRange && live != null
                  // Replaces the mW line, in its place, so the card keeps its height.
                  ? `outside sensor range (${sensorRangeText(sensorRange)})`
                  : power_mW != null
                  ? `${power_mW.toFixed(2)} mW`
                  // "not read yet" after a failed read is a lie — the read
                  // happened, it just did not produce a number.
                  : failure ? failure.title : 'not read yet'
          }
          // An unread value is dimmed like every other empty readout, so a
          // bare dash in full ink does not pass for data.
          off={!ps || measured == null}
          tone={offRange ? 'warn' : undefined}
        />
        {hasTarget && (
          <StatTile
            label="Error"
            value={errDb == null ? DASH : `${errDb >= 0 ? '+' : '−'}${Math.abs(errDb).toFixed(2)}`}
            unit={errDb == null ? undefined : 'dB'}
            sub={
              errDb == null
                ? 'no reading'
                : errStale
                  ? `vs ${num(errTarget, 2)} dBm · read again`
                  : errTone === 'ok'
                    ? `within ±${toleranceDb} dB`
                    : `outside ±${toleranceDb} dB`
            }
            tone={errTone}
            off={errDb == null || errStale}
          />
        )}
        {/* Supply voltage rides along as the current's context rather than its
            own tile: it is the condition the current was drawn under, and a
            fifth tile pushed the strip into a ragged second row. */}
        <StatTile
          label="Current"
          value={dc && !unpowered ? num(cur_mA, 1) : DASH}
          unit={dc && !unpowered && cur_mA != null ? 'mA' : undefined}
          sub={
            unpowered
              ? 'supply off (0 V)'
              : showVolt && volt != null
                ? `at ${volt.toFixed(3)} V`
                : isStatic ? undefined : dc ? (failure ? 'read failed' : 'not read yet') : 'DC off'
          }
          off={!dc || cur_mA == null || unpowered}
        />
      </StatRow>
    </Section>
  )
}
