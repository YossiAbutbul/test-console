import { useEffect, type RefObject } from 'react'

/** Pixels per line when the wheel reports lines (Firefox, some mice). */
const LINE_PX = 20

/**
 * The wheel scrolls a FortuneSheet grid by pixels, as a page does.
 *
 * FortuneSheet's own wheel handler moves one row per wheel event whatever
 * the event's size, and runs inside a batched state update that loses events
 * arriving close together. A notch of a mouse wheel moved about 20 px, and
 * some notches nothing: scrolling back up a long sheet took dozens of notches
 * and read as "scroll up does not work". Here the grid's own scrollbars take
 * the wheel's distance -- the grid already redraws from their scroll event,
 * as when one is dragged -- and the library's handler never sees the event.
 *
 * Ctrl + wheel is left to the browser and library (zoom). Only the cells and
 * headers are taken over: a list scrolling inside a dialog keeps its wheel.
 */
export function useSheetWheel(box: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const el = box.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey) return
      const target = e.target as Element | null
      if (!target?.closest('.fortune-sheet-overlay, .fortune-row-header, .fortune-col-header')) return
      const y = el.querySelector<HTMLElement>('.luckysheet-scrollbar-y')
      const x = el.querySelector<HTMLElement>('.luckysheet-scrollbar-x')
      if (!y || !x) return
      const unit = e.deltaMode === 1 ? LINE_PX : e.deltaMode === 2 ? y.clientHeight : 1
      // Shift turns a plain wheel sideways, as in Excel.
      const dx = (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * unit
      const dy = (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * unit
      y.scrollTop += dy
      x.scrollLeft += dx
      e.preventDefault()
      e.stopPropagation()
    }
    // Capture, on an ancestor: runs before the library's listener on the
    // cell area, and stopPropagation keeps the event from reaching it.
    el.addEventListener('wheel', onWheel, { capture: true, passive: false })
    return () => el.removeEventListener('wheel', onWheel, { capture: true })
  }, [box])
}
