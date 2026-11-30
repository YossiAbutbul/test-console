import { describe, expect, it } from 'vitest'
import { isQuickSwitcherKey, matchPages } from './pageSearch'

const PAGES = [
  { id: 'power', label: 'CW', section: 'LoRa' },
  { id: 'supply-cw', label: 'Voltage Sweep', section: 'LoRa' },
  { id: 'lte-cw', label: 'CW', section: 'LTE' },
  { id: 'lte-supply-cw', label: 'Voltage Sweep', section: 'LTE' },
  { id: 'ble-cw', label: 'CW', section: 'BLE' },
  { id: 'full-run', label: 'Test Sequence', section: 'Runs & Reports' },
  { id: 'power-meter', label: 'Power Meter', section: 'Components' },
]
const ids = (q: string) => matchPages(PAGES, q).map((p) => p.id)

describe('matchPages', () => {
  it('lists every page, in order, for an empty query', () => {
    expect(ids('')).toEqual(PAGES.map((p) => p.id))
    expect(ids('   ')).toEqual(PAGES.map((p) => p.id))
  })

  it('needs every typed word to start a word of section or name', () => {
    expect(ids('lte cw')).toEqual(['lte-cw'])
    expect(ids('cw lte')).toEqual(['lte-cw'])
    expect(ids('volt')).toEqual(['supply-cw', 'lte-supply-cw'])
    expect(ids('ble')).toEqual(['ble-cw'])
  })

  it('does not match inside a word', () => {
    // "eter" is inside "Meter", not the start of it.
    expect(ids('eter')).toEqual([])
    expect(ids('w')).toEqual([])
  })

  it('ignores case and punctuation', () => {
    expect(ids('RUNS &')).toEqual(['full-run'])
    expect(ids('power-meter')).toEqual(['power-meter'])
  })
})

describe('isQuickSwitcherKey', () => {
  const key = (o: Partial<KeyboardEvent>) => isQuickSwitcherKey({ ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, key: '', code: '', ...o })
  it('is Ctrl+Shift+K or Cmd+Shift+K, by letter or by physical key', () => {
    expect(key({ ctrlKey: true, shiftKey: true, key: 'K', code: 'KeyK' })).toBe(true)
    expect(key({ metaKey: true, shiftKey: true, key: 'K', code: 'KeyK' })).toBe(true)
    // Hebrew layout: the same key types a Hebrew letter.
    expect(key({ ctrlKey: true, shiftKey: true, key: 'ל', code: 'KeyK' })).toBe(true)
  })
  it('is not Ctrl+K (Chrome keeps it), plain K, or with Alt', () => {
    expect(key({ ctrlKey: true, key: 'k', code: 'KeyK' })).toBe(false)
    expect(key({ shiftKey: true, key: 'K', code: 'KeyK' })).toBe(false)
    expect(key({ ctrlKey: true, shiftKey: true, altKey: true, key: 'K', code: 'KeyK' })).toBe(false)
  })
})
