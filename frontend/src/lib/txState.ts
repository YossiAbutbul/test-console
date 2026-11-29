/**
 * Whether the DUT is believed to be transmitting because of a manual command.
 *
 * A belief, not a reading: the DUT has no "are you on air" query, so this is
 * set when a transmit command is answered and cleared when a stop is. It
 * exists because nothing else said so: after Send on a Manual tab the carrier
 * stayed up with no sign anywhere once the operator moved to another page
 * (pages stay mounted), and a keyed PA is the one state on the bench that
 * must never be forgotten. Set from `api/device.ts`, so every page that sends
 * is covered without each having to remember to report it.
 *
 * Runs are not tracked here: a run belongs to the backend, keys the DUT down
 * itself when it ends, and is shown by its own "Run" indicator.
 */
import { useEffect, useState, useSyncExternalStore } from 'react'

export interface TxBelief {
  /** What is on air: "LoRa CW", "LTE modulated", "BLE tone". */
  what: string
  /** "902.3 MHz · 14 dBm". */
  detail: string
  /** Epoch ms the command was answered. */
  since: number
  /** Epoch ms at which the DUT stops on its own (a timed test), if known. */
  untilMs?: number
  /** LTE: the modem keeps the test up; stopping it takes an LTE abort. */
  lte?: boolean
  /** BLE: the tone runs its full length and cannot be cut short. */
  unstoppable?: boolean
  /** The command got no answer, so whether it took is unknown. */
  unsure?: boolean
}

let current: TxBelief | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

export const txState = {
  get: (): TxBelief | null => current,
  set(b: TxBelief) { current = b; emit() },
  clear() { if (current) { current = null; emit() } },
  subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l) } },
}

/** The transmit belief, or null; a timed one lapses on its own at `untilMs`. */
export function useTxBelief(): TxBelief | null {
  const b = useSyncExternalStore(txState.subscribe, txState.get, txState.get)
  // Re-render when a timed transmit runs out, so the indicator goes without
  // waiting for some other change.
  const [, tick] = useState(0)
  useEffect(() => {
    if (!b?.untilMs) return
    const ms = b.untilMs - Date.now()
    if (ms <= 0) return
    const t = setTimeout(() => tick((n) => n + 1), ms + 50)
    return () => clearTimeout(t)
  }, [b])
  return b && b.untilMs != null && b.untilMs <= nowMs() ? null : b
}

// Read outside render's purity check: the lapse is a wall-clock fact.
function nowMs() { return Date.now() }

/**
 * Wrap a transmit request so its answer updates the belief.
 *
 * An answer that is not `ok` leaves the belief as it was: the DUT refused, so
 * it did not start, but something already on air is still on air. A request
 * that throws (timeout, link drop) is marked unsure, since the command may
 * have reached the DUT after all. An abort is the operator's own Stop, which
 * clears the belief through `stopped`.
 */
export async function transmitting<T extends { ok: boolean }>(
  req: Promise<T>, belief: Omit<TxBelief, 'since'>,
): Promise<T> {
  try {
    const r = await req
    if (r.ok) txState.set({ ...belief, since: Date.now() })
    return r
  } catch (e) {
    if ((e as Error)?.name !== 'AbortError') txState.set({ ...belief, since: Date.now(), unsure: true })
    throw e
  }
}

/** Wrap a stop request: an answered stop clears the belief. */
export async function stopped<T extends { ok: boolean }>(req: Promise<T>): Promise<T> {
  const r = await req
  if (r.ok) txState.clear()
  return r
}
