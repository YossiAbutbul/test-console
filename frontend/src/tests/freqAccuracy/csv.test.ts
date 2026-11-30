import { describe, expect, it } from 'vitest'
import { toCsv } from '../../lib/download'
import type { AutoResult } from './AutomationPanel'
import { csvHeader, csvRow, parseFreqCsv } from './csv'
import { pointVerdict } from './stages'

const row = (over: Partial<AutoResult> = {}): AutoResult => ({
  freqMhz: 915, earfcn: null, power: 14, paMode: 2, limitPpm: 5,
  stagePpm: [1.2, 0.4], stageLimits: [10, 0.1],
  measuredHz: 915_000_420, errorHz: 420, errorPpm: 0.459, levelDbm: -12.34, note: '',
  ...over,
})

const verdictOf = (r: AutoResult) => pointVerdict(r.errorPpm, r.limitPpm ?? null, r.stagePpm ?? [], r.stageLimits ?? [])

const roundTrip = (rows: AutoResult[], lte: boolean) =>
  parseFreqCsv(toCsv(csvHeader(lte), rows.map((r) => csvRow(r, verdictOf(r), lte))), lte)

describe('frequency accuracy CSV', () => {
  it('reads back what it wrote, verdict and all', () => {
    // Inside the final tolerance but over the second stage's gate: a FAIL
    // that would come back as PASS without the stage columns.
    const r = row()
    expect(verdictOf(r)).toBe('fail')
    const [back] = roundTrip([r], false)
    expect(back).toMatchObject({
      freqMhz: 915, power: 14, paMode: 2, limitPpm: 5, measuredHz: 915_000_420,
      errorHz: 420, errorPpm: 0.459, levelDbm: -12.34, stagePpm: [1.2, 0.4], stageLimits: [10, 0.1],
    })
    expect(verdictOf(back)).toBe('fail')
  })

  it('keeps a blank tolerance as no verdict', () => {
    const [back] = roundTrip([row({ limitPpm: null, stageLimits: [null, null] })], false)
    expect(back.limitPpm).toBeNull()
    expect(back.stageLimits).toEqual([null, null])
    expect(verdictOf(back)).toBeNull()
  })

  it('keeps the EARFCN on LTE, and refuses the other radio\'s file', () => {
    const lteRow = row({ earfcn: 18900, freqMhz: 1880, paMode: 0 })
    expect(roundTrip([lteRow], true)[0].earfcn).toBe(18900)
    const lora = toCsv(csvHeader(false), [csvRow(row(), null, false)])
    expect(() => parseFreqCsv(lora, true)).toThrow(/missing EARFCN/)
  })
})
