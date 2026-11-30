/**
 * A tiny key-value store over IndexedDB, for what is too big for localStorage.
 *
 * localStorage holds about 5 MB per origin, and every page's results lived
 * there -- the OBW rows with a full trace each, the Test Sequence's rows for
 * every step. Once it filled, every later save failed, settings and the
 * sequence's plan included. IndexedDB has the origin's disk quota instead,
 * and keeps structured values without a JSON round trip.
 *
 * Hand-written rather than a dependency: one object store, get / set / delete,
 * and nothing else is needed (store/makePageStore.ts is the only user).
 */

export interface KeyValueStore {
  /** The value under `key`, or undefined when nothing is stored. */
  get<T>(key: string): Promise<T | undefined>
  set(key: string, value: unknown): Promise<void>
  delete(key: string): Promise<void>
}

const STORE = 'kv'

/**
 * A store in the database `name`, or null when this browser has no IndexedDB
 * (the test DOM, some private modes): callers keep to localStorage then.
 *
 * The database is opened on first use and kept open. A failure to open is
 * not remembered, so a later call tries again.
 */
export function idbKeyValue(name: string, factory: IDBFactory | undefined = globalThis.indexedDB): KeyValueStore | null {
  if (!factory) return null
  let db: Promise<IDBDatabase> | null = null

  const open = (): Promise<IDBDatabase> => {
    db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const req = factory.open(name, 1)
      req.onupgradeneeded = () => { req.result.createObjectStore(STORE) }
      req.onsuccess = () => {
        const d = req.result
        // Another tab (a newer build) wants to upgrade: let it, and reopen on
        // the next call rather than block it forever.
        d.onversionchange = () => { d.close(); db = null }
        resolve(d)
      }
      req.onerror = () => { db = null; reject(req.error ?? new Error('IndexedDB open failed')) }
    })
    return db
  }

  /** One request in its own transaction, settled when the transaction is:
   *  a write is only reported done once it is committed. */
  const run = async <T>(mode: IDBTransactionMode, make: (s: IDBObjectStore) => IDBRequest): Promise<T> => {
    const d = await open()
    return new Promise<T>((resolve, reject) => {
      const tx = d.transaction(STORE, mode)
      const req = make(tx.objectStore(STORE))
      tx.oncomplete = () => resolve(req.result as T)
      // A quota failure aborts the transaction; its error says why.
      const fail = () => reject(tx.error ?? req.error ?? new Error('IndexedDB transaction failed'))
      tx.onerror = fail
      tx.onabort = fail
    })
  }

  return {
    get: <T>(key: string) => run<T | undefined>('readonly', (s) => s.get(key)),
    set: (key, value) => run<unknown>('readwrite', (s) => s.put(value, key)).then(() => undefined),
    delete: (key) => run<unknown>('readwrite', (s) => s.delete(key)).then(() => undefined),
  }
}

/** The same interface over a Map: for tests. Values are cloned on the way in
 *  and out, as IndexedDB's structured clone does, so a test cannot pass by
 *  sharing a reference the real store would not keep. */
export function memoryKeyValue(seed?: Record<string, unknown>): KeyValueStore & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>(Object.entries(seed ?? {}).map(([k, v]) => [k, structuredClone(v)]))
  return {
    data,
    get: async <T>(key: string) => (data.has(key) ? structuredClone(data.get(key)) as T : undefined),
    set: async (key, value) => { data.set(key, structuredClone(value)) },
    delete: async (key) => { data.delete(key) },
  }
}

/** Whether an error is the browser refusing a write for lack of space. */
export function isQuotaError(e: unknown): boolean {
  return e instanceof DOMException && /quota/i.test(e.name + e.message)
}
