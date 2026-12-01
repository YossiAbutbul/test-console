import { describe, expect, it } from 'vitest'
import { identify, importedToRun, parseCsvRun } from './compareImport'

describe('parseCsvRun', () => {
  it('reads a test page export as one run named after the file', () => {
    const text = '﻿Freq [MHz],Set [dBm],Measured [dBm],Verdict,Status\r\n902.3,14,14.12,pass,ok\r\n915,14,"13,9",fail,"low, retry"\r\n'
    const r = parseCsvRun(text, 'unit7_lora-cw.csv')
    expect(r.unit).toBe('unit7_lora-cw')
    expect(r.columns).toEqual(['Freq [MHz]', 'Set [dBm]', 'Measured [dBm]', 'Verdict', 'Status'])
    expect(r.rows).toEqual([[902.3, 14, 14.12, 'pass', 'ok'], [915, 14, '13,9', 'fail', 'low, retry']])
    const run = importedToRun(r, 'File: unit7_lora-cw.csv')
    expect(run.summary).toEqual({ points: 2, passed: 1, failed: 1 })
    expect(run.dut.nickname).toBe('unit7_lora-cw')
  })

  it('passes over a preamble to the header', () => {
    const r = parseCsvRun('# Load pull\n# freq,915\nPos [mm],Measured [dBm]\n1,14\n', 'lp.csv')
    expect(r.columns).toEqual(['Pos [mm]', 'Measured [dBm]'])
    expect(r.rows).toEqual([[1, 14]])
  })

  it('says so when there is nothing to read', () => {
    expect(() => parseCsvRun('1,2\n3,4\n', 'x.csv')).toThrow(/header/)
  })
})

describe('identify', () => {
  it('names a file run by the test whose table it is', () => {
    const r = parseCsvRun('Freq [MHz],Measured [dBm]\n915,14\n', 'u.csv')
    const known = [{ columns: ['Freq [MHz]', 'Measured [dBm]'], test: 'tx-cw-automation', title: 'LoRa CW automation' }]
    expect(identify(r, known)).toMatchObject({ test: 'tx-cw-automation', title: 'LoRa CW automation', unit: 'u' })
    expect(identify(r, []).test.startsWith('file:')).toBe(true)
  })
})
