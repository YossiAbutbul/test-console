/**
 * Instrument preflight.
 *
 * Tests used to start regardless of what was connected: the DUT would
 * transmit, `/instruments/measure` would return nulls, and the run finished
 * with a table of blanks and no indication why. This connects everything a
 * test needs before the first point, shows what it is doing, and — if
 * something is still missing — makes the operator decide explicitly rather
 * than discovering it in the results.
 *
 * Given the frequencies a run measures at, it also names the ones with no
 * calibrated path-loss point before the run starts. That used to be a log
 * line once the run was under way, and a two-hour sweep corrected by the
 * default figure produced a table that looked exactly like a calibrated one.
 *
 * Usage:
 *
 *   const preflight = useInstrumentPreflight(['power-sensor', 'dc-analyzer'])
 *   ...
 *   if (!(await preflight.run({ freqsMhz }))) return    // operator cancelled
 *   ...
 *   {preflight.dialog}
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'

import {
  PreflightDialog, type PreflightPathLoss, type PreflightStep, type PreflightVerb,
} from '../../components/PreflightDialog'
import { PowerSourceDialog, type PowerSourceItem } from '../../components/PowerSourceDialog'
import type { PowerSourceState } from '../../lib/powerSource'
import {
  CONNECT_TIMEOUT_MS, useInstrumentsActions, useInstrumentsState,
  type InstrumentId,
} from '../../context/InstrumentsContext'
import { usePathLoss } from '../../context/PathLossContext'

export interface PreflightRunOptions {
  /**
   * The frequencies (MHz) the run measures at. Any without a calibrated
   * path-loss point are listed for the operator to accept or cancel. Left out
   * by the manual Send paths: their card already says "uncalibrated" in
   * place, for the one frequency on screen.
   */
  freqsMhz?: number[]
  /** In place of the instruments the hook was given: a Test Sequence's,
   *  worked out again after the power source was asked (usePowerSourceGate),
   *  without waiting for the page to render with it. */
  instruments?: InstrumentId[]
}

export interface Preflight {
  /**
   * Connect everything the test needs. Resolves `true` when the test should
   * start — either every instrument came up and every frequency is
   * calibrated, or the operator chose to run anyway.
   */
  run: (opts?: PreflightRunOptions) => Promise<boolean>
  /** Why the last `run` resolved `false`, for the caller's log line. */
  cancelNote: () => string
  /** "Measure power from", asked before the run (usePowerSourceGate). The
   *  chosen values in the items' order, or null when cancelled. */
  askPower: (items: PowerSourceItem[]) => Promise<PowerSourceState[] | null>
  /** Render this somewhere in the page. */
  dialog: ReactNode
}

interface PreflightOptions {
  timeoutMs?: number
  /** Tailors the dialog's wording to what proceeding would cost. */
  verb?: PreflightVerb
}

/**
 * The instruments whose readings path loss corrects: power at the sensor, and
 * level at the analyzer. A run measuring neither (current only, or power as
 * the DUT reports it) is not asked about path loss, as it never applies it.
 */
const LOSS_BEARING: readonly InstrumentId[] = ['power-sensor', 'spectrum']

export function useInstrumentPreflight(
  required: InstrumentId[],
  { timeoutMs = CONNECT_TIMEOUT_MS, verb = 'run' }: PreflightOptions = {},
): Preflight {
  const { instruments } = useInstrumentsState()
  const { connect, setOpen, refreshStatus } = useInstrumentsActions()
  // Read through a ref: `run` must see state as it is when the operator presses
  // Run, including the refresh it performs itself, not as of its own render.
  const instrumentsRef = useRef(instruments)
  instrumentsRef.current = instruments
  // The same for the path-loss table: edited in the Connection tab while the
  // page sits mounted, and read as Run is pressed.
  const { uncalibrated, defaultDb } = usePathLoss()
  const lossRef = useRef({ uncalibrated, defaultDb })
  useEffect(() => { lossRef.current = { uncalibrated, defaultDb } })

  const [open, setOpenDialog] = useState(false)
  const [steps, setSteps] = useState<PreflightStep[]>([])
  const [pathLoss, setPathLoss] = useState<PreflightPathLoss | null>(null)
  const [busy, setBusy] = useState(false)
  // Fraction of the current instrument's timeout consumed, so a slow connect
  // reads as progressing rather than hung.
  const [elapsed, setElapsed] = useState(0)
  // Resolves the promise `run()` handed to the caller, once the operator picks.
  const decide = useRef<((proceed: boolean) => void) | null>(null)
  // True from the moment Run is pressed until the preflight has an answer.
  // Without it a second click would overwrite `decide`, leaving the first
  // promise pending forever and wedging the page with Stop disabled.
  const inFlight = useRef(false)
  // What the open decision was about, for `cancelNote`.
  const asked = useRef({ instruments: false, pathLoss: false })

  // `required` is written as a literal at every call site, so a new array
  // arrives each render; key on contents to keep `run` stable.
  const requiredKey = required.join(',')

  const settle = useCallback((proceed: boolean) => {
    setOpenDialog(false)
    inFlight.current = false
    decide.current?.(proceed)
    decide.current = null
  }, [])

  const run = useCallback(async (opts?: PreflightRunOptions): Promise<boolean> => {
    const ids = opts?.instruments ?? (requiredKey ? (requiredKey.split(',') as InstrumentId[]) : [])
    if (ids.length === 0) return true
    // A preflight is already deciding; ignore the extra press.
    if (inFlight.current) return false
    inFlight.current = true

    // Worked out before anything opens, so the dialog has its path-loss line
    // from the first frame and does not grow when the connects settle.
    const appliesLoss = ids.some((id) => LOSS_BEARING.includes(id))
    const uncal = appliesLoss && opts?.freqsMhz ? lossRef.current.uncalibrated(opts.freqsMhz) : []
    const loss = uncal.length ? { freqsMhz: uncal, defaultDb: lossRef.current.defaultDb } : null
    setPathLoss(loss)
    asked.current = { instruments: false, pathLoss: loss != null }

    // The backend owns the truth about what is connected — a session opened in
    // another tab, or before a reload, is real. Ask it before concluding that
    // anything needs connecting, otherwise a run started within the poll
    // interval reports instruments that are in fact already up.
    await refreshStatus()
    const current = () => instrumentsRef.current

    if (ids.every((id) => current()[id].status === 'connected')) {
      if (!loss) {
        inFlight.current = false
        return true
      }
      // Only the path loss to decide: no instrument list, which would be a
      // column of ticks around the one line that matters.
      setSteps([])
      setBusy(false)
      setOpenDialog(true)
      return new Promise<boolean>((resolve) => { decide.current = resolve })
    }

    setSteps(ids.map((id) => ({
      id,
      label: current()[id].label,
      state: current()[id].status === 'connected' ? 'ok' : 'pending',
    })))
    setBusy(true)
    setOpenDialog(true)

    const mark = (id: InstrumentId, patch: Partial<PreflightStep>) =>
      setSteps((arr) => arr.map((s) => (s.id === id ? { ...s, ...patch } : s)))

    // Sequential, not parallel: these are USB/VISA/serial sessions and the
    // vendor layers do not reliably tolerate concurrent opens.
    let failures = 0
    for (const id of ids) {
      if (current()[id].status === 'connected') continue

      mark(id, { state: 'connecting', failure: undefined })
      setElapsed(0)
      const startedAt = Date.now()
      const ticker = window.setInterval(
        () => setElapsed(Math.min(1, (Date.now() - startedAt) / timeoutMs)),
        100,
      )
      try {
        const outcome = await connect(id, timeoutMs)
        if (!outcome.ok) failures += 1
        mark(id, {
          state: outcome.ok ? 'ok' : 'failed',
          failure: outcome.failure,
        })
      } finally {
        window.clearInterval(ticker)
        setElapsed(0)
      }
    }

    setBusy(false)
    asked.current.instruments = failures > 0

    if (failures === 0 && !loss) {
      setOpenDialog(false)
      inFlight.current = false
      return true
    }
    // Hand the decision to the operator; `settle` resolves this.
    return new Promise<boolean>((resolve) => { decide.current = resolve })
  }, [requiredKey, connect, refreshStatus, timeoutMs])

  const cancelNote = useCallback(() => {
    const { instruments: i, pathLoss: p } = asked.current
    return i && p ? 'instruments not connected and path loss not calibrated'
      : p ? 'path loss not calibrated'
        : 'instruments not connected'
  }, [])

  // The power source question: its own dialog, before this one opens.
  const [powerItems, setPowerItems] = useState<PowerSourceItem[] | null>(null)
  const answerPower = useRef<((v: PowerSourceState[] | null) => void) | null>(null)
  const askPower = useCallback((items: PowerSourceItem[]) => {
    // A second press while it is up keeps the first question.
    if (answerPower.current) return Promise.resolve(null)
    setPowerItems(items)
    return new Promise<PowerSourceState[] | null>((resolve) => { answerPower.current = resolve })
  }, [])
  const powerAnswered = (v: PowerSourceState[] | null) => {
    setPowerItems(null)
    const resolve = answerPower.current
    answerPower.current = null
    resolve?.(v)
  }

  const dialog = (
    <>
    <PowerSourceDialog items={powerItems} onStart={powerAnswered} onCancel={() => powerAnswered(null)} />
    <PreflightDialog
      open={open}
      steps={steps}
      pathLoss={pathLoss}
      busy={busy}
      elapsed={elapsed}
      timeoutMs={timeoutMs}
      verb={verb}
      onRunAnyway={() => settle(true)}
      onCancel={() => settle(false)}
      onOpenInstruments={() => { settle(false); setOpen(true) }}
    />
    </>
  )

  return { run, cancelNote, askPower, dialog }
}
