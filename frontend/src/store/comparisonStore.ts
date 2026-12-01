/**
 * The runs on the Compare Units page: its own list, apart from any report.
 *
 * Runs come in from a test page's "Add to comparison", from a product
 * report, or from a results file loaded on the page; each is kept as a
 * report entry holds it (its table as the test exports it, and the unit), so
 * the comparison reads them all alike. Kept in the browser, its tables in
 * IndexedDB as every results table is (makePageStore `bulk`): a comparison
 * of a dozen units' sweeps is megabytes.
 *
 * Any page may add to it while the Compare page is open elsewhere in the
 * app, so the list is a small external store the page subscribes to.
 */
import { useSyncExternalStore } from 'react'
import type { ReportEntry } from '../api/reports'
import { makePageStore } from './makePageStore'
import { STORAGE_KEYS } from './keys'

/** A run in the comparison: a report entry, and where it came from. */
export interface ComparisonRun extends ReportEntry {
  /** "LoRa CW page", "Report: Sonata rev B", "File: unit7.xlsx". */
  source: string
}

interface ComparisonSnapshot {
  runs?: ComparisonRun[]
}

const store = makePageStore<ComparisonSnapshot>(STORAGE_KEYS.comparison, {}, { bulk: ['runs'] })

const listeners = new Set<() => void>()
const emit = () => { for (const l of listeners) l() }
// The bulk field arrives a moment after load: tell the page then.
void store.ready.then(emit)

const EMPTY: ComparisonRun[] = []
const read = (): ComparisonRun[] => store.snapshot.runs ?? EMPTY

/** Replaces the list (a new array, so the bulk write notices it). */
function write(runs: ComparisonRun[]): void {
  store.snapshot.runs = runs
  store.persist()
  emit()
}

let seq = 0
const newId = () =>
  globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${(seq++).toString(36)}`

export const comparison = {
  runs: read,
  /** Adds runs at the end; each gets its own id, so one table added twice
   *  is two runs, as two Add to report presses are two entries. */
  add(runs: Array<Omit<ComparisonRun, 'id'> & { id?: string }>): void {
    write([...read(), ...runs.map((r) => ({ ...r, id: newId() }))])
  },
  remove(id: string): void {
    write(read().filter((r) => r.id !== id))
  },
  clear(): void {
    write([])
  },
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

/** The runs in the comparison, kept current. */
export function useComparison(): ComparisonRun[] {
  return useSyncExternalStore(subscribe, read, read)
}

