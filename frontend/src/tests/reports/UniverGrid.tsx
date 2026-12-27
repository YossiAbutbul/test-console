/**
 * The spreadsheet on the Reports page: Univer (univer.ai, Apache 2.0).
 *
 * It replaced FortuneSheet, in which Tab did nothing while a cell was being
 * typed in, new cells came in Times New Roman, and scrolling and resizing
 * each needed a workaround.
 *
 * Univer is not a React component: it is made once in a box of this one and
 * holds the workbook itself, so new data needs a new grid (the caller's key).
 * What is edited goes to `save`, a moment after typing pauses, as the sheets
 * whole; the caller knows what of them it keeps.
 */
import { useEffect, useRef, type MutableRefObject } from 'react'
import { Box } from '@mui/material'
import { CommandType, createUniver, IContextService, LocaleType, mergeLocales } from '@univerjs/presets'
import { DISABLE_AUTO_FOCUS_KEY, UniverSheetsCorePreset } from '@univerjs/preset-sheets-core'
import coreEn from '@univerjs/preset-sheets-core/locales/en-US'
import { UniverSheetsFilterPreset } from '@univerjs/preset-sheets-filter'
import filterEn from '@univerjs/preset-sheets-filter/locales/en-US'
import { UniverSheetsSortPreset } from '@univerjs/preset-sheets-sort'
import sortEn from '@univerjs/preset-sheets-sort/locales/en-US'
import { UniverSheetsFindReplacePreset } from '@univerjs/preset-sheets-find-replace'
import findEn from '@univerjs/preset-sheets-find-replace/locales/en-US'
import { UniverSheetsDrawingPreset } from '@univerjs/preset-sheets-drawing'
import drawingEn from '@univerjs/preset-sheets-drawing/locales/en-US'
import { UniverSheetsConditionalFormattingPreset } from '@univerjs/preset-sheets-conditional-formatting'
import conditionsEn from '@univerjs/preset-sheets-conditional-formatting/locales/en-US'
import { greenTheme } from '@univerjs/themes'
import '@univerjs/preset-sheets-core/lib/index.css'
import '@univerjs/preset-sheets-filter/lib/index.css'
import '@univerjs/preset-sheets-sort/lib/index.css'
import '@univerjs/preset-sheets-find-replace/lib/index.css'
import '@univerjs/preset-sheets-drawing/lib/index.css'
import '@univerjs/preset-sheets-conditional-formatting/lib/index.css'
import type { Sheet } from './sheetModel'
import { fromUniver, toUniver } from './univerSheets'
import { ALWAYS_REFUSED, HIDDEN_MENUS, LAYOUT_COMMANDS, LAYOUT_MENUS, WRITES } from './univerCommands'

/** How long typing pauses before the sheets are saved. */
const SAVE_AFTER_MS = 800
/** Empty rows and columns to open with at least, and how many more come each
 *  time the edge is near: Univer ends a sheet at its count, where Excel's goes
 *  on, and the operator ran out of columns. */
const ROOM = { rows: 100, columns: 52 }
const NEAR_EDGE = 3
/** Excel's own last row and column. */
const LAST = { rows: 1_048_576, columns: 16_384 }
const READ_ONLY = 'The graphs are drawn from the report’s runs and cannot be edited.'

export interface UniverGridProps {
  /** Read once, when the grid mounts. */
  sheets: Sheet[]
  /** Sheets nothing can be typed in, by name. */
  readOnly?: string[]
  /** Rows, columns and merges stay as they are; cells can be edited. */
  fixedLayout?: boolean
  /** The sheet to open on, and told of when another is opened. */
  tab: string
  onTab: (name: string) => void
  /** The sheets as the grid first has them: what later ones compare with. */
  onOpen: (sheets: Sheet[]) => void
  save: (sheets: Sheet[]) => Promise<void>
  /** The grid is gone and its last save made; `late`: one was still waiting. */
  onClosed?: (late: boolean) => void
  /** Set to what saves at once: before an export, which reads what is kept. */
  flushRef?: MutableRefObject<(() => Promise<void>) | null>
  /** Something the operator tried that this sheet does not allow. */
  onRefused: (why: string) => void
}

export function UniverGrid(props: UniverGridProps) {
  const box = useRef<HTMLDivElement>(null)
  // The grid is made once, from the props it mounted with; the callbacks are
  // whatever they are now.
  const now = useRef(props)
  useEffect(() => { now.current = props })

  useEffect(() => {
    const { sheets, readOnly = [], fixedLayout = false, tab, flushRef } = now.current
    // A node of its own: Univer's React root goes a moment after this effect's
    // cleanup, and a remount in between must not share it.
    const host = document.createElement('div')
    host.style.cssText = 'position:absolute;inset:0'
    box.current?.append(host)

    const { univer, univerAPI } = createUniver({
      locale: LocaleType.EN_US,
      locales: { [LocaleType.EN_US]: mergeLocales(coreEn, filterEn, sortEn, findEn, drawingEn, conditionsEn) },
      theme: greenTheme,
      presets: [
        UniverSheetsCorePreset({
          container: host,
          // Its Start / Insert / ... tabs in the toolbar's line, not one above.
          ribbonType: 'simple',
          // Typing on another page (all are mounted) must not land here. Off
          // again while the grid is in use: see `mayType`.
          disableAutoFocus: true,
          footer: { addSheetButtonConfig: { show: false } },
          menu: Object.fromEntries([...HIDDEN_MENUS, ...(fixedLayout ? LAYOUT_MENUS : [])].map((id) => [id, { hidden: true }])),
          disableTextFormatAlert: true,
          disableTextFormatMark: true,
          sheets: { disableForceStringAlert: true, disableForceStringMark: true },
        }),
        ...(fixedLayout ? [] : [UniverSheetsFilterPreset(), UniverSheetsSortPreset()]),
        UniverSheetsFindReplacePreset(),
        UniverSheetsDrawingPreset(),
        UniverSheetsConditionalFormattingPreset(),
      ],
    })
    // With auto-focus off Univer also ignores what is typed over a selected
    // cell, so it is on exactly while the focus is in the grid.
    const focusRules = univer.__getInjector().get(IContextService)
    const mayType = (on: boolean) => focusRules.setContextValue(DISABLE_AUTO_FOCUS_KEY, !on)
    const onHostUsed = () => mayType(true)
    const onFocusIn = (e: FocusEvent) => { if (!host.contains(e.target as Node)) mayType(false) }
    host.addEventListener('pointerdown', onHostUsed, true)
    host.addEventListener('focusin', onHostUsed)
    document.addEventListener('focusin', onFocusIn)

    const wb = univerAPI.createWorkbook(toUniver(sheets.map((s) => (readOnly.includes(s.name) ? s : {
      ...s, row: Math.max(s.row ?? 0, ROOM.rows), column: Math.max(s.column ?? 0, ROOM.columns),
    }))))
    const first = sheets.find((s) => s.name === tab)
    if (first) wb.setActiveSheet(first.id)

    const read = () => fromUniver(wb.save(), (id, r, c) => wb.getSheetBySheetId(id)?.getRange(r, c).getFormula() ?? '')
    now.current.onOpen(read())

    // --- saving ---
    let timer: number | undefined
    let dirty = false
    let saving: Promise<void> = Promise.resolve()
    const flush = () => {
      window.clearTimeout(timer)
      if (dirty) {
        dirty = false
        const edited = read()
        // One at a time, in order: each says what changed since the last.
        saving = saving.then(() => now.current.save(edited))
      }
      return saving
    }
    const flushTyped = async () => {
      // What is still being typed in a cell counts too.
      await wb.endEditingAsync(true)
      await flush()
    }
    if (flushRef) flushRef.current = flushTyped

    const byId = new Map(sheets.map((s) => [s.id, s]))
    const isReadOnly = () => readOnly.includes(byId.get(wb.getActiveSheet().getSheetId())?.name ?? '')
    /** More room when what is looked at or selected nears the end. As
     *  mutations: the commands for it would each take a step of Ctrl+Z. */
    const grow = (at: { endRow: number; endColumn: number } | null | undefined) => {
      if (!at || isReadOnly()) return
      const ws = wb.getActiveSheet()
      const sheet = { unitId: wb.getId(), subUnitId: ws.getSheetId() }
      const [rows, columns] = [ws.getMaxRows(), ws.getMaxColumns()]
      if (at.endColumn >= columns - NEAR_EDGE && columns < LAST.columns) {
        void univerAPI.executeCommand('sheet.mutation.set-worksheet-column-count',
          { ...sheet, columnCount: Math.min(columns + ROOM.columns, LAST.columns) })
      }
      if (at.endRow >= rows - NEAR_EDGE && rows < LAST.rows) {
        void univerAPI.executeCommand('sheet.mutation.set-worksheet-row-count',
          { ...sheet, rowCount: Math.min(rows + ROOM.rows, LAST.rows) })
      }
    }
    const subs = [
      univerAPI.addEvent(univerAPI.Event.Scroll, () => grow(wb.getActiveSheet().getVisibleRange())),
      univerAPI.addEvent(univerAPI.Event.SelectionChanged, (e) => {
        // One cell or a block, not a whole row or column: those always end at
        // the edge, and would grow the sheet at every click on a header.
        const ws = wb.getActiveSheet()
        const s = e.selections.at(-1)
        if (!s || (s.startColumn === 0 && s.endColumn === ws.getMaxColumns() - 1)
          || (s.startRow === 0 && s.endRow === ws.getMaxRows() - 1)) return
        grow(s)
      }),
      univerAPI.addEvent(univerAPI.Event.CommandExecuted, (e) => {
        if (e.type !== CommandType.MUTATION || !/^(sheet|formula|numfmt)\b/.test(e.id)) return
        dirty = true
        window.clearTimeout(timer)
        timer = window.setTimeout(() => void flush(), SAVE_AFTER_MS)
      }),
      univerAPI.addEvent(univerAPI.Event.BeforeCommandExecute, (e) => {
        if (ALWAYS_REFUSED.test(e.id)) {
          e.cancel = true
        } else if (WRITES.test(e.id) && isReadOnly()) {
          e.cancel = true
          now.current.onRefused(READ_ONLY)
        } else if (fixedLayout && LAYOUT_COMMANDS.test(e.id)) {
          e.cancel = true
          now.current.onRefused('Rows, columns and merged cells stay as the ATP template has them. Change them in the template.')
        }
      }),
      univerAPI.addEvent(univerAPI.Event.BeforeSheetEditStart, (e) => {
        if (!isReadOnly()) return
        e.cancel = true
        now.current.onRefused(READ_ONLY)
      }),
      univerAPI.addEvent(univerAPI.Event.ActiveSheetChanged, (e) => now.current.onTab(e.activeSheet.getSheetName())),
      univerAPI.addEvent(univerAPI.Event.CellClicked, (e) => {
        const to = byId.get(e.worksheet.getSheetId())?.hyperlink?.[`${e.row}_${e.column}`]
        const target = to && sheets.find((s) => s.name === to.linkAddress)
        if (target) wb.setActiveSheet(target.id)
      }),
    ]

    return () => {
      // Leaving with a save still waiting: made now, before the grid goes.
      const late = dirty
      void flush().then(() => now.current.onClosed?.(late))
      if (flushRef?.current === flushTyped) flushRef.current = null
      subs.forEach((s) => s.dispose())
      document.removeEventListener('focusin', onFocusIn)
      // Not here: React may be rendering, and Univer unmounts a root of its own.
      window.setTimeout(() => { univer.dispose(); host.remove() })
    }
  }, [])

  return (
    <Box sx={{
      flexGrow: 1, minHeight: 420, position: 'relative', borderRadius: '8px', overflow: 'hidden',
      border: 1, borderColor: 'divider',
      // Read on white whatever the app's theme, as a spreadsheet is.
      bgcolor: '#FFFFFF', colorScheme: 'light',
    }}>
      <Box ref={box} sx={{ position: 'absolute', inset: 0 }} />
    </Box>
  )
}
