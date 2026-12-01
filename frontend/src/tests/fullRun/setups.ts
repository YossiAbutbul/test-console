/**
 * The bench setups a test sequence moves between, what the operator is told
 * when it pauses to re-cable, and the path loss each setup's steps are
 * corrected by.
 *
 * Which setup a test needs is declared on the test itself (`SweepTest.setup`);
 * this is only the words the re-cable prompt shows, and the tables.
 */
import type { PathLossPoint, PathLossTable } from '../../lib/pathLoss'
import type { WiredPathLoss } from '../../api/sequence'
import type { SetupId } from '../engine/sweepTest'
import type { SetupPathLoss, SetupText } from '../../store/fullRunStore'

export const SETUP_IDS: SetupId[] = ['main', 'ble']

/** A setup read back from storage, or null: an older build also had a Load
 *  Pull setup, and a bench or table saved under it means nothing now. */
export const knownSetup = (id: unknown): SetupId | null =>
  SETUP_IDS.includes(id as SetupId) ? (id as SetupId) : null

export const DEFAULT_SETUPS: Record<SetupId, SetupText> = {
  main: {
    name: 'Main',
    instructions: 'Connect the DUT\'s main RF output (LoRa / LTE) through the attenuator to the power sensor or spectrum analyzer.',
  },
  ble: {
    name: 'BLE',
    instructions: 'Move the cable to the DUT\'s BLE output, so the BLE radio feeds the attenuator and power sensor or spectrum analyzer.',
  },
}

/** Where a setup's path loss comes from: its own table, the app's (Main
 *  only), or nowhere -- which blocks a run with a step on that setup. */
export type SetupLossSource = 'own' | 'app' | 'none'

export interface SetupLoss {
  source: SetupLossSource
  /** The table its steps are corrected by; null when there is none. */
  table: PathLossTable | null
}

/**
 * The path loss a setup's steps use. Main may fall back to the app's table
 * (the Connection tab's), which is the Main cabling's on this bench. The
 * others may not: their cabling differs from it, and a BLE reading corrected
 * by the Main cable's loss looks like a real measurement.
 */
export function setupLoss(
  id: SetupId,
  own: Partial<Record<SetupId, SetupPathLoss>> | undefined,
  app: PathLossTable,
): SetupLoss {
  const t = own?.[id]
  if (t) return { source: 'own', table: t }
  if (id === 'main') return { source: 'app', table: app }
  return { source: 'none', table: null }
}

export const wirePathLoss = (t: PathLossTable): WiredPathLoss => ({
  default_db: t.defaultDb,
  points: t.points.map((p) => ({ freq_mhz: p.freqMhz, db: p.db })),
})

export const unwirePathLoss = (t: WiredPathLoss): PathLossTable => ({
  defaultDb: t.default_db,
  points: t.points.map((p): PathLossPoint => ({ freqMhz: p.freq_mhz, db: p.db })),
})

/** "3 points, 20 dB default" / "no points, 20 dB default". */
export function lossSummary(t: PathLossTable): string {
  const n = t.points.length
  return `${n === 0 ? 'no' : n} point${n === 1 ? '' : 's'}, ${+t.defaultDb.toFixed(2)} dB default`
}

/** Where a setup's table comes from, in the words the page uses. */
export function lossSourceText(id: SetupId, l: SetupLoss): string {
  const name = DEFAULT_SETUPS[id].name
  if (l.source === 'none' || !l.table) return `${name}: not calibrated`
  return `${name}: ${l.source === 'app' ? "the app's table" : 'own table'}, ${lossSummary(l.table)}`
}
