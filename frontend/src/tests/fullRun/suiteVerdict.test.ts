import { describe, expect, it } from 'vitest'
import type { SetupId } from '../engine/sweepTest'
import { continuePlan, recablePoints, stepVerdict, type SuiteStep } from './suiteVerdict'

interface Step extends SuiteStep { name: string }

const step = (uid: string, setup: SetupId): Step => ({ uid, setup, name: uid })

describe('plan helpers', () => {
  const steps = [step('a', 'main'), step('b', 'ble'), step('c', 'main'), step('d', 'ble')]

  it('finds where the setup changes', () => {
    expect(recablePoints(steps, 'main')).toEqual([1, 2, 3])
    expect(recablePoints(steps, null)).toEqual([0, 1, 2, 3])
  })

  it('leads the verdict with FAIL', () => {
    expect(stepVerdict({ pass: 3, fail: 1, errors: 1, measured: 5 })).toBe('fail')
    expect(stepVerdict({ pass: 3, fail: 0, errors: 1, measured: 5 })).toBe('error')
    expect(stepVerdict({ pass: 3, fail: 0, errors: 0, measured: 3 })).toBe('pass')
    expect(stepVerdict({ pass: 0, fail: 0, errors: 0, measured: 3 })).toBe('na')
  })
})

describe('continuePlan', () => {
  const out = (ms = 1000) => ({ verdict: 'pass' as const, pass: 1, fail: 0, measured: 1, planned: 1, errors: 0, ms })
  const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ i }))

  it('carries finished steps over and continues the stopped one after its last row', () => {
    const p = continuePlan([
      { uid: 'a', planned: 2, result: { outcome: out(500), rows: rows(2) }, same: true },
      { uid: 'b', planned: 5, result: { outcome: out(700), rows: rows(3) }, same: true },
      { uid: 'c', planned: 4, result: null, same: false },
    ])
    expect(p).toEqual({
      index: 1, point: 3,
      from: { a: { startAt: 2, rows: rows(2), ms: 500 }, b: { startAt: 3, rows: rows(3), ms: 700 } },
    })
  })

  it('continues at the start of a step not reached, after the last finished one', () => {
    const p = continuePlan([
      { uid: 'a', planned: 2, result: { outcome: out(), rows: rows(2) }, same: true },
      { uid: 'b', planned: 5, result: null, same: false },
    ])
    expect(p?.index).toBe(1)
    expect(p?.point).toBe(0)
    expect(Object.keys(p!.from)).toEqual(['a'])
  })

  it('has nothing to continue with no result kept, every step done, or settings changed since', () => {
    expect(continuePlan([{ uid: 'a', planned: 2, result: null, same: false }])).toBeNull()
    expect(continuePlan([{ uid: 'a', planned: 2, result: { outcome: out(), rows: rows(2) }, same: true }])).toBeNull()
    expect(continuePlan([
      { uid: 'a', planned: 2, result: { outcome: out(), rows: rows(1) }, same: false },
      { uid: 'b', planned: 2, result: null, same: false },
    ])).toBeNull()
  })
})
