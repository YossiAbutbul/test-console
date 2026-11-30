import { useEffect, useEffectEvent, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { isBlank, type LoadSignal } from './makePageStore'

/**
 * Re-read a field that arrives after mount: a store's `bulk` field, which
 * loads from IndexedDB a moment after the page is up (store/makePageStore.ts).
 */
export interface SnapshotReload<T> {
  /** Usually `pageStoresLoaded`. */
  source: LoadSignal
  /** Told the value read again, when it is taken -- for a ref kept beside
   *  the state (the sweep engine's `resultsRef`). */
  adopted?: (value: T) => void
}

/**
 * `useState` mirrored into a page snapshot (store/makePageStore.ts).
 *
 * Replaces the three-part pattern every page field repeated -- read the
 * snapshot for the initial value, hold it in state, write it back from an
 * effect -- about seventy times across the sweep panels and Load Pull:
 *
 *   const [rows, setRows] = useSnapshotState(
 *     () => snap().rows ?? DEFAULT_ROWS,
 *     (v) => { snap().rows = v; persistPowerPage() },
 *   )
 *
 * The write stays in an effect, exactly as before: it runs after the render
 * that produced the value (including the first, so a normalised value read
 * back from storage is written back normalised), and `save` may close over
 * anything without being a dependency.
 *
 * With `reload`, a load landing after mount is read again with `init` -- as
 * long as the value is still the one the hook started with. One changed here
 * since (a run picked up, an import) wins, and is written back over what the
 * store loaded.
 */
export function useSnapshotState<T>(
  init: () => T,
  save: (value: T) => void,
  reload?: SnapshotReload<T>,
): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState(init)
  const write = useEffectEvent(save)

  // The load count as of the first render, to catch a load that lands
  // between it and the effects below.
  const seen = useRef(reload?.source.version() ?? 0)
  /** The value as last read from the snapshot, not set from here. */
  const fromSnapshot = useRef(value)
  /**
   * After a load: 'taken' when the snapshot's value was read again, 'ours'
   * when this one was changed here since and should go back over it, 'none'
   * when there was no load or nothing new in it.
   */
  const reread = useEffectEvent((): 'taken' | 'ours' | 'none' => {
    if (!reload) return 'none'
    const v = reload.source.version()
    if (v === seen.current) return 'none'
    seen.current = v
    if (value !== fromSnapshot.current) return 'ours'
    const next = init()
    if (Object.is(next, value) || (isBlank(next) && isBlank(value))) return 'none'
    fromSnapshot.current = next
    setValue(next)
    reload.adopted?.(next)
    return 'taken'
  })

  /** Whether a load landed since this value was read, unseen here: it
   *  landed between the first render and the effects below. */
  const missedLoad = useEffectEvent(() => !!reload && reload.source.version() !== seen.current)
  const onLoad = useEffectEvent((writeAnyway: boolean) => {
    const r = reread()
    if (r === 'ours' || (writeAnyway && r === 'none')) write(value)
  })

  useEffect(() => {
    // Read it as the subscription would have, rather than write this
    // render's value back first: that would put the stale one over what
    // just loaded, and the store would save it.
    if (missedLoad()) { queueMicrotask(() => onLoad(true)); return }
    write(value)
  }, [value])

  const source = reload?.source
  useEffect(() => source?.subscribe(() => onLoad(false)), [source])

  return [value, setValue]
}
