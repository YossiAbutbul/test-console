/**
 * The Test Sequence run, driven by the backend (backend/sequence/runner.py).
 *
 * The page plans -- each test turns its settings into points -- and sends the
 * points; the backend keys the DUT, settles, reads, judges and leaves the rig
 * idle. A tab that closes or reloads does not end the run: the page polls
 * `status` and picks it back up. Shapes mirror backend/sequence/models.py.
 */
import type { SetupId } from '../tests/engine/sweepTest'
import type { RunState, SpectrumSweepSettings } from '../types/models'
import { http } from './client'

export type SequenceTestId =
  | 'power' | 'modulated' | 'lte-cw' | 'lte-modulated' | 'ble-cw' | 'ble-modulated' | 'freq-accuracy' | 'lte-freq-accuracy'
  | 'lora-obw' | 'lte-obw' | 'ble-obw' | 'power-sweep' | 'supply-cw' | 'lte-supply-cw' | 'ble-supply-cw'

/** What reads power, as PowerSource on the backend. */
export interface SequencePower {
  source: 'sensor' | 'spectrum'
  spectrum?: SpectrumSweepSettings
}

/** A step's run as its test wires it (`SweepTest.wire`): what the backend
 *  executes, without the step's identity. */
export interface WiredStep {
  /** The plan's points, in the backend's point model for this test. */
  points: Array<Record<string, unknown>>
  settle_ms: number
  power: SequencePower
  /** BLE only: a fixed tone length in seconds, or null for auto. */
  tone_s?: number | null
  /** BLE Modulated only: the test packets' payload and PHY, raw firmware
   *  values (BlePackets in backend/sequence/models.py). */
  ble_packets?: { data_length: number; payload_pattern: number; phy_type: number }
  /** A CW step's "Set supply voltage" (lib/supplyVoltage wiredSupplyOf). */
  supply_v?: number
  /** Frequency accuracy only: the zoom stages, widest first, and each
   *  stage's tolerance in ppm (null: not judged). */
  freq?: {
    stages: Array<{ span_hz: number; rbw_hz: number; vbw_hz: number }>
    stage_limits_ppm: Array<number | null>
  }
  /** Occupied bandwidth only: how long the analyzer max-holds, and with
   *  which detector (ObwSettings in backend/sequence/models.py). */
  obw?: { hold_s: number; detector: 'POS' | 'RMS' | 'APE' | 'SAMP' }
  /** Mode Sweep only: off, the DC analyzer is not read (ModeSweepSettings). */
  mode_sweep?: { measure_current: boolean }
  /** Voltage Sweep only: the wait after each supply move, the highest
   *  voltage it may set (the DC supply limit) and where it goes back to if
   *  the setpoint could not be read (SupplySettings). */
  supply?: { settle_ms: number; max_v: number; nominal_v: number }
}

export interface SequenceStepIn extends WiredStep {
  uid: string
  test: SequenceTestId
  setup: SetupId
  label: string
  /** Continue: the point this step starts at, past those `done_rows` holds.
   *  The point count: the step is done, its rows only carried over. */
  start_at?: number
  done_rows?: unknown[]
  done_ms?: number
  /** Rerun: the points, by index, to measure again; each replaces its own
   *  row of `done_rows` and the others stay as they are. */
  rerun?: number[]
  /** Continue / rerun: the unit `done_rows` were measured on. */
  dut?: SequenceDut | null
}

/** The unit a step was measured on (DutId in models.py). */
export interface SequenceDut {
  mac: string
  name?: string | null
}

/** A path loss table as the backend takes it (PathLoss in models.py). */
export interface WiredPathLoss {
  default_db: number
  points: Array<{ freq_mhz: number; db: number }>
}

export interface SequenceIn {
  steps: SequenceStepIn[]
  bench: SetupId | null
  /** The one table, for a run without `setups`: a sweep page's own run. */
  path_loss: WiredPathLoss
  /** Each bench setup's own table; given, a step is corrected by its setup's
   *  and one whose setup is missing is refused (422). */
  setups?: Partial<Record<SetupId, WiredPathLoss>>
  /** One test run by itself, or points of it: the other steps' results are
   *  kept. Echoed in the status. */
  partial?: boolean
}

export type SequenceStepVerdict = 'pass' | 'fail' | 'na' | 'error' | 'stopped' | 'not-run' | 'running'

export interface SequenceStepOutcome {
  uid: string
  verdict: SequenceStepVerdict
  passed: number
  failed: number
  measured: number
  planned: number
  errors: number
  ms: number
  message: string | null
  /** Rerun: rows replaced so far, which `measured` does not show. */
  replaced?: number
  dut?: SequenceDut | null
}

export interface SequencePrompt {
  seq: number
  step_uid: string
  from_setup: SetupId | null
  to_setup: SetupId
  /** The table the steps on `to_setup` are corrected by. */
  path_loss?: WiredPathLoss | null
}

export interface SequenceNote {
  seq: number
  message: string
  level: 'info' | 'warn' | 'error'
}

export interface SequenceStatus {
  state: RunState
  steps: SequenceStepOutcome[]
  current: { uid: string; index: number; done: number; total: number } | null
  prompt: SequencePrompt | null
  bench: SetupId | null
  notes: SequenceNote[]
  started_at: number | null
  finished_at: number | null
  error: string | null
  ended: 'stopped' | 'declined' | 'error' | null
  partial?: boolean
}

const post = <T>(path: string, body?: unknown) => http<T>(path, {
  method: 'POST',
  ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
})

export const sequenceApi = {
  start: (seq: SequenceIn) => post<SequenceStatus>('/sequence/run', seq),
  status: () => http<SequenceStatus>('/sequence/status'),
  /** A step's rows from `since` (0 = its first point). */
  rows: (uid: string, since: number) =>
    http<Array<Record<string, unknown>>>(`/sequence/rows?step=${encodeURIComponent(uid)}&since=${since}`),
  /** Answer re-cable prompt `seq`; a stale answer is ignored. */
  recable: (seq: number, ok: boolean) => post<SequenceStatus>('/sequence/recable', { seq, ok }),
  cancel: () => post<SequenceStatus>('/sequence/cancel'),
}

/** The run holding the rig, any kind ("Test Sequence", "Load Pull"), or null. */
export const runsApi = {
  active: () => http<{ run: string | null }>('/runs/active'),
}
