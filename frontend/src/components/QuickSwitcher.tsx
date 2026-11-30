/**
 * "Go to page": Ctrl+Shift+K (Cmd+Shift+K on a Mac) from anywhere, or the
 * search key beside Settings. Type part of a page's section and name
 * ("lte cw", "volt"), move with the arrow keys, Enter to go.
 *
 * In place of a search field in the sidebar, which would take a row the
 * sidebar does not have at 1440 x 900 (its list already scrolls there). This
 * costs no room until it is asked for.
 *
 * The list is the sidebar's own (protocolTree.ts): the same order, the same
 * sections, and the same pages greyed out with the same reason when the build
 * has no instruments, so the two never disagree about what exists. Results sit
 * under their section's heading, as Spotlight groups by kind: LoRa, LTE and
 * BLE share page names, and a heading per protocol (with its Test Sequence
 * colour) tells three "CW" rows apart faster than a tag on each.
 *
 * Opening it only navigates; nothing here touches the rig.
 */
import {
  cloneElement, forwardRef, useLayoutEffect, useMemo, useRef, useState,
  type ReactElement, type ReactNode, type Ref,
} from 'react'
import { Box, Dialog, InputBase, Typography } from '@mui/material'
import { alpha } from '@mui/material/styles'
import type { TransitionProps } from '@mui/material/transitions'
import { useForkRef } from '@mui/material/utils'
import { Transition } from 'react-transition-group'
import SearchIcon from '@mui/icons-material/SearchRounded'
import { useThemeMode } from '../context/ThemeModeContext'
import { useInstrumentsUnavailableReason } from '../context/CapabilitiesContext'
import { getAppPalette } from '../theme'
import { matchPages, type PageEntry } from '../lib/pageSearch'
import { protocolColor } from '../tests/fullRun/catalog'
import type { Protocol } from '../tests/types'
import { TEXT } from '../ui/tokens'
import { useProtocolTree } from './protocolTree'

interface Entry extends PageEntry {
  icon?: ReactNode
  protocol: Protocol | null
  blocked: string | null
}

/** Where the panel sits: centred, a little above the middle, as Spotlight. */
const PANEL_TOP = '18vh'
/** Close to a critically damped spring (no overshoot) with a ~0.3 s response:
 *  quick off the mark, a long soft settle. A menu that just appeared has no
 *  momentum to carry, so nothing here bounces. */
const SETTLE = 'cubic-bezier(0.32, 0.72, 0, 1)'
const reduceMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/**
 * In and out along one path: the panel grows a little out of where it sits
 * and fades up, and leaves the same way, only faster, as a dismissal should
 * be. Scaled from the panel's own top edge, so the field barely moves and the
 * list seems to unfold from it. With reduced motion it only fades.
 */
const SpotlightTransition = forwardRef(function SpotlightTransition(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- MUI types the child as ReactElement<any>
  props: TransitionProps & { children: ReactElement<any> },
  ref: Ref<HTMLElement>,
) {
  const { in: inProp, children, appear = true, onEnter, onEntered, onExit, onExited, onEntering, onExiting } = props
  const nodeRef = useRef<HTMLElement | null>(null)
  const handleRef = useForkRef(nodeRef, ref)
  const still = reduceMotion()
  const shown = { opacity: 1, transform: 'none' }
  const hidden = { opacity: 0, transform: still ? 'none' : 'translateY(-6px) scale(0.97)' }
  return (
    <Transition
      in={inProp}
      appear={appear}
      nodeRef={nodeRef}
      timeout={{ enter: still ? 150 : 340, exit: still ? 120 : 170 }}
      // The callbacks are MUI's (the Modal waits on onExited to unmount), called
      // with the node, as MUI's own transitions call them.
      onEnter={() => {
        const node = nodeRef.current
        if (!node) return
        // Paint the hidden frame first, or the browser skips straight to shown.
        void node.scrollTop
        onEnter?.(node, false)
      }}
      onEntering={() => { if (nodeRef.current) onEntering?.(nodeRef.current, false) }}
      onEntered={() => { if (nodeRef.current) onEntered?.(nodeRef.current, false) }}
      onExit={() => { if (nodeRef.current) onExit?.(nodeRef.current) }}
      onExiting={() => { if (nodeRef.current) onExiting?.(nodeRef.current) }}
      onExited={() => { if (nodeRef.current) onExited?.(nodeRef.current) }}
    >
      {(state) => cloneElement(children, {
        ref: handleRef,
        style: {
          ...(state === 'entering' || state === 'entered' ? shown : hidden),
          transformOrigin: `50% ${PANEL_TOP}`,
          transition: state === 'exiting'
            ? `opacity 150ms ease-in, transform 170ms cubic-bezier(0.4, 0, 1, 1)`
            : `opacity 200ms ease-out, transform 340ms ${SETTLE}`,
          ...children.props.style,
          visibility: state === 'exited' && !inProp ? 'hidden' : undefined,
        },
      })}
    </Transition>
  )
})

export function QuickSwitcher({ open, onClose, activeId, onSelect }: {
  open: boolean
  onClose: () => void
  activeId: string
  onSelect: (id: string) => void
}) {
  const tree = useProtocolTree()
  const noInstruments = useInstrumentsUnavailableReason()
  const { mode } = useThemeMode()
  const p = getAppPalette(mode)
  const s = p.sidebar

  const entries = useMemo<Entry[]>(() => tree.flatMap(({ protocol, groups }) => groups.flatMap(({ group, mods }) =>
    mods.map((m) => ({
      id: m.id,
      label: m.label,
      section: protocol ?? group,
      protocol,
      icon: m.icon,
      blocked: m.requiresInstruments ? noInstruments : null,
    })))), [tree, noInstruments])

  const [query, setQuery] = useState('')
  const [hi, setHi] = useState(0)
  const results = useMemo(() => matchPages(entries, query), [entries, query])
  // Consecutive results of one section, in order: each gets a heading.
  const sections = useMemo(() => {
    const out: Array<{ section: string; protocol: Protocol | null; rows: Array<{ e: Entry; i: number }> }> = []
    results.forEach((e, i) => {
      const last = out[out.length - 1]
      if (last?.section === e.section) last.rows.push({ e, i })
      else out.push({ section: e.section, protocol: e.protocol, rows: [{ e, i }] })
    })
    return out
  }, [results])

  // The list as state, not a ref: the dialog's portal puts the rows in the
  // DOM a render after `open` turns true, and a measurement keyed on `open`
  // found no rows, drew no highlight, and left white text on white. Keyed on
  // the node itself, it measures once the rows exist.
  const [inner, setInner] = useState<HTMLDivElement | null>(null)

  // Each opening starts clean, on the page you are on, so Enter on an empty
  // box goes nowhere new. Adjusted while rendering, as React suggests for
  // state that follows a prop, rather than in an effect a frame later.
  const [wasOpen, setWasOpen] = useState(false)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setQuery('')
      setHi(Math.max(0, entries.findIndex((e) => e.id === activeId)))
    }
  }

  /**
   * One highlight that glides from row to row, rather than rows that each
   * light up: the eye follows the move instead of hunting for the new row.
   * Measured from the row itself, since section headings make rows uneven.
   * The list's height follows its content the same way, so the panel resizes
   * smoothly as typing narrows it instead of snapping.
   */
  const [mark, setMark] = useState<{ y: number; h: number } | null>(null)
  const [listH, setListH] = useState<number | null>(null)
  useLayoutEffect(() => {
    const row = inner?.querySelector<HTMLElement>(`[data-row="${hi}"]`)
    // Layout read after the DOM changed, before paint: the one place to do it.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMark(row ? { y: row.offsetTop, h: row.offsetHeight } : null)
    setListH(inner ? Math.min(inner.scrollHeight, LIST_MAX) : null)
    row?.scrollIntoView({ block: 'nearest' })
  }, [inner, hi, results])

  const go = (e: Entry | undefined) => {
    if (!e || e.blocked) return
    onSelect(e.id)
    onClose()
  }

  const step = (d: 1 | -1) => {
    if (!results.length) return
    // Skip greyed-out pages: Enter on one would do nothing.
    let i = hi
    for (let n = 0; n < results.length; n++) {
      i = (i + d + results.length) % results.length
      if (!results[i].blocked) break
    }
    setHi(i)
  }

  const still = reduceMotion()
  // Spotlight's selection: the accent filled behind white text, so the row
  // Enter will open is unmistakable at a glance.
  const accent = p.actions.primary.bg
  const hairline = alpha(s.text, 0.08)
  const keycap = {
    ...TEXT.micro, fontWeight: 600, color: s.textDim, px: 0.75, minWidth: 20, textAlign: 'center' as const,
    borderRadius: '5px', border: `1px solid ${alpha(s.text, 0.14)}`, lineHeight: '18px',
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth={false}
      TransitionComponent={SpotlightTransition}
      // Centred on the window, a little above the middle, so the field stays
      // put and the list grows down from it. No dimming: it is a quick hop,
      // not a task that takes the page away, and a click outside still closes
      // it. Set on the dialog, as the theme dims every dialog's backdrop.
      sx={{
        '& .MuiDialog-container': { alignItems: 'flex-start' },
        '& .MuiBackdrop-root': { bgcolor: 'transparent' },
      }}
      slotProps={{
        // Inline, as the theme's dialog backdrop dim outranks the sx above.
        backdrop: { style: { backgroundColor: 'transparent' } },
        paper: {
          'aria-label': 'Go to page',
          elevation: 0,
          sx: {
            width: 600, maxWidth: 'calc(100vw - 32px)', m: 0, mt: PANEL_TOP,
            borderRadius: '16px', overflow: 'hidden', backgroundImage: 'none',
            // A material, not a slab: the page shows through, blurred, as
            // under the window toolbar.
            bgcolor: alpha(p.paper, 0.8),
            backdropFilter: 'blur(30px) saturate(180%)',
            border: `1px solid ${alpha(s.text, 0.1)}`,
            // A large floating surface reads as thicker: a soft, deep shadow.
            boxShadow: '0 24px 64px rgba(0,0,0,0.22), 0 2px 8px rgba(0,0,0,0.08)',
            '@media (prefers-reduced-transparency: reduce)': { bgcolor: p.paper, backdropFilter: 'none' },
          },
        },
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 2.25, height: 60 }}>
        <SearchIcon sx={{ fontSize: 24, color: s.textDim }} />
        <InputBase
          autoFocus
          fullWidth
          placeholder="Go to page"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setHi(0) }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); step(1) }
            else if (e.key === 'ArrowUp') { e.preventDefault(); step(-1) }
            else if (e.key === 'Enter') { e.preventDefault(); go(results[hi]) }
          }}
          inputProps={{
            'aria-label': 'Go to page',
            role: 'combobox',
            'aria-expanded': true,
            'aria-controls': 'quick-switcher-list',
            'aria-activedescendant': results[hi] ? `quick-switcher-${results[hi].id}` : undefined,
          }}
          // Large, as Spotlight's field is: it is the whole control. Tightened
          // a little, as text at this size wants.
          sx={{ fontSize: 21, letterSpacing: '-0.01em', '& input::placeholder': { color: s.textDim, opacity: 1 } }}
        />
      </Box>
      <Box sx={{ height: '1px', mx: 2.25, bgcolor: hairline }} />
      <Box
        id="quick-switcher-list"
        role="listbox"
        aria-label="Pages"
        sx={{
          height: listH ?? 'auto', maxHeight: LIST_MAX, overflowY: 'auto', scrollbarWidth: 'thin',
          transition: still ? 'none' : `height 280ms ${SETTLE}`,
        }}
      >
        <Box ref={setInner} sx={{ position: 'relative', px: 1, pt: 0.5, pb: 1 }}>
          {mark && (
            <Box
              aria-hidden
              sx={{
                position: 'absolute', left: 8, right: 8, top: 0, height: mark.h,
                transform: `translateY(${mark.y}px)`, borderRadius: '9px', bgcolor: accent,
                transition: still ? 'none' : `transform 220ms ${SETTLE}`,
              }}
            />
          )}
          {results.length === 0 && (
            <Typography sx={{ ...TEXT.label, color: s.textDim, px: 1.5, py: 2.5, textAlign: 'center' }}>No page matches "{query}"</Typography>
          )}
          {sections.map(({ section, protocol, rows }, n) => (
            <Box key={section} role="group" aria-label={section} sx={n ? { mt: 0.75, pt: 0.75, borderTop: `1px solid ${hairline}` } : undefined}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.875, height: 28, px: 1.5 }}>
                {protocol && (
                  <Box sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: protocolColor(protocol, p.chart.series) }} />
                )}
                <Typography sx={{ fontSize: 12, fontWeight: 600, color: s.textDim, letterSpacing: '0.01em' }}>{section}</Typography>
              </Box>
              {rows.map(({ e, i }) => {
                const on = i === hi
                const here = e.id === activeId
                return (
                  <Box
                    key={e.id}
                    id={`quick-switcher-${e.id}`}
                    data-row={i}
                    role="option"
                    aria-selected={on}
                    aria-disabled={!!e.blocked || undefined}
                    title={e.blocked ?? undefined}
                    onMouseMove={() => { if (!e.blocked && hi !== i) setHi(i) }}
                    onClick={() => go(e)}
                    sx={{
                      position: 'relative', display: 'flex', alignItems: 'center', gap: 1.5, height: 38, px: 1.5,
                      cursor: e.blocked ? 'default' : 'pointer',
                      color: on ? '#fff' : e.blocked ? p.textDisabled : s.text,
                      // Until the gliding highlight is measured, the row fills
                      // itself, so white text is never left on white.
                      ...(on && !mark ? { bgcolor: accent, borderRadius: '9px' } : null),
                      transition: still ? 'none' : 'color 120ms ease',
                    }}
                  >
                    <Box sx={{ width: 22, display: 'flex', justifyContent: 'center', color: on ? '#fff' : here ? s.accent : s.textDim, '& svg': { fontSize: 19 } }}>
                      {e.icon}
                    </Box>
                    <Typography noWrap sx={{ fontSize: 14, fontWeight: 500, flex: 1 }}>{e.label}</Typography>
                    {here && (
                      <Typography noWrap sx={{ fontSize: 13, color: on ? alpha('#fff', 0.85) : s.textDim, flexShrink: 0 }}>
                        This page
                      </Typography>
                    )}
                  </Box>
                )
              })}
            </Box>
          ))}
        </Box>
      </Box>
      {/* How to drive it, once, quietly, along the bottom. */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, px: 2.25, height: 36, borderTop: `1px solid ${hairline}`, color: s.textDim }}>
        {[['↑↓', 'Move'], ['↵', 'Open'], ['esc', 'Close']].map(([k, what]) => (
          <Box key={what} sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
            <Box component="span" sx={keycap}>{k}</Box>
            <Typography sx={{ ...TEXT.hint, color: s.textDim }}>{what}</Typography>
          </Box>
        ))}
      </Box>
    </Dialog>
  )
}

/** The tallest the list grows before it scrolls: about nine rows. */
const LIST_MAX = 380
