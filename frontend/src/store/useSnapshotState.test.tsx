// @vitest-environment happy-dom
import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { useSnapshotState } from './useSnapshotState'
import type { LoadSignal } from './makePageStore'

/** A load signal the test fires by hand. */
function signal(): LoadSignal & { fire: () => void } {
  let v = 0
  const fns = new Set<() => void>()
  return {
    version: () => v,
    subscribe: (fn) => { fns.add(fn); return () => { fns.delete(fn) } },
    fire: () => { v++; fns.forEach((fn) => fn()) },
  }
}

describe('useSnapshotState', () => {
  it('starts from the snapshot and writes every change back', () => {
    const snap: { n?: number } = { n: 3 }
    const writes: number[] = []
    const { result } = renderHook(() => useSnapshotState(
      () => snap.n ?? 0,
      (v) => { snap.n = v; writes.push(v) },
    ))
    expect(result.current[0]).toBe(3)
    act(() => result.current[1]((v) => v + 1))
    expect(result.current[0]).toBe(4)
    expect(snap.n).toBe(4)
    // The mount writes too, as the hand-written effects did.
    expect(writes).toEqual([3, 4])
  })

  it('uses the latest save without re-running on its identity', () => {
    const writes: string[] = []
    const { result, rerender } = renderHook(({ tag }) => useSnapshotState(
      () => 'a',
      (v) => { writes.push(`${tag}:${v}`) },
    ), { initialProps: { tag: 'first' } })
    rerender({ tag: 'second' })
    expect(writes).toEqual(['first:a'])
    act(() => result.current[1]('b'))
    expect(writes).toEqual(['first:a', 'second:b'])
  })

  it('reads a late load again while the value is the one it started with', () => {
    const snap: { rows?: number[] } = {}
    const src = signal()
    const adopted: number[][] = []
    const { result } = renderHook(() => useSnapshotState(
      () => snap.rows ?? [],
      (v) => { snap.rows = v },
      { source: src, adopted: (v) => adopted.push(v) },
    ))
    expect(result.current[0]).toEqual([])
    snap.rows = [1, 2]
    act(() => src.fire())
    expect(result.current[0]).toEqual([1, 2])
    expect(adopted).toEqual([[1, 2]])
  })

  it('keeps a value set here before the load, and writes it back over it', () => {
    const snap: { rows?: number[] } = {}
    const src = signal()
    const { result } = renderHook(() => useSnapshotState(
      () => snap.rows ?? [],
      (v) => { snap.rows = v },
      { source: src },
    ))
    act(() => result.current[1]([]))
    snap.rows = [1, 2]
    act(() => src.fire())
    expect(result.current[0]).toEqual([])
    expect(snap.rows).toEqual([])
  })

  it('catches a load that landed between the first render and its subscription', async () => {
    const snap: { rows?: number[] } = {}
    const src = signal()
    const { result } = renderHook(() => {
      const state = useSnapshotState(() => snap.rows ?? [], (v) => { snap.rows = v }, { source: src })
      // Fires during the render, before any effect has subscribed.
      if (src.version() === 0) { snap.rows = [3]; src.fire() }
      return state
    })
    await waitFor(() => expect(result.current[0]).toEqual([3]))
    // The mount did not write its stale empty table over the load.
    expect(snap.rows).toEqual([3])
  })
})
