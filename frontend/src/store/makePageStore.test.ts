// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryKeyValue, type KeyValueStore } from '../lib/idb'
import { isBlank, makePageStore, pageStoresLoaded } from './makePageStore'
import { STORAGE_FULL_EVENT } from './persistent'
import type { StorageKey } from './keys'

interface Snap {
  settle?: number
  results?: number[]
  automation?: { rows?: string[]; results?: number[] }
}

const KEY = 'test-page-snapshot' as StorageKey
const local = (): Snap | null => {
  const raw = localStorage.getItem(KEY)
  return raw == null ? null : JSON.parse(raw) as Snap
}

// Node's own (experimental) localStorage shadows the test DOM's, and is
// unusable without a file, so each test gets a Map.
beforeEach(() => {
  const m = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { m.set(k, v) },
    removeItem: (k: string) => { m.delete(k) },
    clear: () => { m.clear() },
  })
})
afterEach(() => { vi.unstubAllGlobals() })

describe('makePageStore bulk fields', () => {
  it('keeps them out of localStorage and in IndexedDB', async () => {
    const kv = memoryKeyValue()
    const s = makePageStore<Snap>(KEY, {}, { bulk: ['results', 'automation.results'], kv })
    await s.ready
    s.snapshot.settle = 400
    s.snapshot.results = [1, 2]
    s.snapshot.automation = { rows: ['915'], results: [3] }
    s.flush()
    await Promise.resolve()
    expect(local()).toEqual({ settle: 400, automation: { rows: ['915'] } })
    expect(kv.data.get(`${KEY}:results`)).toEqual([1, 2])
    expect(kv.data.get(`${KEY}:automation.results`)).toEqual([3])
  })

  it('loads them after start and says so', async () => {
    localStorage.setItem(KEY, JSON.stringify({ settle: 400 }))
    const kv = memoryKeyValue({ [`${KEY}:results`]: [7, 8] })
    const heard = vi.fn()
    const off = pageStoresLoaded.subscribe(heard)
    const before = pageStoresLoaded.version()
    const s = makePageStore<Snap>(KEY, {}, { bulk: ['results'], kv })
    // Usable at once: the settings are there, the results not yet.
    expect(s.snapshot).toEqual({ settle: 400 })
    await s.ready
    off()
    expect(s.snapshot.results).toEqual([7, 8])
    expect(heard).toHaveBeenCalledTimes(1)
    expect(pageStoresLoaded.version()).toBe(before + 1)
  })

  it('takes the stored table over the empty one a page wrote back on mount', async () => {
    const kv = memoryKeyValue({ [`${KEY}:results`]: [7] })
    const s = makePageStore<Snap>(KEY, {}, { bulk: ['results'], kv })
    s.snapshot.results = []
    await s.ready
    expect(s.snapshot.results).toEqual([7])
  })

  it('keeps a table the page put there before the load', async () => {
    const kv = memoryKeyValue({ [`${KEY}:results`]: [7] })
    const s = makePageStore<Snap>(KEY, {}, { bulk: ['results'], kv })
    s.snapshot.results = [42]
    await s.ready
    expect(s.snapshot.results).toEqual([42])
    expect(kv.data.get(`${KEY}:results`)).toEqual([42])
  })

  it('moves results an earlier build kept in localStorage, once', async () => {
    localStorage.setItem(KEY, JSON.stringify({ settle: 400, results: [1, 2, 3], automation: { results: [9] } }))
    const kv = memoryKeyValue()
    const s = makePageStore<Snap>(KEY, {}, { bulk: ['results', 'automation.results'], kv })
    // There at once, before IndexedDB answers.
    expect(s.snapshot.results).toEqual([1, 2, 3])
    // Saved before the move is done: the old copy stays where it is.
    s.snapshot.settle = 500
    s.flush()
    expect(local()).toEqual({ settle: 500, results: [1, 2, 3], automation: { results: [9] } })
    await s.ready
    expect(kv.data.get(`${KEY}:results`)).toEqual([1, 2, 3])
    expect(kv.data.get(`${KEY}:automation.results`)).toEqual([9])
    expect(local()).toEqual({ settle: 500, automation: {} })
    expect(s.snapshot.results).toEqual([1, 2, 3])

    // The next start finds them in IndexedDB only.
    const again = makePageStore<Snap>(KEY, {}, { bulk: ['results', 'automation.results'], kv })
    expect(again.snapshot.results).toBeUndefined()
    await again.ready
    expect(again.snapshot.results).toEqual([1, 2, 3])
    expect(again.snapshot.automation?.results).toEqual([9])
  })

  it('leaves the old copy in localStorage when the move cannot be written', async () => {
    localStorage.setItem(KEY, JSON.stringify({ results: [1] }))
    const kv: KeyValueStore = {
      ...memoryKeyValue(),
      set: () => Promise.reject(new DOMException('full', 'QuotaExceededError')),
    }
    const full = vi.fn()
    window.addEventListener(STORAGE_FULL_EVENT, full)
    const s = makePageStore<Snap>(KEY, {}, { bulk: ['results'], kv })
    await s.ready
    window.removeEventListener(STORAGE_FULL_EVENT, full)
    expect(full).toHaveBeenCalledTimes(1)
    expect(local()).toEqual({ results: [1] })
    expect(s.snapshot.results).toEqual([1])
  })

  it('keeps everything in localStorage, as before, without IndexedDB', async () => {
    const s = makePageStore<Snap>(KEY, {}, { bulk: ['results'], kv: null })
    s.snapshot.results = [5]
    s.flush()
    await s.ready
    expect(local()).toEqual({ results: [5] })
  })

  it('also when IndexedDB is there but cannot be read', async () => {
    localStorage.setItem(KEY, JSON.stringify({ results: [1] }))
    const kv: KeyValueStore = { ...memoryKeyValue(), get: () => Promise.reject(new Error('broken')) }
    const s = makePageStore<Snap>(KEY, {}, { bulk: ['results'], kv })
    await s.ready
    s.snapshot.results = [1, 2]
    s.flush()
    expect(local()).toEqual({ results: [1, 2] })
  })

  it('does not rewrite an unchanged table on a settings edit', async () => {
    const kv = memoryKeyValue()
    const set = vi.spyOn(kv, 'set')
    const s = makePageStore<Snap>(KEY, {}, { bulk: ['results'], kv })
    await s.ready
    s.snapshot.results = [1]
    s.flush()
    s.snapshot.settle = 1
    s.flush()
    s.snapshot.settle = 2
    s.flush()
    expect(set).toHaveBeenCalledTimes(1)
  })

  it('removes a cleared field from IndexedDB', async () => {
    const kv = memoryKeyValue({ [`${KEY}:results`]: [7] })
    const s = makePageStore<Snap>(KEY, {}, { bulk: ['results'], kv })
    await s.ready
    delete s.snapshot.results
    s.flush()
    await vi.waitFor(() => expect(kv.data.has(`${KEY}:results`)).toBe(false))
  })
})

describe('isBlank', () => {
  it('is absent or empty', () => {
    expect([undefined, null, [], {}].every(isBlank)).toBe(true)
    expect([[1], { a: 1 }, 0, ''].some(isBlank)).toBe(false)
  })
})
