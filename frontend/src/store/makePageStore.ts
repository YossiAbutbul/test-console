/**
 * Factory for per-page snapshot stores.
 *
 * Pattern: hold per-page state outside the React tree so navigating away and
 * back doesn't reset what the user typed. The snapshot is a single stable
 * object that components mutate in place; after each change they call
 * `persist()` (debounced) to save it. It is saved in the browser, so it
 * survives a reload, a hard refresh and a restart of the app alike.
 *
 * Settings and plans go to localStorage. A store can name `bulk` fields --
 * results tables, OBW traces, the Test Sequence's step rows -- which go to
 * IndexedDB instead (lib/idb.ts). Those were what filled the origin's ~5 MB
 * of localStorage, after which every save failed, the sequence's own plan
 * included, because its steps and their rows shared one key.
 *
 * IndexedDB is asynchronous, so a store starts with its localStorage part
 * and its bulk fields follow a moment later (`ready`). The page is usable
 * meanwhile; `pageStoresLoaded` tells hooks reading a bulk field to read it
 * again (store/useSnapshotState.ts). Results saved in localStorage by an
 * earlier build are moved once: kept there until IndexedDB has them, then
 * dropped from it.
 */
import { STORAGE_FULL_EVENT, storage } from './persistent'
import type { StorageKey } from './keys'
import { idbKeyValue, isQuotaError, type KeyValueStore } from '../lib/idb'

export interface PageStore<T extends object> {
  /** Stable snapshot object — mutate fields directly, then call persist(). */
  snapshot: T
  /** Debounced write to storage (coalesces bursts of changes). */
  persist: () => void
  /** Force an immediate write (e.g. before navigation away). The bulk
   *  fields' write is started, not awaited. */
  flush: () => void
  /** Settles once the bulk fields are in the snapshot (at once without any). */
  ready: Promise<void>
}

export interface PageStoreOptions {
  /** Fields kept in IndexedDB, as dotted paths: 'results', 'automation.results'. */
  bulk?: readonly string[]
  /** Where they go. The app's results database by default; null keeps them
   *  in localStorage with the rest. For tests. */
  kv?: KeyValueStore | null
}

const FLUSH_MS = 300
/** Never equal to a value read from the snapshot: forces a rewrite. */
const FAILED = Symbol('write failed')
/** The IndexedDB database every page store's bulk fields share. */
const RESULTS_DB = 'test-console-results'

let sharedKv: KeyValueStore | null | undefined
const resultsKv = (): KeyValueStore | null => {
  if (sharedKv === undefined) sharedKv = idbKeyValue(RESULTS_DB)
  return sharedKv
}

// ---- the load signal -------------------------------------------------------

let loadVersion = 0
const loadListeners = new Set<() => void>()

/** What `useSnapshotState` listens to for a bulk field arriving. */
export interface LoadSignal {
  /** Bumped each time a store's bulk fields change the snapshot on load. */
  version: () => number
  subscribe: (fn: () => void) => () => void
}

/**
 * Fires when any store's bulk fields have landed in its snapshot. One signal
 * for all stores rather than one each, so the hooks that read results (the
 * sweep engine, Load Pull, Test Sequence) need not know which store they
 * read: each re-reads its own field and finds it either changed or not.
 */
export const pageStoresLoaded: LoadSignal = {
  version: () => loadVersion,
  subscribe(fn) {
    loadListeners.add(fn)
    return () => { loadListeners.delete(fn) }
  },
}

function announceLoad(): void {
  loadVersion++
  loadListeners.forEach((fn) => fn())
}

// ---- paths -----------------------------------------------------------------

type Path = readonly string[]
type Obj = Record<string, unknown>

const isObj = (v: unknown): v is Obj => v != null && typeof v === 'object' && !Array.isArray(v)

function getAt(o: object, p: Path): unknown {
  let x: unknown = o
  for (const k of p) {
    if (!isObj(x)) return undefined
    x = x[k]
  }
  return x
}

function setAt(o: object, p: Path, v: unknown): void {
  let x = o as Obj
  for (const k of p.slice(0, -1)) {
    if (!isObj(x[k])) x[k] = {}
    x = x[k] as Obj
  }
  x[p[p.length - 1]] = v
}

/** A copy of `o` with `p` set to `v`, or removed when `v` is undefined,
 *  copying only the objects along the path. `o` itself is not touched. */
function withAt(o: Obj, p: Path, v: unknown): Obj {
  const [k, ...rest] = p
  const out = { ...o }
  if (rest.length === 0) {
    if (v === undefined) delete out[k]
    else out[k] = v
    return out
  }
  const child = o[k]
  if (!isObj(child)) {
    if (v === undefined) return o
    out[k] = withAt({}, rest, v)
  } else {
    out[k] = withAt(child, rest, v)
  }
  return out
}

/**
 * Nothing in it: absent, or an empty table. The mount of a results hook
 * writes back `?? []` before its field has loaded, so an empty value then
 * says nothing about what the operator wants; the stored one is taken.
 */
export function isBlank(v: unknown): boolean {
  if (v == null) return true
  if (Array.isArray(v)) return v.length === 0
  return isObj(v) && Object.keys(v).length === 0
}

// ---- the store -------------------------------------------------------------

export function makePageStore<T extends object>(
  key: StorageKey, initial: T, opts: PageStoreOptions = {},
): PageStore<T> {
  const snapshot = storage.get<T>(key, initial)
  const paths: Path[] = (opts.bulk ?? []).map((p) => p.split('.'))
  const kv = paths.length === 0 ? null : opts.kv !== undefined ? opts.kv : resultsKv()
  /**
   * - local: everything in localStorage, as before bulk fields existed --
   *   no IndexedDB in this browser, or it failed.
   * - loading: bulk fields not read yet. localStorage keeps whatever copy of
   *   them it had (an earlier build's), so closing now loses nothing.
   * - idb: bulk fields in IndexedDB only.
   */
  let mode: 'local' | 'loading' | 'idb' = kv ? 'loading' : 'local'
  /** The bulk values localStorage held at start: an earlier build's, to move. */
  const legacy = paths.map((p) => getAt(snapshot, p))
  /** What was last handed to IndexedDB per path, by identity. Results are
   *  replaced, never edited in place, so an unchanged reference means an
   *  unchanged table, and a settings edit does not rewrite megabytes of rows. */
  const written: unknown[] = paths.map(() => undefined)
  let timer: ReturnType<typeof setTimeout> | null = null

  const kvKey = (p: Path) => `${key}:${p.join('.')}`

  const writeLocal = (): void => {
    if (mode === 'local') { storage.set(key, snapshot); return }
    let light = snapshot as Obj
    paths.forEach((p, i) => { light = withAt(light, p, mode === 'loading' ? legacy[i] : undefined) })
    storage.set(key, light)
  }

  const failed = (e: unknown): void => {
    if (isQuotaError(e) && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(STORAGE_FULL_EVENT, { detail: key }))
    }
  }

  /** Start writing the bulk fields that changed since they were last written. */
  const writeBulk = (): Array<Promise<void>> => {
    if (!kv) return []
    return paths.flatMap((p, i) => {
      const v = getAt(snapshot, p)
      if (v === written[i]) return []
      written[i] = v
      const k = kvKey(p)
      return [(v === undefined ? kv.delete(k) : kv.set(k, v)).catch((e) => {
        // Not written: forget it was, so the next flush tries again.
        if (written[i] === v) written[i] = FAILED
        throw e
      })]
    })
  }

  const flush = (): void => {
    if (timer) { clearTimeout(timer); timer = null }
    writeLocal()
    if (mode === 'idb') writeBulk().forEach((w) => { w.catch(failed) })
  }
  const persist = (): void => {
    if (timer) return // already scheduled
    timer = setTimeout(flush, FLUSH_MS)
  }

  const load = async (store: KeyValueStore): Promise<void> => {
    let stored: unknown[]
    try {
      stored = await Promise.all(paths.map((p) => store.get(kvKey(p))))
    } catch {
      // IndexedDB is there but unusable: keep everything where it was.
      mode = 'local'
      return
    }
    let changed = false
    paths.forEach((p, i) => {
      const cur = getAt(snapshot, p)
      // The stored table, unless the page has put one of its own there
      // since start (a run picked up, an import). An earlier build's copy
      // in localStorage is older than IndexedDB's, which it was moved to.
      if (stored[i] !== undefined && (cur === legacy[i] || isBlank(cur))) {
        if (cur !== stored[i]) { setAt(snapshot, p, stored[i]); changed = true }
        written[i] = stored[i]
      }
    })
    if (changed) announceLoad()
    try {
      // The migration, when localStorage held results: written, and only
      // then dropped from localStorage (writeLocal in idb mode).
      await Promise.all(writeBulk())
    } catch (e) {
      failed(e)
      mode = 'local'
      written.fill(undefined)
      writeLocal()
      return
    }
    mode = 'idb'
    flush()
  }

  const ready = kv ? load(kv) : Promise.resolve()

  if (typeof window !== 'undefined') {
    window.addEventListener('beforeunload', flush)
    // Hidden is the last moment a closing tab is reliably given, and an
    // IndexedDB write needs a turn of the event loop to commit.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flush()
    })
  }

  return { snapshot, persist, flush, ready }
}
