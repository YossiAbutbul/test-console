/**
 * A test sequence's verdicts and re-cabling, as the page shows them.
 *
 * The run itself is the backend's (backend/sequence/runner.py), which keeps
 * the same rules: strictly one step at a time; a pause to re-cable before a
 * step whose setup differs from the bench's (not twice for two steps on one
 * setup, nor before the first if the bench is on it already); a step that
 * missed its limits is a result and the run carries on, while one that cannot
 * go on ends it; Stop leaves every later step "not run".
 */
import type { SequenceDut } from '../../api/sequence'
import type { SetupId } from '../engine/sweepTest'

export type StepVerdict = 'pass' | 'fail' | 'na' | 'error' | 'stopped' | 'not-run'

/** How one step ended. */
export interface StepOutcome {
  verdict: StepVerdict
  pass: number
  fail: number
  /** Points measured. */
  measured: number
  /** Points planned. */
  planned: number
  /** Points whose measurement failed. */
  errors: number
  ms: number
  /** Why the step ended the run, for `error`. */
  message?: string
}

export interface SuiteStep {
  uid: string
  setup: SetupId
}

/** The verdict a step's tally earns. FAIL leads: a step with one FAIL is a
 *  failed step whatever else it holds. */
export function stepVerdict(t: { pass: number; fail: number; errors: number; measured: number }): StepVerdict {
  if (t.fail > 0) return 'fail'
  if (t.errors > 0) return 'error'
  if (t.pass > 0) return 'pass'
  return 'na'
}

/** Where the plan changes setup: the indices of steps that need a re-cable
 *  before them, given the bench's setup at the start. */
export function recablePoints(steps: SuiteStep[], bench: SetupId | null): number[] {
  const out: number[] = []
  let on = bench
  steps.forEach((s, i) => {
    if (s.setup !== on) out.push(i)
    on = s.setup
  })
  return out
}

/** Continue: what the stopped run left of a step, by uid. A step not in it
 *  runs from its first point. */
export type ContinueFrom = Record<string, { startAt: number; rows: unknown[]; ms: number; dut?: SequenceDut | null }>

/** The points worth measuring again: those that missed their limits and those
 *  whose measurement failed. */
export function failedPoints(rows: ReadonlyArray<{ verdict?: unknown; error?: unknown }>): number[] {
  return rows.flatMap((r, i) => (r.verdict === 'fail' || r.error ? [i] : []))
}

/** A step as Continue reads it: its points, the last run's result for it,
 *  and whether that result is of the step as it stands now. */
export interface ContinueStep {
  uid: string
  planned: number
  result?: { outcome: StepOutcome; rows: unknown[]; dut?: SequenceDut | null } | null
  /** The result was measured with the settings the step has now. */
  same: boolean
}

/**
 * Where a stopped run would continue: the steps that run, in order, each
 * whole result carried over, up to the first step not finished -- which
 * continues after its last row, or from its first point with none. Null
 * when there is nothing to continue: nothing kept, or nothing left.
 *
 * A step finished but in error at the step level (its message: a modem that
 * would not start) is not finished: its rows stop short of its points.
 */
export function continuePlan(steps: ContinueStep[]): {
  from: ContinueFrom
  /** The step it continues at, among those given, and its point. */
  index: number
  point: number
} | null {
  const from: ContinueFrom = {}
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i]
    const r = s.same ? s.result : null
    const n = r?.rows.length ?? 0
    if (r && n >= s.planned && s.planned > 0) {
      from[s.uid] = { startAt: s.planned, rows: r.rows, ms: r.outcome.ms, dut: r.dut }
      continue
    }
    if (r && n > 0) from[s.uid] = { startAt: n, rows: r.rows, ms: r.outcome.ms, dut: r.dut }
    // Nothing kept at all is a fresh run: Run, not Continue.
    return Object.keys(from).length ? { from, index: i, point: n } : null
  }
  return null
}
