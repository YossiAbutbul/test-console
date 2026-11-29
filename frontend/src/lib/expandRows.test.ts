// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from 'vitest'
import { collapseRows, installExpandableRows } from './expandRows'

/** A one-row table; `cut` makes its cell report more text than fits. */
function table(cut: boolean, withKey = false) {
  document.body.innerHTML = `<table><tbody><tr><td><span>long note</span>${withKey ? '<button>Go</button>' : ''}</td></tr></tbody></table>`
  const span = document.querySelector('span')!
  Object.defineProperty(span, 'scrollWidth', { value: cut ? 300 : 50 })
  Object.defineProperty(span, 'clientWidth', { value: 100 })
  return document.querySelector('tr')!
}

describe('expandable table rows', () => {
  beforeAll(() => installExpandableRows())

  it('opens a row with cut-off text, and closes it on the next click', () => {
    const tr = table(true)
    tr.querySelector('td')!.click()
    expect(tr.hasAttribute('data-expanded')).toBe(true)
    tr.querySelector('td')!.click()
    expect(tr.hasAttribute('data-expanded')).toBe(false)
  })

  it('ignores a row with nothing cut off', () => {
    const tr = table(false)
    tr.querySelector('td')!.click()
    expect(tr.hasAttribute('data-expanded')).toBe(false)
  })

  it('leaves a click on a control in the row to the control', () => {
    const tr = table(true, true)
    tr.querySelector('button')!.click()
    expect(tr.hasAttribute('data-expanded')).toBe(false)
  })

  it('closes every opened row in a table about to be refilled', () => {
    const tr = table(true)
    tr.querySelector('td')!.click()
    collapseRows(document.body)
    expect(tr.hasAttribute('data-expanded')).toBe(false)
  })
})
