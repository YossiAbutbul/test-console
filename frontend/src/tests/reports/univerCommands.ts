/** What of Univer the Reports page leaves out, by command and menu id. */

/** The sheets are the report's test types and its pictures the report's own:
 *  neither is the operator's to add, rename, move or delete. Conditional
 *  formats and protection are not kept with a report, so not offered. */
export const ALWAYS_REFUSED = new RegExp('^sheet\\.(command|operation)\\.('
  + 'insert-sheet|remove-sheet|copy-sheet|rename-sheet|set-worksheet-(name|order|hidden)|set-tab-color'
  + '|insert-(float|cell)-image|delete-drawing|move-drawing|edit-sheet-image|add-worksheet-background-image'
  + '|add-.*-conditional-rule|open\\.conditional|(add|set|change)-.*protection)')

/** Commands that move cells or join them: in the ATP view readings are placed
 *  by the template's own rows and columns, and edits kept by cell. */
export const LAYOUT_COMMANDS = new RegExp('^sheet\\.command\\.('
  + 'insert-(row|col|range|multi)|remove-(row|col)|delete-range-move|move-(rows|cols)'
  + '|(add|remove)-worksheet-merge)')

/** Commands that change cells, for a sheet that is only looked at. */
export const WRITES = new RegExp('^sheet\\.command\\.('
  + 'set-(range|style|bold|italic|background|border|horizontal|vertical|text)|reset-range|clear-|paste|cut|numfmt'
  + '|auto-fill|replace|apply-format|optional-paste|move-range|sort-range'
  + '|insert-|remove-|delete-range|move-(rows|cols)|add-worksheet-merge)')

export const HIDDEN_MENUS = [
  'sheet.menu.image', 'sheet.menu.worksheet-background-image', 'sheet.contextMenu.permission',
  'sheet.operation.open.conditional.formatting.panel',
  'sheet.command.add-data-bar-conditional-rule', 'sheet.command.add-icon-set-conditional-rule',
  'sheet.command.add-range-protection-from-toolbar',
  // The toolbar holds what a report is edited with. The rest crowded it, and
  // the menu behind its last key, where the operator had to hunt.
  ...['financial', 'logical', 'text', 'date', 'lookup', 'math', 'statistical', 'engineering', 'information', 'database']
    .map((x) => `formula-ui.operation.insert-function.${x}`), // under the sum key's "more functions"
  'sheets-formula-ui.operation.calculation-options',
  'base-ui.operation.toggle-shortcut-panel', 'ui.operation.open-feature-search',
  'sheet.command.set-range-font-increase', 'sheet.command.set-range-font-decrease', // the size box
  'sheet.command.set-shrink-to-fit', 'sheet.command.set-text-rotation',
  'sheet.command.numfmt.set.currency',
  'sheet.menu.paste', // Ctrl+V and the cell menu
  'sheet.menu.zoom-ratio', 'base-ui.operation.toggle-fullscreen', 'sheet.command.toggle-gridlines', // the foot has zoom
]

/** With the layout fixed: what LAYOUT_COMMANDS refuses is not offered. */
export const LAYOUT_MENUS = [
  'sheet.menu.cell-insert', 'sheet.menu.delete', 'sheet.command.add-worksheet-merge',
  'sheet.command.insert-multi-rows-above', 'sheet.command.insert-multi-rows-after',
  'sheet.command.insert-multi-cols-before', 'sheet.command.insert-multi-cols-right',
  'sheet.command.remove-row-confirm', 'sheet.command.remove-col-confirm',
]
