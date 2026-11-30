import { describe, expect, it } from 'vitest'
import { idbKeyValue, isQuotaError, memoryKeyValue } from './idb'

/**
 * Just enough of IndexedDB for the wrapper: open with an upgrade, one object
 * store, get / put / delete, and a transaction that completes -- or aborts
 * with a quota error -- after its request. Not fake-indexeddb, to keep the
 * dependency list as it is; the wrapper uses nothing beyond this.
 */
function fakeFactory(opts: { failPut?: boolean } = {}) {
  const stores = new Map<string, Map<string, unknown>>()
  let opens = 0
  const later = (fn: () => void) => setTimeout(fn, 0)
  const factory = {
    open() {
      opens++
      const req: Record<string, unknown> & { result?: unknown } = {}
      const db = {
        createObjectStore(name: string) { stores.set(name, new Map()) },
        transaction(name: string) {
          const data = stores.get(name)!
          const tx: Record<string, unknown> & { error: unknown } = { error: null }
          tx.objectStore = () => {
            const request = (fn: () => unknown, fail = false) => {
              const r: { result?: unknown; error?: unknown } = {}
              later(() => {
                if (fail) {
                  tx.error = new DOMException('full', 'QuotaExceededError')
                  ;(tx.onabort as () => void)()
                  return
                }
                r.result = fn()
                ;(tx.oncomplete as () => void)()
              })
              return r
            }
            return {
              get: (k: string) => request(() => structuredClone(data.get(k))),
              put: (v: unknown, k: string) => request(() => { data.set(k, structuredClone(v)) }, opts.failPut),
              delete: (k: string) => request(() => { data.delete(k) }),
            }
          }
          return tx
        },
      }
      later(() => {
        req.result = db
        if (!stores.size) (req.onupgradeneeded as () => void)()
        ;(req.onsuccess as () => void)()
      })
      return req
    },
  }
  return { factory: factory as unknown as IDBFactory, stores, opens: () => opens }
}

describe('idbKeyValue', () => {
  it('is null without IndexedDB, so callers keep to localStorage', () => {
    expect(idbKeyValue('x', undefined)).toBeNull()
  })

  it('stores, reads back and deletes, opening the database once', async () => {
    const f = fakeFactory()
    const kv = idbKeyValue('x', f.factory)!
    expect(await kv.get('a')).toBeUndefined()
    await kv.set('a', { rows: [1, 2, 3] })
    expect(await kv.get('a')).toEqual({ rows: [1, 2, 3] })
    await kv.delete('a')
    expect(await kv.get('a')).toBeUndefined()
    expect(f.opens()).toBe(1)
  })

  it('rejects a write the browser refuses, with the quota error', async () => {
    const kv = idbKeyValue('x', fakeFactory({ failPut: true }).factory)!
    const e = await kv.set('a', [1]).catch((err: unknown) => err)
    expect(isQuotaError(e)).toBe(true)
  })
})

describe('memoryKeyValue', () => {
  it('clones as IndexedDB does', async () => {
    const kv = memoryKeyValue()
    const rows = [{ a: 1 }]
    await kv.set('k', rows)
    rows[0].a = 2
    expect(await kv.get('k')).toEqual([{ a: 1 }])
  })
})
