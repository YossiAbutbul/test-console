/**
 * "The DC analyzer's supply was just set": raised by every call that sets it
 * (the sidebar's key, a CW page's Send, the DC Analyzer page), so the
 * sidebar's DC Supply reads the analyzer back rather than showing what it
 * last sent itself. It showed a voltage typed there an hour ago while a page
 * had set another one since.
 */
const listeners = new Set<() => void>()

export function notifyDcSupplyChanged(): void {
  listeners.forEach((l) => l())
}

export function onDcSupplyChanged(l: () => void): () => void {
  listeners.add(l)
  return () => { listeners.delete(l) }
}

/** A setpoint as the field shows it: the backend scales the DAC reading, so
 *  3.6 comes back as 3.5999999. A millivolt is finer than the field needs. */
export function roundVolts(v: number): number {
  return Math.round(v * 1000) / 1000
}

/** Whether a read-back setpoint is the one asked for, to the millivolt. */
export function sameVolts(a: number, b: number): boolean {
  return Math.abs(a - b) < 0.0015
}
