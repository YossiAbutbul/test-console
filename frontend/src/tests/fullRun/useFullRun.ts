/**
 * The Test Sequence's run half: preflight, the start, the re-cable prompt,
 * Stop, and the top bar's pill. The page owns the plan; this owns a run of it.
 *
 * The run itself is the backend's (backend/sequence/runner.py): this sends
 * each step's points as its test plans them (`SweepTest.wire`), then polls.
 * A closed or reloaded tab does not end it -- the next mount polls once,
 * finds it running and picks it back up, rows and prompt included -- and the
 * backend refuses any other run, or a manual DUT command, while it goes.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { usePathLoss } from '../../context/PathLossContext'
import { useNotify } from '../../context/NotifyContext'
import { recalledRunStart, rememberRunStart } from '../../lib/runMemo'
import { POLL_IDLE_MS, POLL_RUNNING_MS } from '../../lib/useRunStatus'
import { usePublishLiveOutput } from '../../context/liveOutput'
import type { InstrumentId } from '../../context/InstrumentsContext'
import {
  sequenceApi, type SequenceDut, type SequenceStatus, type SequenceStepIn, type SequenceStepOutcome,
} from '../../api/sequence'
import type { FullRunStep, StepResult } from '../../store/fullRunStore'
import type { PathLossTable } from '../../lib/pathLoss'
import { useBleLink } from '../ble/useBleLink'
import { useLteModem } from '../lte/useLteModem'
import { useRunReporter } from '../engine/useRunReporter'
import { useInstrumentPreflight } from '../engine/useInstrumentPreflight'
import { powerSourceOfResolved, wireStep, writePowerSource, type SetupId } from '../engine/sweepTest'
import { suiteTest } from './catalog'
import { DEFAULT_SETUPS, knownSetup, unwirePathLoss, wirePathLoss } from './setups'
import { stepVerdict, type ContinueFrom, type StepOutcome } from './suiteVerdict'

export const FULL_RUN_ID = 'full-run'

/** The step id a sweep page's own run goes by (`useAutomationRun`'s live id). */
const PAGE_RUN_PREFIX = 'run:'


/** The open re-cable prompt. */
export interface RecablePrompt {
  /** The step it is for, and its place among the steps that run. */
  uid: string
  index: number
  from: SetupId | null
  to: SetupId
  /** The path loss the backend will correct the steps on `to` by, when it
   *  said; else the page's own table for that setup. */
  pathLoss: PathLossTable | null
  answer: (ok: boolean) => void
}

/** One test run by itself, the other steps' results kept: all of it, or only
 *  `points` (by index), each replacing its row in `kept`. */
export interface Rerun {
  uid: string
  points?: number[]
  kept?: { rows: unknown[]; ms: number; dut?: SequenceDut | null }
}

/** Where the step in flight is. */
export interface LiveStep {
  uid: string
  /** Its place among the steps that run (switched-off ones are not). */
  index: number
  /** Points finished, of planned. */
  done: number
  total: number
}

interface Options {
  steps: FullRunStep[]
  bench: SetupId | null
  /** Each setup's path loss as the run will use it; a setup missing here is
   *  not calibrated, and a step on it does not start (the page blocks Run). */
  setupLoss: Partial<Record<SetupId, PathLossTable>>
  onBench: (s: SetupId) => void
  /** A step's result, as it lands -- and its rows while it is running. */
  onResult: (uid: string, r: StepResult) => void
  /** Called as a run starts (or is picked back up), to clear the last run's
   *  results; `continued` when it continues them, which it keeps, and
   *  `partial` when it is one test's rerun, which leaves the others' alone. */
  onStart: (how?: { continued?: boolean; partial?: boolean }) => void
  /** A step's settings were written here (its power source, chosen as Run
   *  was pressed): for the page to save and show them. */
  onSettingsEdited?: () => void
}

/** A step's outcome as the page's tables read it. A step still running is
 *  judged on what it has so far. */
function outcomeOf(o: SequenceStepOutcome): StepOutcome {
  const tally = { pass: o.passed, fail: o.failed, errors: o.errors, measured: o.measured }
  return {
    verdict: o.verdict === 'running' ? stepVerdict(tally) : o.verdict,
    pass: o.passed, fail: o.failed, measured: o.measured, planned: o.planned, errors: o.errors, ms: o.ms,
    ...(o.message ? { message: o.message } : {}),
  }
}

export function useFullRun({ steps, bench, setupLoss, onBench, onResult, onStart, onSettingsEdited }: Options) {
  const { points: lossPoints, defaultDb } = usePathLoss()
  const reporter = useRunReporter('Test Sequence', 'Automation', 'steps')
  const notify = useNotify()
  // For the steps' editors, which send manual commands through them; a run
  // does not -- the backend drives the radios itself.
  const link = useBleLink({ pageId: FULL_RUN_ID })
  const modem = useLteModem({ pageId: FULL_RUN_ID })

  const [polled, setStatus] = useState<SequenceStatus | null>(null)
  // A sweep page's run is a one-step sequence on the same runner, its step
  // named after the page ("run:power"): that one is the page's to show, not
  // this one's -- here it only holds the rig, and the Run key says so.
  const status = polled && !polled.steps.some((o) => o.uid.startsWith(PAGE_RUN_PREFIX)) ? polled : null
  const running = status?.state === 'running'

  // Every instrument any step reads, connected once before the first step
  // rather than step by step: a preflight dialog half-way through an
  // unattended run would hold the bench until someone came back.
  const instruments = useMemo(() => {
    const set = new Set<InstrumentId>()
    for (const s of steps) {
      if (s.enabled === false) continue
      const t = suiteTest(s.testId)
      if (t) for (const id of t.instruments(t.resolve(s.settings))) set.add(id)
    }
    return [...set]
  }, [steps])
  const preflight = useInstrumentPreflight(instruments)

  const live: LiveStep | null = running && status?.current ? { ...status.current } : null
  const runCount = status?.steps.length ?? 0
  usePublishLiveOutput(`run:${FULL_RUN_ID}`, running && live ? {
    kind: 'run',
    label: 'Run',
    detail: `Sequence ${live.index + 1}/${runCount}`,
    pageId: FULL_RUN_ID,
  } : null)

  // The latest of everything the run reads, so the callbacks keep one identity.
  const latest = useRef({ steps, bench, setupLoss, onBench, onResult, onStart, onSettingsEdited, lossPoints, defaultDb, preflight })
  useEffect(() => {
    latest.current = { steps, bench, setupLoss, onBench, onResult, onStart, onSettingsEdited, lossPoints, defaultDb, preflight }
  })

  /**
   * What this page has taken from the run it watches: each step's rows, the
   * last note it logged, the last outcome it published. Null when it watches
   * none -- a run that ended before this page mounted is not reported again.
   */
  const watch = useRef<{
    /** The run's start, which tells one run from the next. */
    startedAt: number | null
    rows: Map<string, unknown[]>
    /** Rows replaced by a rerun, as of the last fetch: when the backend's
     *  count moves on, the table is read again from the top. */
    replaced: Map<string, number>
    fetching: Set<string>
    published: Map<string, string>
    noteSeq: number
  } | null>(null)
  const prevState = useRef<string | null>(null)

  const watchRun = (startedAt: number | null, noteSeq: number) => {
    watch.current = { startedAt, rows: new Map(), replaced: new Map(), fetching: new Set(), published: new Map(), noteSeq }
  }

  const poll = useCallback(async () => {
    try { setStatus(await sequenceApi.status()) } catch { /* backend down: keep the last */ }
  }, [])
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the first poll lands on mount, to re-attach a run
  useEffect(() => { void poll() }, [poll])
  useEffect(() => {
    const id = window.setInterval(() => { void poll() }, running ? POLL_RUNNING_MS : POLL_IDLE_MS)
    return () => window.clearInterval(id)
  }, [running, poll])

  // Each status: adopt a run found going, log its new notes, copy its rows
  // into the steps' results, follow the bench, and report its end once.
  useEffect(() => {
    // The run this page was following is gone: the backend restarted (every
    // backend change needs one) or crashed, and now reports another run or
    // none. Said so as a failure, rather than the page quietly going idle.
    const lost = () => {
      reporter.failed('the sequence was lost: the backend restarted or no longer has it. '
        + 'The results shown are the ones measured before that.')
      watch.current = null
      prevState.current = null
      rememberRunStart(FULL_RUN_ID, null)
    }
    if (!status) {
      if (polled && watch.current && prevState.current === 'running') lost()
      return
    }
    const L = latest.current
    const from = prevState.current
    prevState.current = status.state

    if (status.state === 'running' && watch.current?.startedAt !== status.started_at) {
      // Started from another tab, or before this one reloaded: picked up as
      // it is now, without replaying the notes that tab already logged.
      watchRun(status.started_at, status.notes.at(-1)?.seq ?? 0)
      rememberRunStart(FULL_RUN_ID, status.started_at)
      L.onStart({ partial: status.partial })
      reporter.started(status.steps.length)
    } else if (watch.current && from === 'running' && watch.current.startedAt !== status.started_at) {
      lost()
      return
    } else if (!watch.current && status.state !== 'running' && status.started_at != null
      && recalledRunStart(FULL_RUN_ID) === status.started_at) {
      // The sequence ended while the page was closed. Its steps' rows are
      // fetched again from the first, so each step's table is the whole
      // step and not the part last seen. Once: the memo is dropped, and the
      // rows are kept in the page's results from then on.
      watchRun(status.started_at, status.notes.at(-1)?.seq ?? 0)
      rememberRunStart(FULL_RUN_ID, null)
      reporter.note(`The sequence ended while this page was closed (${status.state === 'done' ? 'finished' : status.state}). Loading its results.`)
      notify.info('A Test Sequence ended while this page was closed')
    }
    const w = watch.current
    if (!w || w.startedAt !== status.started_at) return

    for (const n of status.notes) {
      if (n.seq <= w.noteSeq) continue
      w.noteSeq = n.seq
      reporter.note(n.message, n.level)
    }
    const benchNow = knownSetup(status.bench)
    if (benchNow && benchNow !== L.bench) L.onBench(benchNow)

    for (const o of status.steps) {
      if (o.verdict === 'not-run') continue
      const replaced = o.replaced ?? 0
      const stale = replaced !== (w.replaced.get(o.uid) ?? 0)
      const have = stale ? [] : w.rows.get(o.uid) ?? []
      const publish = (rows: unknown[]) => {
        const key = `${o.verdict}:${o.measured}:${o.ms}:${rows.length}:${replaced}`
        if (w.published.get(o.uid) === key) return
        w.published.set(o.uid, key)
        latest.current.onResult(o.uid, { outcome: outcomeOf(o), rows, dut: o.dut ?? null })
      }
      if (!stale && o.measured <= have.length) { publish(have); continue }
      if (w.fetching.has(o.uid)) continue
      w.fetching.add(o.uid)
      sequenceApi.rows(o.uid, have.length)
        .then((more) => {
          if (watch.current !== w) return
          const rows = [...have, ...more]
          w.rows.set(o.uid, rows)
          w.replaced.set(o.uid, replaced)
          publish(rows)
        })
        .catch(() => { /* the next poll tries again */ })
        .finally(() => w.fetching.delete(o.uid))
    }

    if (from === 'running' && status.state !== 'running') {
      const ran = status.steps.filter((o) => o.verdict !== 'not-run')
      const judged = ran.filter((o) => o.verdict === 'pass' || o.verdict === 'fail')
      const summary = {
        completed: ran.length,
        total: status.steps.length,
        errors: ran.filter((o) => o.verdict === 'error').length,
        verdicts: {
          pass: judged.filter((o) => o.verdict === 'pass').length,
          fail: judged.filter((o) => o.verdict === 'fail').length,
          total: judged.length,
        },
      }
      if (status.state === 'error') reporter.failed(status.error ?? 'a step could not go on')
      else if (status.state === 'cancelled') reporter.stopped(summary)
      else reporter.finished(summary)
    }
  }, [status, polled, reporter, notify])

  const [starting, setStarting] = useState(false)
  const [stopAsked, setStopAsked] = useState(false)
  // eslint-disable-next-line react-hooks/set-state-in-effect -- follows the backend's state, not a render input
  useEffect(() => { if (!running) setStopAsked(false) }, [running])

  const startNow = useCallback(async ({ from, only }: { from?: ContinueFrom; only?: Rerun } = {}) => {
    const L = latest.current
    const out: SequenceStepIn[] = []
    // Steps switched off stay in the plan but are not run, and do not count
    // towards a re-cable: the bench moves only for what actually runs.
    // A rerun is of one step, switched on or not: asking for it is enough.
    const chosen = L.steps.filter((x) => (only ? x.uid === only.uid : x.enabled !== false))
    for (const s of chosen) {
      const n = L.steps.indexOf(s) + 1
      const t = suiteTest(s.testId)
      if (!t) {
        reporter.note(`step ${n}: unknown test "${s.testId}"`, 'error')
        return
      }
      const r = t.resolve(s.settings)
      const problem = t.problem(r)
      if (problem) {
        reporter.note(`step ${n} (${t.label}): ${problem}`, 'error')
        return
      }
      // The page blocks Run on this already; said here too, rather than the
      // backend's 422, should a step get past it.
      if (!L.setupLoss[t.setup]) {
        reporter.note(`step ${n} (${t.label}): the ${DEFAULT_SETUPS[t.setup].name} setup has no path loss`, 'error')
        return
      }
      const kept = from?.[s.uid]
      out.push({
        uid: s.uid, ...wireStep(t, r, s.name?.trim() || t.label),
        ...(kept ? { start_at: kept.startAt, done_rows: kept.rows, done_ms: kept.ms, dut: kept.dut } : {}),
        ...(only?.points && only.kept
          ? { rerun: only.points, done_rows: only.kept.rows, done_ms: only.kept.ms, dut: only.kept.dut } : {}),
      })
    }
    if (out.length === 0) return
    // From the steps as they are now, not as of the last render: the power
    // source asked a moment ago may have changed what reads power. Only the
    // steps with points left: a step carried over reads nothing.
    const instruments = new Set<InstrumentId>()
    const left = new Set(out.filter((o) => (o.start_at ?? 0) < o.points.length).map((o) => o.uid))
    for (const s of chosen.filter((x) => left.has(x.uid))) {
      const t = suiteTest(s.testId)
      if (t) for (const id of t.instruments(t.resolve(s.settings))) instruments.add(id)
    }
    if (!(await L.preflight.run({ instruments: [...instruments] }))) {
      reporter.note('Run cancelled: instruments not connected', 'warn')
      return
    }
    let st: SequenceStatus
    try {
      st = await sequenceApi.start({
        steps: out,
        ...(only ? { partial: true } : {}),
        bench: L.bench,
        // The app's table, which the backend ignores once `setups` is given;
        // sent because the field is the one-table runs' (useAutomationRun).
        path_loss: {
          default_db: L.defaultDb,
          points: L.lossPoints.map((p) => ({ freq_mhz: p.freqMhz, db: p.db })),
        },
        // Every setup with a table, not only those in use: the backend picks
        // each step's by its setup.
        setups: Object.fromEntries(Object.entries(L.setupLoss)
          .filter((e): e is [SetupId, PathLossTable] => !!e[1])
          .map(([id, t]) => [id, wirePathLoss(t)])),
      })
    } catch (e) {
      // Another run holds the rig (409), or a step's points were refused.
      reporter.note((e as Error).message, 'warn')
      notify.error((e as Error).message, { title: 'Sequence did not start' })
      return
    }
    watchRun(st.started_at, 0)
    rememberRunStart(FULL_RUN_ID, st.started_at)
    if (only?.points && only.kept) watch.current?.rows.set(only.uid, only.kept.rows)
    L.onStart({ continued: !!from, partial: !!only })
    reporter.started(out.length)
    if (from) {
      const i = out.findIndex((o) => (o.start_at ?? 0) < o.points.length)
      const o = out[i]
      if (o) reporter.note(`continuing at step ${i + 1}${o.start_at ? `, point ${o.start_at + 1} of ${o.points.length}` : ''}`)
    }
    prevState.current = null
    setStatus(st)
  }, [reporter, notify])

  /**
   * "Measure power from" for each enabled step that measures power, in one
   * dialog (components/PowerSourceDialog). A source changed there is written
   * into the step's settings, which the start then reads. False when
   * cancelled.
   */
  const askPowerSources = useCallback(async (): Promise<boolean> => {
    const L = latest.current
    const asked = L.steps.filter((s) => s.enabled !== false).flatMap((s) => {
      const t = suiteTest(s.testId)
      const value = t ? powerSourceOfResolved(t.resolve(s.settings)) : undefined
      return t && value ? [{ s, t, value, label: s.name?.trim() || t.label }] : []
    })
    if (asked.length === 0) return true
    const got = await L.preflight.askPower(asked.map((a) => ({ key: a.s.uid, label: a.label, value: a.value })))
    if (!got) {
      reporter.note('Run cancelled: power source not confirmed', 'warn')
      return false
    }
    let edited = false
    asked.forEach((a, i) => {
      const next = got[i]
      const v = a.value
      if (next.source === v.source && next.spanKhz === v.spanKhz && next.rbwKhz === v.rbwKhz
        && next.vbwKhz === v.vbwKhz && next.detector === v.detector) return
      writePowerSource(a.t, a.s.settings as Record<string, unknown>, next)
      edited = true
    })
    if (edited) latest.current.onSettingsEdited?.()
    return true
  }, [reporter])

  const startingRef = useRef(false)
  const start = useCallback(async () => {
    // A second press during preflight or the start request is ignored, not
    // logged as a cancellation followed by a start.
    if (startingRef.current) return
    startingRef.current = true
    setStarting(true)
    try {
      if (await askPowerSources()) await startNow()
    } finally { startingRef.current = false; setStarting(false) }
  }, [startNow, askPowerSources])

  /**
   * Continue the run that stopped: the steps it finished carried over, the
   * one it stopped in from its next point, the rest from the start. The
   * power source is not asked again: a step half measured with one source
   * must not finish with the other, and the steps after it keep the source
   * the run was started with.
   */
  const resume = useCallback(async (from: ContinueFrom) => {
    if (startingRef.current) return
    startingRef.current = true
    setStarting(true)
    try {
      await startNow({ from })
    } finally { startingRef.current = false; setStarting(false) }
  }, [startNow])

  /**
   * One test again, or points of it, from the sequence as it stands: only its
   * place in the results changes. The power source is not asked, as for
   * Continue: a point measured again belongs beside the ones it was read with.
   */
  const rerun = useCallback(async (only: Rerun) => {
    if (startingRef.current) return
    startingRef.current = true
    setStarting(true)
    try {
      await startNow({ only })
    } finally { startingRef.current = false; setStarting(false) }
  }, [startNow])

  const stop = useCallback(() => {
    setStopAsked(true)
    sequenceApi.cancel()
      .then(setStatus)
      .catch((e: Error) => {
        setStopAsked(false)
        reporter.note(`stop failed: ${e.message}`, 'error')
        notify.error(e.message, { title: 'Stop failed' })
      })
  }, [reporter, notify])

  const p = running ? status?.prompt ?? null : null
  const prompt: RecablePrompt | null = useMemo(() => p && {
    uid: p.step_uid,
    index: Math.max(0, status?.steps.findIndex((o) => o.uid === p.step_uid) ?? 0),
    from: p.from_setup,
    to: p.to_setup,
    pathLoss: p.path_loss ? unwirePathLoss(p.path_loss) : setupLoss[p.to_setup] ?? null,
    answer: (ok: boolean) => {
      sequenceApi.recable(p.seq, ok)
        .then(setStatus)
        .catch((e: Error) => {
          reporter.note(`could not answer the re-cable prompt: ${e.message}`, 'error')
          notify.error(e.message, { title: 'Re-cable answer not sent' })
        })
    },
  }, [p, status?.steps, setupLoss, reporter, notify])

  return {
    running,
    /** When the run in hand started, epoch ms. */
    startedAt: running && status?.started_at != null ? status.started_at * 1000 : null,
    starting,
    stopping: running && stopAsked,
    live,
    /** Steps in the run in hand: one for a rerun, whatever the sequence holds. */
    liveSteps: running ? runCount : 0,
    /** The run in hand is one test's rerun. */
    partial: running && !!status?.partial,
    prompt,
    start,
    resume,
    rerun,
    stop,
    link,
    modem,
    preflightDialog: preflight.dialog,
  }
}
