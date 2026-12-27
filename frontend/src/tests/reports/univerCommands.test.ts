import { describe, expect, it } from 'vitest'
import { ALWAYS_REFUSED, LAYOUT_COMMANDS, WRITES } from './univerCommands'

const cmd = (x: string) => `sheet.command.${x}`

describe('what the grid refuses', () => {
  it('is anything done to the sheets themselves', () => {
    for (const x of ['insert-sheet', 'remove-sheet', 'set-worksheet-name', 'delete-drawing', 'add-range-protection']) {
      expect(ALWAYS_REFUSED.test(cmd(x)), x).toBe(true)
    }
    for (const x of ['set-worksheet-activate', 'set-range-values', 'set-worksheet-col-width']) {
      expect(ALWAYS_REFUSED.test(cmd(x)), x).toBe(false)
    }
  })
  it('is rows, columns and merges in the ATP view, not typing or formatting', () => {
    for (const x of ['insert-row-before', 'insert-multi-cols-right', 'remove-row-confirm', 'delete-range-move-up',
      'move-rows', 'add-worksheet-merge-all', 'remove-worksheet-merge']) expect(LAYOUT_COMMANDS.test(cmd(x)), x).toBe(true)
    for (const x of ['set-range-values', 'set-style', 'paste', 'clear-selection-content', 'move-selection']) {
      expect(LAYOUT_COMMANDS.test(cmd(x)), x).toBe(false)
    }
  })
  it('is every change on the graphs, not looking around', () => {
    for (const x of ['set-range-values', 'set-style', 'clear-selection-all', 'paste', 'numfmt.set.percent']) {
      expect(WRITES.test(cmd(x)), x).toBe(true)
    }
    for (const x of ['copy', 'move-selection', 'scroll-view', 'set-zoom-ratio', 'set-worksheet-activate']) {
      expect(WRITES.test(cmd(x)), x).toBe(false)
    }
  })
})
