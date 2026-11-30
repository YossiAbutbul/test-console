/**
 * Run, by way of "Measure power from" (components/PowerSourceDialog).
 *
 *   const gate = usePowerSourceGate({ preflight, value: powerSrc, onChange: setPowerSrc, go: start })
 *   <RunKey onClick={gate.start} />
 *
 * Kept outside each page's own start: a page's start reads its settings
 * from the render it was made in. Started straight after the operator
 * switched the source, it would connect the instrument they had switched
 * away from and wire the run with it. So a changed source is written first,
 * and `go` is called from the render that has it -- the latest `go`, which
 * reads the new source like everything else.
 */
import { useCallback, useEffect, useRef } from 'react'
import type { PowerSourceState } from '../../lib/powerSource'
import type { Preflight } from './useInstrumentPreflight'

const same = (a: PowerSourceState | undefined, b: PowerSourceState) =>
  !!a && a.source === b.source && a.spanKhz === b.spanKhz && a.rbwKhz === b.rbwKhz
  && a.vbwKhz === b.vbwKhz && a.detector === b.detector

interface Options {
  preflight: Pick<Preflight, 'askPower'>
  /** The page's power source; undefined when the run measures no power,
   *  which then starts without asking. */
  value: PowerSourceState | undefined
  onChange: (next: PowerSourceState) => void
  /** The page's start, from this render. */
  go: () => void
  /** Told when the operator cancels, for the page's log. */
  onCancel?: () => void
}

export function usePowerSourceGate({ preflight, value, onChange, go, onCancel }: Options) {
  const latest = useRef({ value, go, onChange, onCancel, preflight })
  // The source asked for and written, until a render carries it.
  const pending = useRef<PowerSourceState | null>(null)
  useEffect(() => {
    latest.current = { value, go, onChange, onCancel, preflight }
    const want = pending.current
    if (want && same(value, want)) {
      pending.current = null
      go()
    }
  })

  const start = useCallback(async () => {
    const L = latest.current
    if (!L.value) { L.go(); return }
    const got = await L.preflight.askPower([{ key: 'run', value: L.value }])
    if (!got) { latest.current.onCancel?.(); return }
    const next = got[0]
    if (same(latest.current.value, next)) { latest.current.go(); return }
    pending.current = next
    latest.current.onChange(next)
  }, [])

  return { start }
}
