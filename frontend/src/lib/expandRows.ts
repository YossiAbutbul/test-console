/**
 * Every table row whose text is cut off ("...") opens to full height on a
 * click, and closes on the next. A row with nothing cut off ignores the click,
 * so selecting it (a Load Pull point, an OBW row) moves nothing.
 *
 * App-wide rather than per table: a long limit, note or error was cut off in
 * a dozen tables, each styled its own way. One listener marks the clicked
 * row with `data-expanded`, and one rule in the theme (MuiCssBaseline,
 * `EXPANDED_ROW_SX`) unwraps every cell of a marked row whatever its own
 * styling. An attribute, not a class or React state: React never set it, so
 * it leaves it alone across re-renders, and no table has to opt in.
 *
 * A click on a control inside the row (a field, a key, a checkbox) is the
 * control's, not the row's.
 */
const CONTROLS = 'input, textarea, select, button, a, [role="button"], [role="checkbox"], [role="combobox"], label'

function isCut(tr: HTMLElement): boolean {
  const cells = [...tr.children].filter((c): c is HTMLElement => c.tagName === 'TD')
  return cells.flatMap((td) => [td, ...td.querySelectorAll<HTMLElement>('*')])
    .some((c) => c.scrollWidth > c.clientWidth + 1)
}

function onClick(e: MouseEvent) {
  const t = e.target as HTMLElement | null
  if (!t || t.closest(CONTROLS)) return
  const tr = t.closest<HTMLElement>('tr')
  if (!tr || tr.parentElement?.tagName !== 'TBODY') return
  if (tr.hasAttribute('data-expanded')) tr.removeAttribute('data-expanded')
  else if (isCut(tr)) tr.setAttribute('data-expanded', '')
}

let installed = false

/** Called once at start-up. */
export function installExpandableRows(): void {
  if (installed || typeof document === 'undefined') return
  installed = true
  document.addEventListener('click', onClick)
}

/** Close every opened row inside `root`: a table about to be refilled
 *  (a new run) would otherwise keep row 1 open for a different point. */
export function collapseRows(root: ParentNode | null | undefined): void {
  root?.querySelectorAll('tr[data-expanded]').forEach((r) => r.removeAttribute('data-expanded'))
}

/** The theme rule that unwraps a marked row. */
export const EXPANDED_ROW_SX = {
  'tbody > tr[data-expanded] > td, tbody > tr[data-expanded] > td *': {
    whiteSpace: 'normal',
    overflow: 'visible',
    textOverflow: 'clip',
    overflowWrap: 'anywhere',
  },
  'tbody > tr[data-expanded] > td': { verticalAlign: 'top', height: 'auto' },
} as const
